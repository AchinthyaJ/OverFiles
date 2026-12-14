use std::fs;
use std::io::Cursor;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use image::{ImageFormat, ImageReader};
use tokio::sync::Semaphore;

use crate::util::detect_mime;
use crate::xdg::xdg_cache_home;

pub struct ThumbnailService {
    cache_dir: PathBuf,
    semaphore: Arc<Semaphore>,
}

impl ThumbnailService {
    pub fn new() -> Self {
        Self::new_in(xdg_cache_home().join("overfiles/thumbnails"))
    }

    pub fn new_in(cache_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&cache_dir);
        Self {
            cache_dir,
            semaphore: Arc::new(Semaphore::new(4)),
        }
    }

    pub fn cache_dir(&self) -> PathBuf {
        self.cache_dir.clone()
    }

    pub async fn get_or_generate(&self, path: &Path, max_size: u32) -> Result<(Vec<u8>, String), String> {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .unwrap_or_default();

        if ext == "svg" {
            let bytes = tokio::fs::read(path).await.map_err(|e| e.to_string())?;
            return Ok((bytes, "image/svg+xml".to_string()));
        }

        let meta = tokio::fs::metadata(path).await.map_err(|e| e.to_string())?;
        if !meta.is_file() || meta.len() > 64 * 1024 * 1024 {
            return Err("File skipped for thumbnail".to_string());
        }

        if ext == "avif" {
            if meta.len() <= 16 * 1024 * 1024 {
                let bytes = tokio::fs::read(path).await.map_err(|e| e.to_string())?;
                return Ok((bytes, "image/avif".to_string()));
            }
            return Err("AVIF too large for direct thumbnail".to_string());
        }

        let mtime = meta.mtime();
        let len = meta.len();
        let size = max_size.clamp(64, 512);

        let mut hasher = blake3::Hasher::new();
        hasher.update(path.to_string_lossy().as_bytes());
        hasher.update(&mtime.to_le_bytes());
        hasher.update(&len.to_le_bytes());
        hasher.update(&size.to_le_bytes());
        let key = hasher.finalize().to_hex();
        let cache_file = self.cache_dir.join(format!("{key}.webp"));

        if let Ok(cached) = tokio::fs::read(&cache_file).await {
            if !cached.is_empty() {
                return Ok((cached, "image/webp".to_string()));
            }
        }

        let _permit = self
            .semaphore
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| "Thumbnail semaphore closed".to_string())?;

        // Re-check cache after waiting for permit
        if let Ok(cached) = tokio::fs::read(&cache_file).await {
            if !cached.is_empty() {
                return Ok((cached, "image/webp".to_string()));
            }
        }

        let path_owned = path.to_path_buf();
        let cache_owned = cache_file.clone();
        tokio::task::spawn_blocking(move || {
            let decoded = ImageReader::open(&path_owned)
                .map_err(|e| e.to_string())
                .and_then(|reader| reader.with_guessed_format().map_err(|e| e.to_string()))
                .and_then(|reader| reader.decode().map_err(|e| e.to_string()));

            match decoded {
                Ok(img) => {
                    let thumb = img.thumbnail(size, size);
                    let mut out = Cursor::new(Vec::new());
                    thumb
                        .write_to(&mut out, ImageFormat::WebP)
                        .map_err(|e| e.to_string())?;
                    let bytes = out.into_inner();
                    let tmp = cache_owned.with_extension("tmp");
                    if fs::write(&tmp, &bytes).is_ok() {
                        let _ = fs::rename(&tmp, &cache_owned);
                    }
                    Ok((bytes, "image/webp".to_string()))
                }
                Err(err) => {
                    // Fallback to raw image bytes for web-renderable images if small
                    if len <= 12 * 1024 * 1024 {
                        let mime = detect_mime(&path_owned, false, true);
                        if matches!(
                            mime.as_str(),
                            "image/png"
                                | "image/jpeg"
                                | "image/webp"
                                | "image/gif"
                                | "image/bmp"
                                | "image/svg+xml"
                                | "image/avif"
                                | "image/x-icon"
                        ) {
                            let bytes = fs::read(&path_owned).map_err(|e| e.to_string())?;
                            return Ok((bytes, mime));
                        }
                    }
                    Err(err)
                }
            }
        })
        .await
        .map_err(|e| e.to_string())?
    }
}
