use std::collections::HashMap;
use std::ffi::CStr;
use std::fs::{self, Metadata};
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use crate::models::{EntryKind, FileEntry};

static UID_CACHE: OnceLock<Mutex<HashMap<u32, String>>> = OnceLock::new();
static GID_CACHE: OnceLock<Mutex<HashMap<u32, String>>> = OnceLock::new();

pub fn lookup_user(uid: u32) -> String {
    let cache = UID_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(name) = guard.get(&uid) {
            return name.clone();
        }
    }
    let resolved = unsafe {
        let mut pwd = std::mem::zeroed::<libc::passwd>();
        let mut buf = vec![0u8; 1024];
        let mut result: *mut libc::passwd = std::ptr::null_mut();
        let rc = libc::getpwuid_r(
            uid,
            &mut pwd,
            buf.as_mut_ptr() as *mut libc::c_char,
            buf.len(),
            &mut result,
        );
        if rc == 0 && !result.is_null() && !pwd.pw_name.is_null() {
            CStr::from_ptr(pwd.pw_name).to_string_lossy().into_owned()
        } else {
            uid.to_string()
        }
    };
    if let Ok(mut guard) = cache.lock() {
        guard.insert(uid, resolved.clone());
    }
    resolved
}

pub fn lookup_group(gid: u32) -> String {
    let cache = GID_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(name) = guard.get(&gid) {
            return name.clone();
        }
    }
    let resolved = unsafe {
        let mut grp = std::mem::zeroed::<libc::group>();
        let mut buf = vec![0u8; 1024];
        let mut result: *mut libc::group = std::ptr::null_mut();
        let rc = libc::getgrgid_r(
            gid,
            &mut grp,
            buf.as_mut_ptr() as *mut libc::c_char,
            buf.len(),
            &mut result,
        );
        if rc == 0 && !result.is_null() && !grp.gr_name.is_null() {
            CStr::from_ptr(grp.gr_name).to_string_lossy().into_owned()
        } else {
            gid.to_string()
        }
    };
    if let Ok(mut guard) = cache.lock() {
        guard.insert(gid, resolved.clone());
    }
    resolved
}

pub fn format_mode(mode: u32, kind: EntryKind) -> String {
    let prefix = match kind {
        EntryKind::Directory => 'd',
        EntryKind::Symlink => 'l',
        EntryKind::File => '-',
        EntryKind::Other => '?',
    };
    let mut s = String::with_capacity(10);
    s.push(prefix);
    let flags = [
        (0o400, 'r'),
        (0o200, 'w'),
        (0o100, 'x'),
        (0o040, 'r'),
        (0o020, 'w'),
        (0o010, 'x'),
        (0o004, 'r'),
        (0o002, 'w'),
        (0o001, 'x'),
    ];
    for (bit, ch) in flags {
        s.push(if mode & bit != 0 { ch } else { '-' });
    }
    s
}

pub fn system_time_to_ms(t: std::io::Result<std::time::SystemTime>) -> Option<i64> {
    t.ok()
        .and_then(|st| st.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
}

pub fn is_thumbnailable_mime(mime: &str) -> bool {
    matches!(
        mime,
        "image/png"
            | "image/x-png"
            | "image/apng"
            | "image/jpeg"
            | "image/pjpeg"
            | "image/webp"
            | "image/gif"
            | "image/bmp"
            | "image/x-bmp"
            | "image/x-ms-bmp"
            | "image/x-icon"
            | "image/vnd.microsoft.icon"
            | "image/tiff"
            | "image/svg+xml"
            | "image/avif"
    )
}

pub fn detect_mime(path: &Path, is_dir: bool, sniff_magic: bool) -> String {
    if is_dir {
        return "inode/directory".to_string();
    }
    if let Some(guess) = mime_guess::from_path(path).first() {
        return guess.essence_str().to_string();
    }
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        match ext.to_ascii_lowercase().as_str() {
            "jfif" => return "image/jpeg".to_string(),
            "avif" => return "image/avif".to_string(),
            "apng" => return "image/apng".to_string(),
            "mkv" => return "video/x-matroska".to_string(),
            "m4v" => return "video/x-m4v".to_string(),
            _ => {}
        }
    }
    if sniff_magic {
        if let Ok(Some(kind)) = infer::get_from_path(path) {
            return kind.mime_type().to_string();
        }
    }
    "application/octet-stream".to_string()
}

pub fn build_file_entry(path: &Path, lmeta: &Metadata, sniff_magic: bool) -> FileEntry {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned());

    let ft = lmeta.file_type();
    let is_symlink = ft.is_symlink();
    let mut symlink_target = None;
    let mut effective_meta = None;

    if is_symlink {
        symlink_target = fs::read_link(path)
            .ok()
            .map(|p| p.to_string_lossy().into_owned());
        effective_meta = fs::metadata(path).ok();
    }

    let target_meta = effective_meta.as_ref().unwrap_or(lmeta);
    let kind = if target_meta.is_dir() {
        EntryKind::Directory
    } else if target_meta.is_file() {
        EntryKind::File
    } else if is_symlink {
        EntryKind::Symlink
    } else {
        EntryKind::Other
    };

    let mode = target_meta.permissions().mode();
    let is_dir = kind == EntryKind::Directory;
    let extension = if is_dir {
        None
    } else {
        path.extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
    };
    let mime_type = detect_mime(path, is_dir, sniff_magic);
    let has_thumbnail = !is_dir && is_thumbnailable_mime(&mime_type);
    let is_hidden = name.starts_with('.');
    let is_executable = !is_dir && (mode & 0o111 != 0);
    let is_read_only = target_meta.permissions().readonly();

    FileEntry {
        path: path.to_string_lossy().into_owned(),
        name,
        kind,
        is_hidden,
        is_symlink,
        symlink_target,
        size: if is_dir { 0 } else { target_meta.len() },
        modified_ms: system_time_to_ms(target_meta.modified()),
        created_ms: system_time_to_ms(target_meta.created()),
        accessed_ms: system_time_to_ms(target_meta.accessed()),
        mode: mode & 0o7777,
        permissions_text: format_mode(mode, kind),
        owner: lookup_user(target_meta.uid()),
        group: lookup_group(target_meta.gid()),
        mime_type,
        extension,
        is_executable,
        is_read_only,
        has_thumbnail,
        trash_original_path: None,
        trash_deleted_at_ms: None,
        trash_info_name: None,
    }
}

pub fn percent_encode_path(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 8);
    for &b in input.as_bytes() {
        let safe = b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~' | b'/');
        if safe {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(char::from_digit((b >> 4) as u32, 16).unwrap().to_ascii_uppercase());
            out.push(char::from_digit((b & 0x0f) as u32, 16).unwrap().to_ascii_uppercase());
        }
    }
    out
}

pub fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((hi << 4) | lo) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}
