use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::models::FileEntry;
use crate::util::{build_file_entry, percent_decode, percent_encode_path};
use crate::xdg::xdg_data_home;

pub fn trash_root() -> PathBuf {
    xdg_data_home().join("Trash")
}

pub fn ensure_trash_dirs() -> Result<(PathBuf, PathBuf), String> {
    let root = trash_root();
    let files = root.join("files");
    let info = root.join("info");
    fs::create_dir_all(&files).map_err(|e| e.to_string())?;
    fs::create_dir_all(&info).map_err(|e| e.to_string())?;
    Ok((files, info))
}

fn format_utc_datetime_now() -> (String, i64) {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    // Civil date from unix timestamp (Howard Hinnant's algorithm)
    let z = secs.div_euclid(86400) + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    let rem = secs.rem_euclid(86400);
    let hour = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;
    (
        format!("{year:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}"),
        secs * 1000,
    )
}

fn parse_trashinfo(info_path: &Path) -> (Option<String>, Option<i64>) {
    let Ok(content) = fs::read_to_string(info_path) else {
        return (None, None);
    };
    let mut orig_path = None;
    let mut deleted_ms = None;
    let mut in_section = false;
    for line in content.lines() {
        let line = line.trim();
        if line == "[Trash Info]" {
            in_section = true;
            continue;
        }
        if line.starts_with('[') {
            in_section = false;
            continue;
        }
        if !in_section {
            continue;
        }
        if let Some(p) = line.strip_prefix("Path=") {
            orig_path = Some(percent_decode(p.trim()));
        } else if let Some(d) = line.strip_prefix("DeletionDate=") {
            deleted_ms = parse_deletion_date_ms(d.trim());
        }
    }
    (orig_path, deleted_ms)
}

fn parse_deletion_date_ms(s: &str) -> Option<i64> {
    let (date, time) = s.split_once('T')?;
    let dp: Vec<i64> = date.split('-').filter_map(|v| v.parse().ok()).collect();
    let tp: Vec<i64> = time.split(':').filter_map(|v| v.parse().ok()).collect();
    if dp.len() != 3 || tp.len() != 3 {
        return None;
    }
    // Inverse Howard Hinnant
    let y = dp[0] - if dp[1] <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = dp[1] as u64;
    let d = dp[2] as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + (doe as i64) - 719468;
    let secs = days * 86400 + tp[0] * 3600 + tp[1] * 60 + tp[2];
    Some(secs * 1000)
}

pub fn list_trash_entries() -> Result<Vec<FileEntry>, String> {
    let (files_dir, info_dir) = ensure_trash_dirs()?;
    let Ok(rd) = fs::read_dir(&files_dir) else {
        return Ok(Vec::new());
    };
    let mut entries = Vec::new();
    for item in rd.flatten() {
        let path = item.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        let mut entry = build_file_entry(&path, &meta, false);
        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let info_name = format!("{file_name}.trashinfo");
        let info_path = info_dir.join(&info_name);
        let (orig, deleted_ms) = parse_trashinfo(&info_path);
        entry.trash_original_path = orig;
        entry.trash_deleted_at_ms = deleted_ms;
        entry.trash_info_name = Some(file_name);
        entries.push(entry);
    }
    Ok(entries)
}

pub fn move_to_trash(src: &Path) -> Result<(PathBuf, PathBuf), String> {
    if !src.exists() && fs::symlink_metadata(src).is_err() {
        return Err(format!("Path does not exist: {}", src.display()));
    }
    let abs_src = if src.is_absolute() {
        src.to_path_buf()
    } else {
        std::env::current_dir()
            .map_err(|e| e.to_string())?
            .join(src)
    };
    let (files_dir, info_dir) = ensure_trash_dirs()?;
    let base_name = abs_src
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .ok_or_else(|| "Invalid file name".to_string())?;

    let (deletion_date, _) = format_utc_datetime_now();
    let encoded_orig = percent_encode_path(&abs_src.to_string_lossy());
    let trash_info_body = format!(
        "[Trash Info]\nPath={encoded_orig}\nDeletionDate={deletion_date}\n"
    );

    // Atomically reserve unique .trashinfo with O_CREAT | O_EXCL per Freedesktop spec
    let mut counter = 0u32;
    let (dest_file, info_file) = loop {
        let candidate_name = if counter == 0 {
            base_name.clone()
        } else {
            match abs_src.extension().and_then(|e| e.to_str()) {
                Some(ext) if !abs_src.is_dir() => {
                    let stem = abs_src
                        .file_stem()
                        .map(|s| s.to_string_lossy().into_owned())
                        .unwrap_or_else(|| base_name.clone());
                    format!("{stem}.{counter}.{ext}")
                }
                _ => format!("{base_name}.{counter}"),
            }
        };
        let dest_candidate = files_dir.join(&candidate_name);
        let info_candidate = info_dir.join(format!("{candidate_name}.trashinfo"));
        if dest_candidate.exists() || fs::symlink_metadata(&dest_candidate).is_ok() {
            counter += 1;
            continue;
        }
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&info_candidate)
        {
            Ok(mut f) => {
                if let Err(e) = f.write_all(trash_info_body.as_bytes()) {
                    let _ = fs::remove_file(&info_candidate);
                    return Err(format!("Failed writing trashinfo: {e}"));
                }
                break (dest_candidate, info_candidate);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                counter += 1;
            }
            Err(e) => return Err(format!("Failed creating trashinfo: {e}")),
        }
    };

    if let Err(rename_err) = fs::rename(&abs_src, &dest_file) {
        // Cross-filesystem move fallback
        if let Err(copy_err) = copy_recursive_blocking(&abs_src, &dest_file) {
            let _ = fs::remove_file(&info_file);
            return Err(format!(
                "Failed to move to trash (rename: {rename_err}, copy: {copy_err})"
            ));
        }
        if let Err(del_err) = remove_path_blocking(&abs_src) {
            let _ = remove_path_blocking(&dest_file);
            let _ = fs::remove_file(&info_file);
            return Err(format!("Failed removing original after trash copy: {del_err}"));
        }
    }

    Ok((dest_file, info_file))
}

pub fn restore_from_trash(trash_item_path: &Path) -> Result<PathBuf, String> {
    let (files_dir, info_dir) = ensure_trash_dirs()?;
    let file_name = trash_item_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .ok_or_else(|| "Invalid trash item".to_string())?;
    let actual_file = files_dir.join(&file_name);
    let info_file = info_dir.join(format!("{file_name}.trashinfo"));

    let (orig_opt, _) = parse_trashinfo(&info_file);
    let orig_str = orig_opt.ok_or_else(|| "Missing original path in .trashinfo".to_string())?;
    let orig_path = PathBuf::from(&orig_str);

    if let Some(parent) = orig_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let mut target = orig_path.clone();
    if target.exists() || fs::symlink_metadata(&target).is_ok() {
        let stem = orig_path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| file_name.clone());
        let ext = orig_path
            .extension()
            .map(|e| e.to_string_lossy().into_owned());
        let parent = orig_path.parent().unwrap_or_else(|| Path::new("/"));
        let mut idx = 1u32;
        loop {
            let candidate = match &ext {
                Some(e) if !actual_file.is_dir() => parent.join(format!("{stem} (restored {idx}).{e}")),
                _ => parent.join(format!("{stem} (restored {idx})")),
            };
            if !candidate.exists() && fs::symlink_metadata(&candidate).is_err() {
                target = candidate;
                break;
            }
            idx += 1;
        }
    }

    if fs::rename(&actual_file, &target).is_err() {
        copy_recursive_blocking(&actual_file, &target)?;
        remove_path_blocking(&actual_file)?;
    }
    let _ = fs::remove_file(&info_file);
    Ok(target)
}

pub fn delete_trash_item(trash_item_path: &Path) -> Result<(), String> {
    let (files_dir, info_dir) = ensure_trash_dirs()?;
    let file_name = trash_item_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .ok_or_else(|| "Invalid trash item".to_string())?;
    let actual_file = files_dir.join(&file_name);
    let info_file = info_dir.join(format!("{file_name}.trashinfo"));
    if actual_file.exists() || fs::symlink_metadata(&actual_file).is_ok() {
        remove_path_blocking(&actual_file)?;
    }
    if info_file.exists() {
        let _ = fs::remove_file(&info_file);
    }
    Ok(())
}

pub fn empty_trash() -> Result<usize, String> {
    let (files_dir, info_dir) = ensure_trash_dirs()?;
    let mut count = 0usize;
    if let Ok(rd) = fs::read_dir(&files_dir) {
        for item in rd.flatten() {
            remove_path_blocking(&item.path())?;
            count += 1;
        }
    }
    if let Ok(rd) = fs::read_dir(&info_dir) {
        for item in rd.flatten() {
            let _ = fs::remove_file(item.path());
        }
    }
    Ok(count)
}

pub fn remove_path_blocking(path: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if meta.is_dir() && !meta.file_type().is_symlink() {
        fs::remove_dir_all(path).map_err(|e| e.to_string())
    } else {
        fs::remove_file(path).map_err(|e| e.to_string())
    }
}

pub fn copy_recursive_blocking(src: &Path, dst: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(src).map_err(|e| e.to_string())?;
    if meta.file_type().is_symlink() {
        let target = fs::read_link(src).map_err(|e| e.to_string())?;
        std::os::unix::fs::symlink(target, dst).map_err(|e| e.to_string())?;
        return Ok(());
    }
    if meta.is_dir() {
        fs::create_dir_all(dst).map_err(|e| e.to_string())?;
        for entry in fs::read_dir(src).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            copy_recursive_blocking(&entry.path(), &dst.join(entry.file_name()))?;
        }
        let _ = fs::set_permissions(dst, meta.permissions());
        return Ok(());
    }
    fs::copy(src, dst).map_err(|e| e.to_string())?;
    let _ = fs::set_permissions(dst, meta.permissions());
    Ok(())
}
