use std::collections::{HashMap, VecDeque};
use std::fs;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use tokio::sync::Semaphore;

use crate::models::{PdfInfo, PdfSearchHit};
use crate::xdg::{xdg_cache_home, xdg_data_home};

const MEM_CACHE_CAP: usize = 48;

/// O(1) get/put LRU-ish cache: a HashMap for lookup plus a VecDeque that
/// only tracks insertion order, so eviction never has to scan page bytes.
#[derive(Default)]
struct PageMemCache {
    entries: HashMap<String, Vec<u8>>,
    order: VecDeque<String>,
}

impl PageMemCache {
    fn get(&self, key: &str) -> Option<Vec<u8>> {
        self.entries.get(key).cloned()
    }

    fn put(&mut self, key: String, bytes: Vec<u8>) {
        if self.entries.contains_key(&key) {
            return;
        }
        if self.order.len() >= MEM_CACHE_CAP {
            if let Some(oldest) = self.order.pop_front() {
                self.entries.remove(&oldest);
            }
        }
        self.order.push_back(key.clone());
        self.entries.insert(key, bytes);
    }
}

pub struct PdfService {
    cache_dir: PathBuf,
    annotations_dir: PathBuf,
    semaphore: Arc<Semaphore>,
    mem_cache: Arc<Mutex<PageMemCache>>,
}

impl PdfService {
    pub fn new() -> Self {
        let cache_dir = xdg_cache_home().join("overfiles/pdf_pages");
        let annotations_dir = xdg_data_home().join("overfiles/pdf_annotations");
        let _ = fs::create_dir_all(&cache_dir);
        let _ = fs::create_dir_all(&annotations_dir);
        Self {
            cache_dir,
            annotations_dir,
            semaphore: Arc::new(Semaphore::new(4)),
            mem_cache: Arc::new(Mutex::new(PageMemCache::default())),
        }
    }

    fn page_key(path: &Path, mtime: i64, len: u64, page: u32, dpi: u32) -> String {
        let mut hasher = blake3::Hasher::new();
        hasher.update(path.to_string_lossy().as_bytes());
        hasher.update(&mtime.to_le_bytes());
        hasher.update(&len.to_le_bytes());
        hasher.update(&page.to_le_bytes());
        hasher.update(&dpi.to_le_bytes());
        hasher.finalize().to_hex().to_string()
    }

    fn mem_get(&self, key: &str) -> Option<Vec<u8>> {
        self.mem_cache.lock().ok()?.get(key)
    }

    fn mem_put(&self, key: String, bytes: Vec<u8>) {
        if let Ok(mut guard) = self.mem_cache.lock() {
            guard.put(key, bytes);
        }
    }

    pub async fn get_info(&self, path: &Path) -> Result<PdfInfo, String> {
        let path_owned = path.to_path_buf();
        tokio::task::spawn_blocking(move || get_pdf_info_blocking(&path_owned))
            .await
            .map_err(|e| e.to_string())?
    }

    pub async fn render_page(&self, path: &Path, page: u32, dpi: u32) -> Result<Vec<u8>, String> {
        let meta = tokio::fs::metadata(path)
            .await
            .map_err(|e| format!("Cannot read PDF file: {e}"))?;
        if !meta.is_file() {
            return Err("Not a regular file".to_string());
        }
        let mtime = meta.mtime();
        let len = meta.len();
        let dpi_clamped = dpi.clamp(48, 240);
        let page_clamped = page.max(1);

        let key = Self::page_key(path, mtime, len, page_clamped, dpi_clamped);
        if let Some(bytes) = self.mem_get(&key) {
            return Ok(bytes);
        }

        let cache_file = self.cache_dir.join(format!("{key}.jpg"));
        if let Ok(cached) = tokio::fs::read(&cache_file).await {
            if !cached.is_empty() {
                self.mem_put(key, cached.clone());
                return Ok(cached);
            }
        }

        let _permit = self
            .semaphore
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| "PDF render semaphore closed".to_string())?;

        if let Some(bytes) = self.mem_get(&key) {
            return Ok(bytes);
        }
        if let Ok(cached) = tokio::fs::read(&cache_file).await {
            if !cached.is_empty() {
                self.mem_put(key, cached.clone());
                return Ok(cached);
            }
        }

        let path_owned = path.to_path_buf();
        let cache_dir = self.cache_dir.clone();
        let mem_cache = self.mem_cache.clone();
        let batch_end = page_clamped.saturating_add(3);
        let tmp_dir = cache_dir.join(format!("batch_{key}"));

        tokio::task::spawn_blocking(move || {
            let _ = fs::create_dir_all(&tmp_dir);
            let tmp_prefix = tmp_dir.join("p");
            let max_px = ((dpi_clamped as f32 / 144.0) * 1150.0).round() as u32;

            let output = Command::new("pdftoppm")
                .arg("-jpeg")
                .arg("-jpegopt")
                .arg("quality=86")
                .arg("-scale-to")
                .arg(max_px.clamp(480, 2000).to_string())
                .arg("-f")
                .arg(page_clamped.to_string())
                .arg("-l")
                .arg(batch_end.to_string())
                .arg(&path_owned)
                .arg(&tmp_prefix)
                .output()
                .map_err(|e| format!("Failed to run pdftoppm: {e}"))?;

            if !output.status.success() {
                let _ = fs::remove_dir_all(&tmp_dir);
                let stderr = String::from_utf8_lossy(&output.stderr);
                return Err(format!("pdftoppm failed: {stderr}"));
            }

            let mut target_bytes: Option<Vec<u8>> = None;
            if let Ok(rd) = fs::read_dir(&tmp_dir) {
                for item in rd.flatten() {
                    let fpath = item.path();
                    let fname = fpath
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or_default();
                    // pdftoppm names files like "p-01.jpg" or "p-001.jpg"
                    let Some(num_part) = fname
                        .strip_prefix("p-")
                        .and_then(|s| s.strip_suffix(".jpg"))
                    else {
                        continue;
                    };
                    let Ok(pnum) = num_part.parse::<u32>() else {
                        continue;
                    };
                    let Ok(bytes) = fs::read(&fpath) else {
                        continue;
                    };
                    let pkey = Self::page_key(&path_owned, mtime, len, pnum, dpi_clamped);
                    let dest = cache_dir.join(format!("{pkey}.jpg"));
                    let _ = fs::rename(&fpath, &dest);
                    if let Ok(mut guard) = mem_cache.lock() {
                        guard.put(pkey, bytes.clone());
                    }
                    if pnum == page_clamped {
                        target_bytes = Some(bytes);
                    }
                }
            }
            let _ = fs::remove_dir_all(&tmp_dir);

            target_bytes.ok_or_else(|| "Rendered PDF page missing".to_string())
        })
        .await
        .map_err(|e| e.to_string())?
    }

    fn annotation_file(&self, path: &Path) -> PathBuf {
        let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        let key = blake3::hash(canonical.to_string_lossy().as_bytes()).to_hex();
        self.annotations_dir.join(format!("{key}.json"))
    }

    pub fn load_annotations(&self, path: &Path) -> Result<String, String> {
        let f = self.annotation_file(path);
        match fs::read_to_string(f) {
            Ok(s) => Ok(s),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok("[]".to_string()),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn save_annotations(&self, path: &Path, json: &str) -> Result<(), String> {
        let f = self.annotation_file(path);
        fs::create_dir_all(&self.annotations_dir).map_err(|e| e.to_string())?;
        fs::write(f, json).map_err(|e| e.to_string())
    }
}

pub fn get_pdf_info_blocking(path: &Path) -> Result<PdfInfo, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Cannot read PDF file: {e}"))?;
    let file_size = meta.len();

    let output = Command::new("pdfinfo")
        .arg(path)
        .output()
        .map_err(|e| format!("Failed to run pdfinfo: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Could not read PDF metadata: {stderr}"));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut page_count: u32 = 1;
    let mut title: Option<String> = None;
    let mut author: Option<String> = None;
    let mut page_width_pts: f64 = 595.0;
    let mut page_height_pts: f64 = 842.0;
    let mut encrypted = false;

    for line in stdout.lines() {
        let Some((key, val)) = line.split_once(':') else {
            continue;
        };
        let k = key.trim();
        let v = val.trim();
        match k {
            "Pages" => {
                if let Ok(p) = v.parse::<u32>() {
                    page_count = p.max(1);
                }
            }
            "Title" if !v.is_empty() => title = Some(v.to_string()),
            "Author" if !v.is_empty() => author = Some(v.to_string()),
            "Encrypted" => encrypted = v.starts_with("yes"),
            "Page size" => {
                let nums: Vec<f64> = v
                    .split_whitespace()
                    .filter_map(|tok| tok.parse::<f64>().ok())
                    .collect();
                if nums.len() >= 2 {
                    page_width_pts = nums[0];
                    page_height_pts = nums[1];
                }
            }
            _ => {}
        }
    }

    Ok(PdfInfo {
        path: path.to_string_lossy().into_owned(),
        page_count,
        title,
        author,
        page_width_pts,
        page_height_pts,
        file_size,
        encrypted,
    })
}

pub async fn search_pdf_text(path: String, query: String) -> Result<Vec<PdfSearchHit>, String> {
    let q = query.trim().to_string();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    tokio::task::spawn_blocking(move || search_pdf_text_blocking(Path::new(&path), &q))
        .await
        .map_err(|e| e.to_string())?
}

pub fn search_pdf_text_blocking(path: &Path, query: &str) -> Result<Vec<PdfSearchHit>, String> {
    let output = Command::new("pdftotext")
        .arg(path)
        .arg("-")
        .output()
        .map_err(|e| format!("Failed to run pdftotext: {e}"))?;

    if !output.status.success() {
        return Err("Failed to extract PDF text".to_string());
    }

    let text = String::from_utf8_lossy(&output.stdout);
    let q_lower = query.to_lowercase();
    let mut hits = Vec::new();

    for (idx, page_text) in text.split('\x0c').enumerate() {
        let lower = page_text.to_lowercase();
        let count = lower.matches(&q_lower).count();
        if count > 0 {
            let pos = lower.find(&q_lower).unwrap_or(0);
            let start = lower[..pos]
                .char_indices()
                .rev()
                .nth(30)
                .map(|(i, _)| i)
                .unwrap_or(0);
            let end = page_text[pos..]
                .char_indices()
                .nth(90)
                .map(|(i, _)| pos + i)
                .unwrap_or(page_text.len());
            let snippet = page_text[start..end].replace('\n', " ").trim().to_string();
            hits.push(PdfSearchHit {
                page: (idx + 1) as u32,
                snippet,
                matches: count,
            });
        }
    }

    Ok(hits)
}

pub async fn extract_pdf_page_text(path: String, page: u32) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let output = Command::new("pdftotext")
            .arg("-f")
            .arg(page.max(1).to_string())
            .arg("-l")
            .arg(page.max(1).to_string())
            .arg(&path)
            .arg("-")
            .output()
            .map_err(|e| format!("Failed to run pdftotext: {e}"))?;
        if !output.status.success() {
            return Err("Failed to extract page text".to_string());
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}
