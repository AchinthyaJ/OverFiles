use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, BufReader, Read};
use std::path::{Component, Path, PathBuf};
use std::process::Command;

use zip::ZipArchive;

use crate::models::{ZipEntryInfo, ZipEntryPreview, ZipListing};
use crate::util::detect_mime;

#[derive(Clone, Copy, PartialEq, Eq)]
enum ArchiveKind {
    Zip,
    Tar,
    SevenZip,
}

fn detect_archive_kind(path: &Path) -> ArchiveKind {
    let lower = path
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if lower.ends_with(".tar")
        || lower.ends_with(".tar.gz")
        || lower.ends_with(".tgz")
        || lower.ends_with(".tar.bz2")
        || lower.ends_with(".tbz2")
        || lower.ends_with(".tar.xz")
        || lower.ends_with(".txz")
        || lower.ends_with(".tar.zst")
        || lower.ends_with(".tzst")
    {
        return ArchiveKind::Tar;
    }
    if lower.ends_with(".zip") || lower.ends_with(".cbz") || lower.ends_with(".jar") || lower.ends_with(".apk") {
        return ArchiveKind::Zip;
    }
    if lower.ends_with(".7z") || lower.ends_with(".rar") || lower.ends_with(".cbr") || lower.ends_with(".iso") {
        return ArchiveKind::SevenZip;
    }
    if let Ok(mut f) = File::open(path) {
        let mut hdr = [0u8; 4];
        if f.read_exact(&mut hdr).is_ok() && &hdr[..2] == b"PK" {
            return ArchiveKind::Zip;
        }
    }
    ArchiveKind::SevenZip
}

fn normalize_zip_path(raw: &str) -> String {
    let mut s = raw.replace('\\', "/");
    while s.starts_with("./") {
        s = s[2..].to_string();
    }
    s.trim_matches('/').to_string()
}

fn dos_datetime_to_ms(dt: zip::DateTime) -> Option<i64> {
    civil_datetime_to_ms(
        dt.year() as i64,
        dt.month() as i64,
        dt.day() as i64,
        dt.hour() as i64,
        dt.minute() as i64,
        dt.second() as i64,
    )
}

fn civil_datetime_to_ms(
    year: i64,
    month: i64,
    day: i64,
    hour: i64,
    minute: i64,
    second: i64,
) -> Option<i64> {
    if !(1970..=2107).contains(&year) || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    let secs = days * 86_400 + hour * 3600 + minute * 60 + second;
    Some(secs * 1000)
}

fn parse_iso_datetime_ms(s: &str) -> Option<i64> {
    let mut parts = s.trim().split_whitespace();
    let date = parts.next()?;
    let time = parts.next()?;
    let mut d = date.split('-');
    let year: i64 = d.next()?.parse().ok()?;
    let month: i64 = d.next()?.parse().ok()?;
    let day: i64 = d.next()?.parse().ok()?;
    let time_base = time.split('.').next().unwrap_or(time);
    let mut t = time_base.split(':');
    let hour: i64 = t.next()?.parse().ok()?;
    let minute: i64 = t.next()?.parse().ok()?;
    let second: i64 = t.next()?.parse().ok()?;
    civil_datetime_to_ms(year, month, day, hour, minute, second)
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn synthesize_parents(
    norm: &str,
    seen_dirs: &mut HashSet<String>,
    seen_paths: &mut HashSet<String>,
    total_dirs: &mut usize,
    entries: &mut Vec<ZipEntryInfo>,
) {
    let parts: Vec<&str> = norm.split('/').collect();
    if parts.len() <= 1 {
        return;
    }
    let mut prefix = String::new();
    for part in &parts[..parts.len() - 1] {
        if !prefix.is_empty() {
            prefix.push('/');
        }
        prefix.push_str(part);
        if seen_dirs.insert(prefix.clone()) && seen_paths.insert(prefix.clone()) {
            *total_dirs += 1;
            entries.push(ZipEntryInfo {
                path: prefix.clone(),
                name: (*part).to_string(),
                is_dir: true,
                compressed_size: 0,
                uncompressed_size: 0,
                compression_method: "Folder".to_string(),
                modified_ms: None,
                crc32: 0,
                is_encrypted: false,
            });
        }
    }
}

pub async fn list_zip_contents(path: String) -> Result<ZipListing, String> {
    tokio::task::spawn_blocking(move || list_zip_contents_blocking(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

pub fn list_zip_contents_blocking(path: &Path) -> Result<ZipListing, String> {
    match detect_archive_kind(path) {
        ArchiveKind::Zip => list_zip_native(path),
        ArchiveKind::Tar => list_tar_cli(path),
        ArchiveKind::SevenZip => list_7z_cli(path),
    }
}

fn list_zip_native(path: &Path) -> Result<ZipListing, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Cannot access archive: {e}"))?;
    let archive_size = meta.len();
    let file = File::open(path).map_err(|e| format!("Cannot open archive: {e}"))?;
    let mut archive =
        ZipArchive::new(BufReader::new(file)).map_err(|e| format!("Invalid ZIP archive: {e}"))?;

    let mut entries = Vec::with_capacity(archive.len());
    let mut seen_dirs = HashSet::<String>::new();
    let mut seen_paths = HashSet::<String>::new();
    let mut total_files = 0usize;
    let mut total_dirs = 0usize;
    let mut total_uncompressed = 0u64;
    let mut total_compressed = 0u64;

    for i in 0..archive.len() {
        let entry = archive
            .by_index_raw(i)
            .map_err(|e| format!("Failed reading ZIP entry: {e}"))?;
        let raw_name = entry.name();
        let is_dir = entry.is_dir() || raw_name.ends_with('/') || raw_name.ends_with('\\');
        let norm = normalize_zip_path(raw_name);
        if norm.is_empty() {
            continue;
        }

        synthesize_parents(&norm, &mut seen_dirs, &mut seen_paths, &mut total_dirs, &mut entries);
        let name = norm.rsplit('/').next().unwrap_or(&norm).to_string();

        if is_dir {
            if seen_dirs.insert(norm.clone()) {
                seen_paths.insert(norm.clone());
                total_dirs += 1;
                entries.push(ZipEntryInfo {
                    path: norm,
                    name,
                    is_dir: true,
                    compressed_size: 0,
                    uncompressed_size: 0,
                    compression_method: "Folder".to_string(),
                    modified_ms: entry.last_modified().and_then(dos_datetime_to_ms),
                    crc32: entry.crc32(),
                    is_encrypted: entry.encrypted(),
                });
            }
        } else if seen_paths.insert(norm.clone()) {
            let compressed_size = entry.compressed_size();
            let uncompressed_size = entry.size();
            total_files += 1;
            total_uncompressed = total_uncompressed.saturating_add(uncompressed_size);
            total_compressed = total_compressed.saturating_add(compressed_size);
            entries.push(ZipEntryInfo {
                path: norm,
                name,
                is_dir: false,
                compressed_size,
                uncompressed_size,
                compression_method: format!("{:?}", entry.compression()),
                modified_ms: entry.last_modified().and_then(dos_datetime_to_ms),
                crc32: entry.crc32(),
                is_encrypted: entry.encrypted(),
            });
        }
    }

    Ok(ZipListing {
        archive_path: path.to_string_lossy().into_owned(),
        archive_size,
        total_files,
        total_dirs,
        total_uncompressed,
        total_compressed,
        entries,
    })
}

fn list_tar_cli(path: &Path) -> Result<ZipListing, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Cannot access archive: {e}"))?;
    let archive_size = meta.len();
    let output = Command::new("tar")
        .args(["--utc", "--full-time", "-tvf"])
        .arg(path)
        .output()
        .map_err(|e| format!("Failed to run tar: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Failed reading TAR archive: {stderr}"));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut entries = Vec::new();
    let mut seen_dirs = HashSet::<String>::new();
    let mut seen_paths = HashSet::<String>::new();
    let mut total_files = 0usize;
    let mut total_dirs = 0usize;
    let mut total_uncompressed = 0u64;

    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut cols = trimmed.splitn(6, char::is_whitespace);
        let Some(perms) = cols.next() else { continue };
        let Some(_owner) = cols.next() else { continue };
        let Some(size_s) = cols.next() else { continue };
        let Some(date_s) = cols.next() else { continue };
        let Some(time_s) = cols.next() else { continue };
        let Some(rest) = cols.next() else { continue };
        let rest = rest.trim_start();
        let raw_name = rest.split(" -> ").next().unwrap_or(rest);
        let is_dir = perms.starts_with('d') || raw_name.ends_with('/');
        let norm = normalize_zip_path(raw_name);
        if norm.is_empty() {
            continue;
        }

        synthesize_parents(&norm, &mut seen_dirs, &mut seen_paths, &mut total_dirs, &mut entries);
        let name = norm.rsplit('/').next().unwrap_or(&norm).to_string();
        let modified_ms = parse_iso_datetime_ms(&format!("{date_s} {time_s}"));

        if is_dir {
            if seen_dirs.insert(norm.clone()) {
                seen_paths.insert(norm.clone());
                total_dirs += 1;
                entries.push(ZipEntryInfo {
                    path: norm,
                    name,
                    is_dir: true,
                    compressed_size: 0,
                    uncompressed_size: 0,
                    compression_method: "Folder".to_string(),
                    modified_ms,
                    crc32: 0,
                    is_encrypted: false,
                });
            }
        } else if seen_paths.insert(norm.clone()) {
            let size = size_s.parse::<u64>().unwrap_or(0);
            total_files += 1;
            total_uncompressed = total_uncompressed.saturating_add(size);
            entries.push(ZipEntryInfo {
                path: norm,
                name,
                is_dir: false,
                compressed_size: size,
                uncompressed_size: size,
                compression_method: "TAR".to_string(),
                modified_ms,
                crc32: 0,
                is_encrypted: false,
            });
        }
    }

    Ok(ZipListing {
        archive_path: path.to_string_lossy().into_owned(),
        archive_size,
        total_files,
        total_dirs,
        total_uncompressed,
        total_compressed: archive_size,
        entries,
    })
}

fn list_7z_cli(path: &Path) -> Result<ZipListing, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Cannot access archive: {e}"))?;
    let archive_size = meta.len();
    let output = Command::new("7z")
        .args(["l", "-slt", "-ba"])
        .arg(path)
        .output()
        .map_err(|e| format!("Failed to run 7z: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Failed reading archive: {stderr}"));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut entries = Vec::new();
    let mut seen_dirs = HashSet::<String>::new();
    let mut seen_paths = HashSet::<String>::new();
    let mut total_files = 0usize;
    let mut total_dirs = 0usize;
    let mut total_uncompressed = 0u64;
    let mut total_compressed = 0u64;

    for block in stdout.split("\n\n") {
        let mut entry_path = None::<String>;
        let mut size = 0u64;
        let mut packed = 0u64;
        let mut is_dir = false;
        let mut modified_ms = None;
        let mut crc32 = 0u32;
        let mut encrypted = false;
        let mut method = "Archive".to_string();

        for line in block.lines() {
            let Some((k, v)) = line.split_once(" = ") else {
                continue;
            };
            match k.trim() {
                "Path" => entry_path = Some(v.trim().to_string()),
                "Size" => size = v.trim().parse().unwrap_or(0),
                "Packed Size" => packed = v.trim().parse().unwrap_or(0),
                "Folder" => is_dir = v.trim() == "+",
                "Attributes" => {
                    if v.trim().starts_with('D') {
                        is_dir = true;
                    }
                }
                "Modified" => modified_ms = parse_iso_datetime_ms(v.trim()),
                "CRC" => crc32 = u32::from_str_radix(v.trim(), 16).unwrap_or(0),
                "Encrypted" => encrypted = v.trim() == "+",
                "Method" => {
                    let m = v.trim();
                    if !m.is_empty() {
                        method = m.to_string();
                    }
                }
                _ => {}
            }
        }

        let Some(raw) = entry_path else { continue };
        let norm = normalize_zip_path(&raw);
        if norm.is_empty() {
            continue;
        }
        synthesize_parents(&norm, &mut seen_dirs, &mut seen_paths, &mut total_dirs, &mut entries);
        let name = norm.rsplit('/').next().unwrap_or(&norm).to_string();

        if is_dir {
            if seen_dirs.insert(norm.clone()) {
                seen_paths.insert(norm.clone());
                total_dirs += 1;
                entries.push(ZipEntryInfo {
                    path: norm,
                    name,
                    is_dir: true,
                    compressed_size: 0,
                    uncompressed_size: 0,
                    compression_method: "Folder".to_string(),
                    modified_ms,
                    crc32,
                    is_encrypted: encrypted,
                });
            }
        } else if seen_paths.insert(norm.clone()) {
            total_files += 1;
            total_uncompressed = total_uncompressed.saturating_add(size);
            total_compressed = total_compressed.saturating_add(packed);
            entries.push(ZipEntryInfo {
                path: norm,
                name,
                is_dir: false,
                compressed_size: packed,
                uncompressed_size: size,
                compression_method: method,
                modified_ms,
                crc32,
                is_encrypted: encrypted,
            });
        }
    }

    Ok(ZipListing {
        archive_path: path.to_string_lossy().into_owned(),
        archive_size,
        total_files,
        total_dirs,
        total_uncompressed,
        total_compressed,
        entries,
    })
}

fn build_preview_from_bytes(
    target: String,
    mime_type: String,
    total_size: u64,
    buf: Vec<u8>,
) -> ZipEntryPreview {
    let is_web_image = matches!(
        mime_type.as_str(),
        "image/png"
            | "image/jpeg"
            | "image/webp"
            | "image/gif"
            | "image/bmp"
            | "image/svg+xml"
            | "image/x-icon"
            | "image/vnd.microsoft.icon"
            | "image/avif"
    );

    if is_web_image && buf.len() <= 10 * 1024 * 1024 {
        let b64 = encode_base64(&buf);
        return ZipEntryPreview {
            path: target,
            mime_type: mime_type.clone(),
            size: total_size,
            text: None,
            data_url: Some(format!("data:{mime_type};base64,{b64}")),
            truncated: false,
        };
    }

    const MAX_TEXT_PREVIEW: usize = 256 * 1024;
    let slice = if buf.len() > MAX_TEXT_PREVIEW {
        &buf[..MAX_TEXT_PREVIEW]
    } else {
        &buf[..]
    };
    let is_binary = slice.contains(&0);
    let text = if is_binary {
        None
    } else {
        match String::from_utf8(slice.to_vec()) {
            Ok(s) => Some(s),
            Err(e) => {
                if mime_type.starts_with("text/") {
                    Some(String::from_utf8_lossy(e.as_bytes()).into_owned())
                } else {
                    None
                }
            }
        }
    };

    ZipEntryPreview {
        path: target,
        mime_type,
        size: total_size,
        text,
        data_url: None,
        truncated: total_size > MAX_TEXT_PREVIEW as u64,
    }
}

pub async fn preview_zip_entry(archive_path: String, entry_path: String) -> Result<ZipEntryPreview, String> {
    tokio::task::spawn_blocking(move || {
        preview_zip_entry_blocking(Path::new(&archive_path), &entry_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn preview_zip_entry_blocking(archive_path: &Path, entry_path: &str) -> Result<ZipEntryPreview, String> {
    let target = normalize_zip_path(entry_path);
    let mime_type = detect_mime(Path::new(&target), false, false);

    match detect_archive_kind(archive_path) {
        ArchiveKind::Zip => {
            let file = File::open(archive_path).map_err(|e| format!("Cannot open archive: {e}"))?;
            let mut archive = ZipArchive::new(BufReader::new(file))
                .map_err(|e| format!("Invalid ZIP archive: {e}"))?;

            let mut matched_idx = None;
            for i in 0..archive.len() {
                let raw = archive
                    .by_index_raw(i)
                    .map_err(|e| format!("Failed reading ZIP entry: {e}"))?;
                if normalize_zip_path(raw.name()) == target {
                    matched_idx = Some(i);
                    break;
                }
            }

            let idx = matched_idx.ok_or_else(|| format!("Entry not found: {target}"))?;
            let entry = archive.by_index(idx).map_err(|e| {
                let msg = e.to_string();
                if msg.to_lowercase().contains("password") || msg.to_lowercase().contains("encrypt") {
                    "Entry is encrypted and cannot be previewed.".to_string()
                } else {
                    format!("Cannot read entry: {msg}")
                }
            })?;

            if entry.is_dir() {
                return Err("Cannot preview a folder.".to_string());
            }
            if entry.encrypted() {
                return Err("Entry is encrypted and cannot be previewed.".to_string());
            }

            let size = entry.size();
            let cap = if mime_type.starts_with("image/") {
                10 * 1024 * 1024
            } else {
                256 * 1024
            };
            let mut buf = Vec::with_capacity((size as usize).min(cap));
            entry
                .take(cap as u64 + 1)
                .read_to_end(&mut buf)
                .map_err(|e| format!("Failed to decompress entry: {e}"))?;
            Ok(build_preview_from_bytes(target, mime_type, size, buf))
        }
        ArchiveKind::Tar => {
            let output = Command::new("tar")
                .arg("-xOf")
                .arg(archive_path)
                .arg(&target)
                .output()
                .map_err(|e| format!("Failed to run tar: {e}"))?;
            if !output.status.success() {
                return Err(format!("Cannot read entry from TAR: {}", String::from_utf8_lossy(&output.stderr)));
            }
            let size = output.stdout.len() as u64;
            Ok(build_preview_from_bytes(target, mime_type, size, output.stdout))
        }
        ArchiveKind::SevenZip => {
            let output = Command::new("7z")
                .args(["x", "-so", "-p-"])
                .arg(archive_path)
                .arg(&target)
                .output()
                .map_err(|e| format!("Failed to run 7z: {e}"))?;
            if !output.status.success() {
                return Err(format!("Cannot read entry from archive: {}", String::from_utf8_lossy(&output.stderr)));
            }
            let size = output.stdout.len() as u64;
            Ok(build_preview_from_bytes(target, mime_type, size, output.stdout))
        }
    }
}

fn sanitize_relative_path(rel: &Path) -> Option<PathBuf> {
    let mut clean = PathBuf::new();
    for comp in rel.components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if clean.as_os_str().is_empty() {
        None
    } else {
        Some(clean)
    }
}

pub async fn extract_zip(
    archive_path: String,
    dest_dir: String,
    entry_paths: Option<Vec<String>>,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || {
        extract_zip_blocking(Path::new(&archive_path), Path::new(&dest_dir), entry_paths)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn extract_zip_blocking(
    archive_path: &Path,
    dest_dir: &Path,
    entry_paths: Option<Vec<String>>,
) -> Result<Vec<String>, String> {
    match detect_archive_kind(archive_path) {
        ArchiveKind::Zip => extract_zip_native(archive_path, dest_dir, entry_paths),
        ArchiveKind::Tar => extract_tar_cli(archive_path, dest_dir, entry_paths),
        ArchiveKind::SevenZip => extract_7z_cli(archive_path, dest_dir, entry_paths),
    }
}

fn extract_zip_native(
    archive_path: &Path,
    dest_dir: &Path,
    entry_paths: Option<Vec<String>>,
) -> Result<Vec<String>, String> {
    let file = File::open(archive_path).map_err(|e| format!("Cannot open archive: {e}"))?;
    let mut archive =
        ZipArchive::new(BufReader::new(file)).map_err(|e| format!("Invalid ZIP archive: {e}"))?;

    fs::create_dir_all(dest_dir).map_err(|e| format!("Cannot create destination folder: {e}"))?;

    let normalized_targets: Option<Vec<String>> = entry_paths.map(|list| {
        list.into_iter()
            .map(|p| normalize_zip_path(&p))
            .filter(|p| !p.is_empty())
            .collect()
    });

    let mut extracted = Vec::new();

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Failed reading ZIP entry: {e}"))?;

        let Some(enclosed) = entry.enclosed_name() else {
            continue;
        };
        let norm = normalize_zip_path(&enclosed.to_string_lossy());
        if norm.is_empty() {
            continue;
        }

        let rel_out = if let Some(ref targets) = normalized_targets {
            let mut matched_rel = None;
            for target in targets {
                if &norm == target {
                    let file_name = Path::new(&norm)
                        .file_name()
                        .map(PathBuf::from)
                        .unwrap_or_else(|| PathBuf::from(&norm));
                    matched_rel = Some(file_name);
                    break;
                }
                let prefix = format!("{target}/");
                if norm.starts_with(&prefix) {
                    let base = Path::new(target)
                        .file_name()
                        .map(PathBuf::from)
                        .unwrap_or_default();
                    let sub = &norm[prefix.len()..];
                    matched_rel = Some(base.join(sub));
                    break;
                }
            }
            let Some(rel) = matched_rel else {
                continue;
            };
            let Some(clean) = sanitize_relative_path(&rel) else {
                continue;
            };
            clean
        } else {
            let Some(clean) = sanitize_relative_path(&enclosed) else {
                continue;
            };
            clean
        };

        let out_path = dest_dir.join(&rel_out);
        if entry.is_dir() {
            fs::create_dir_all(&out_path)
                .map_err(|e| format!("Failed creating folder {}: {e}", out_path.display()))?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed creating parent folder: {e}"))?;
            }
            let mut out_file = File::create(&out_path)
                .map_err(|e| format!("Failed creating file {}: {e}", out_path.display()))?;
            io::copy(&mut entry, &mut out_file)
                .map_err(|e| format!("Failed extracting {}: {e}", norm))?;
            extracted.push(out_path.to_string_lossy().into_owned());
        }
    }

    Ok(extracted)
}

fn extract_tar_cli(
    archive_path: &Path,
    dest_dir: &Path,
    entry_paths: Option<Vec<String>>,
) -> Result<Vec<String>, String> {
    fs::create_dir_all(dest_dir).map_err(|e| format!("Cannot create destination folder: {e}"))?;
    let mut cmd = Command::new("tar");
    cmd.arg("-xf").arg(archive_path).arg("-C").arg(dest_dir);
    if let Some(ref targets) = entry_paths {
        for t in targets {
            let clean = normalize_zip_path(t);
            if !clean.is_empty() && !clean.contains("..") {
                cmd.arg(clean);
            }
        }
    }
    let output = cmd.output().map_err(|e| format!("Failed to run tar: {e}"))?;
    if !output.status.success() {
        return Err(format!("TAR extraction failed: {}", String::from_utf8_lossy(&output.stderr)));
    }
    Ok(entry_paths
        .unwrap_or_else(|| vec![dest_dir.to_string_lossy().into_owned()])
        .into_iter()
        .map(|p| dest_dir.join(p).to_string_lossy().into_owned())
        .collect())
}

fn extract_7z_cli(
    archive_path: &Path,
    dest_dir: &Path,
    entry_paths: Option<Vec<String>>,
) -> Result<Vec<String>, String> {
    fs::create_dir_all(dest_dir).map_err(|e| format!("Cannot create destination folder: {e}"))?;
    let mut cmd = Command::new("7z");
    cmd.arg("x")
        .arg("-y")
        .arg(format!("-o{}", dest_dir.display()))
        .arg(archive_path);
    if let Some(ref targets) = entry_paths {
        for t in targets {
            let clean = normalize_zip_path(t);
            if !clean.is_empty() && !clean.contains("..") {
                cmd.arg(clean);
            }
        }
    }
    let output = cmd.output().map_err(|e| format!("Failed to run 7z: {e}"))?;
    if !output.status.success() {
        return Err(format!("Extraction failed: {}", String::from_utf8_lossy(&output.stderr)));
    }
    Ok(entry_paths
        .unwrap_or_else(|| vec![dest_dir.to_string_lossy().into_owned()])
        .into_iter()
        .map(|p| dest_dir.join(p).to_string_lossy().into_owned())
        .collect())
}
