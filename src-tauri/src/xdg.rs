use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use quick_xml::events::Event;
use quick_xml::Reader;

use crate::models::{AppAssociation, FileEntry, XdgDirs};
use crate::util::{build_file_entry, percent_decode};

pub fn home_dir() -> PathBuf {
    env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/"))
}

pub fn xdg_config_home() -> PathBuf {
    env::var_os("XDG_CONFIG_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home_dir().join(".config"))
}

pub fn xdg_data_home() -> PathBuf {
    env::var_os("XDG_DATA_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home_dir().join(".local/share"))
}

pub fn xdg_cache_home() -> PathBuf {
    env::var_os("XDG_CACHE_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home_dir().join(".cache"))
}

fn resolve_user_dir_value(raw: &str, home: &Path) -> Option<String> {
    let trimmed = raw.trim().trim_matches('"');
    let expanded = if let Some(rest) = trimmed.strip_prefix("$HOME/") {
        home.join(rest)
    } else if trimmed == "$HOME" {
        home.to_path_buf()
    } else if trimmed.starts_with('/') {
        PathBuf::from(trimmed)
    } else {
        return None;
    };
    if expanded.exists() {
        Some(expanded.to_string_lossy().into_owned())
    } else {
        None
    }
}

pub fn detect_xdg_dirs() -> XdgDirs {
    let home = home_dir();
    let mut map: HashMap<String, String> = HashMap::new();
    let user_dirs_file = xdg_config_home().join("user-dirs.dirs");

    if let Ok(content) = fs::read_to_string(&user_dirs_file) {
        for line in content.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            if let Some((k, v)) = line.split_once('=') {
                if let Some(resolved) = resolve_user_dir_value(v, &home) {
                    map.insert(k.trim().to_string(), resolved);
                }
            }
        }
    }

    let fallback = |key: &str, folder: &str| -> Option<String> {
        map.get(key).cloned().or_else(|| {
            let p = home.join(folder);
            if p.exists() {
                Some(p.to_string_lossy().into_owned())
            } else {
                None
            }
        })
    };

    let trash = xdg_data_home().join("Trash").to_string_lossy().into_owned();

    XdgDirs {
        home: home.to_string_lossy().into_owned(),
        desktop: fallback("XDG_DESKTOP_DIR", "Desktop"),
        documents: fallback("XDG_DOCUMENTS_DIR", "Documents"),
        downloads: fallback("XDG_DOWNLOAD_DIR", "Downloads"),
        pictures: fallback("XDG_PICTURES_DIR", "Pictures"),
        music: fallback("XDG_MUSIC_DIR", "Music"),
        videos: fallback("XDG_VIDEOS_DIR", "Videos"),
        trash,
    }
}

pub fn read_recent_files(limit: usize) -> Vec<FileEntry> {
    let xbel_path = xdg_data_home().join("recently-used.xbel");
    let Ok(content) = fs::read_to_string(&xbel_path) else {
        return Vec::new();
    };

    let mut reader = Reader::from_str(&content);
    // Only the newest `limit` entries are ever shown, and recently-used.xbel
    // can accumulate thousands of bookmarks from every app on the desktop, so
    // keep a size-bounded min-heap (O(n log limit)) instead of sorting all of
    // them (O(n log n)) just to throw away everything past the first `limit`.
    let mut heap: BinaryHeap<Reverse<(i64, String)>> = BinaryHeap::with_capacity(limit + 1);
    let mut seen = HashSet::new();

    loop {
        match reader.read_event() {
            Ok(Event::Start(ref e)) | Ok(Event::Empty(ref e)) => {
                if e.name().as_ref() == b"bookmark" {
                    let mut href = None;
                    let mut modified_ts = 0i64;
                    for attr in e.attributes().flatten() {
                        match attr.key.as_ref() {
                            b"href" => {
                                href = String::from_utf8(attr.value.to_vec()).ok();
                            }
                            b"modified" | b"visited" => {
                                if let Ok(s) = String::from_utf8(attr.value.to_vec()) {
                                    // Parse ISO-8601 roughly to sortable seconds/ms
                                    if let Some(ts) = parse_iso8601_approx_ms(&s) {
                                        if ts > modified_ts {
                                            modified_ts = ts;
                                        }
                                    }
                                }
                            }
                            _ => {}
                        }
                    }
                    if let Some(uri) = href {
                        if let Some(raw_path) = uri.strip_prefix("file://") {
                            let decoded = percent_decode(raw_path);
                            if limit > 0 && seen.insert(decoded.clone()) {
                                heap.push(Reverse((modified_ts, decoded)));
                                if heap.len() > limit {
                                    heap.pop();
                                }
                            }
                        }
                    }
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }

    let mut top: Vec<(i64, String)> = heap.into_iter().map(|Reverse(pair)| pair).collect();
    top.sort_by(|a, b| b.0.cmp(&a.0));

    let mut entries = Vec::with_capacity(top.len());
    for (_, path_str) in top {
        let p = Path::new(&path_str);
        if let Ok(meta) = fs::symlink_metadata(p) {
            entries.push(build_file_entry(p, &meta, false));
        }
    }
    entries
}

fn parse_iso8601_approx_ms(s: &str) -> Option<i64> {
    // e.g. 2026-12-13T12:00:00Z
    let date_time: Vec<&str> = s.split('T').collect();
    if date_time.len() != 2 {
        return None;
    }
    let d: Vec<i64> = date_time[0].split('-').filter_map(|p| p.parse().ok()).collect();
    let t_str = date_time[1].trim_end_matches('Z').split(['.', '+', '-']).next()?;
    let t: Vec<i64> = t_str.split(':').filter_map(|p| p.parse().ok()).collect();
    if d.len() < 3 || t.len() < 3 {
        return None;
    }
    let days = (d[0] - 1970) * 365 + (d[0] - 1969) / 4 + (d[1] - 1) * 30 + (d[2] - 1);
    let secs = days * 86400 + t[0] * 3600 + t[1] * 60 + t[2];
    Some(secs * 1000)
}

fn application_dirs() -> Vec<PathBuf> {
    let mut dirs = vec![xdg_data_home().join("applications")];
    if let Ok(data_dirs) = env::var("XDG_DATA_DIRS") {
        for d in data_dirs.split(':').filter(|s| !s.is_empty()) {
            dirs.push(PathBuf::from(d).join("applications"));
        }
    } else {
        dirs.push(PathBuf::from("/usr/local/share/applications"));
        dirs.push(PathBuf::from("/usr/share/applications"));
    }
    dirs
}

struct DesktopEntry {
    id: String,
    name: String,
    comment: Option<String>,
    exec: String,
    mime_types: Vec<String>,
    no_display: bool,
}

fn parse_desktop_file(path: &Path, id: &str) -> Option<DesktopEntry> {
    let content = fs::read_to_string(path).ok()?;
    let mut in_desktop_entry = false;
    let mut name = None;
    let mut comment = None;
    let mut exec = None;
    let mut mime_types = Vec::new();
    let mut no_display = false;
    let mut entry_type = None;

    for line in content.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            in_desktop_entry = line == "[Desktop Entry]";
            continue;
        }
        if !in_desktop_entry {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            match k.trim() {
                "Type" => entry_type = Some(v.trim().to_string()),
                "Name" => name = Some(v.trim().to_string()),
                "Comment" => comment = Some(v.trim().to_string()),
                "Exec" => exec = Some(v.trim().to_string()),
                "NoDisplay" => no_display = v.trim().eq_ignore_ascii_case("true"),
                "Hidden" => {
                    if v.trim().eq_ignore_ascii_case("true") {
                        return None;
                    }
                }
                "MimeType" => {
                    mime_types = v
                        .split(';')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect();
                }
                _ => {}
            }
        }
    }

    if entry_type.as_deref() != Some("Application") {
        return None;
    }

    Some(DesktopEntry {
        id: id.to_string(),
        name: name?,
        comment,
        exec: exec?,
        mime_types,
        no_display,
    })
}

fn read_mimeapps_default(mime: &str) -> Option<String> {
    let candidates = [
        xdg_config_home().join("mimeapps.list"),
        xdg_data_home().join("applications/mimeapps.list"),
        PathBuf::from("/etc/xdg/mimeapps.list"),
        PathBuf::from("/usr/share/applications/mimeapps.list"),
    ];
    for file in candidates {
        let Ok(content) = fs::read_to_string(&file) else { continue };
        let mut in_default = false;
        for line in content.lines() {
            let line = line.trim();
            if line.starts_with('[') && line.ends_with(']') {
                in_default = line == "[Default Applications]";
                continue;
            }
            if in_default {
                if let Some((k, v)) = line.split_once('=') {
                    if k.trim() == mime {
                        if let Some(first) = v.split(';').find(|s| !s.trim().is_empty()) {
                            return Some(first.trim().to_string());
                        }
                    }
                }
            }
        }
    }
    None
}

pub fn list_apps_for_mime(mime: &str) -> Vec<AppAssociation> {
    let default_id = read_mimeapps_default(mime);
    let mut seen_ids = HashSet::new();
    let mut apps = Vec::new();

    for dir in application_dirs() {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("desktop") {
                continue;
            }
            let Some(id) = path.file_name().map(|n| n.to_string_lossy().into_owned()) else {
                continue;
            };
            if !seen_ids.insert(id.clone()) {
                continue;
            }
            let Some(parsed) = parse_desktop_file(&path, &id) else {
                continue;
            };
            if parsed.no_display {
                continue;
            }
            let is_default = default_id.as_deref() == Some(id.as_str());
            let matches_mime = parsed.mime_types.iter().any(|m| {
                m == mime
                    || (m.ends_with("/*")
                        && mime.starts_with(m.trim_end_matches('*')))
            });
            if matches_mime || is_default {
                apps.push(AppAssociation {
                    desktop_id: parsed.id,
                    name: parsed.name,
                    comment: parsed.comment,
                    exec: parsed.exec,
                    is_default,
                });
            }
        }
    }

    apps.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
    apps
}

pub fn open_with_default(path: &str) -> Result<(), String> {
    Command::new("xdg-open")
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to launch xdg-open: {e}"))?;
    Ok(())
}

pub fn open_with_desktop_id(path: &str, desktop_id: &str) -> Result<(), String> {
    // Use gio launch if available for proper desktop entry handling, fallback to Exec parsing
    if let Ok(mut child) = Command::new("gio")
        .args(["launch", &resolve_desktop_path(desktop_id).unwrap_or_else(|| desktop_id.to_string()), path])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        let _ = child.try_wait();
        return Ok(());
    }

    if let Some(desktop_path) = resolve_desktop_path(desktop_id) {
        if let Some(entry) = parse_desktop_file(Path::new(&desktop_path), desktop_id) {
            let mut parts: Vec<String> = entry
                .exec
                .split_whitespace()
                .filter(|p| !matches!(*p, "%f" | "%F" | "%u" | "%U" | "%i" | "%c" | "%k"))
                .map(|s| s.trim_matches('"').to_string())
                .collect();
            if !parts.is_empty() {
                let bin = parts.remove(0);
                parts.push(path.to_string());
                Command::new(bin)
                    .args(parts)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()
                    .map_err(|e| format!("Failed to launch {desktop_id}: {e}"))?;
                return Ok(());
            }
        }
    }

    open_with_default(path)
}

fn resolve_desktop_path(desktop_id: &str) -> Option<String> {
    for dir in application_dirs() {
        let candidate = dir.join(desktop_id);
        if candidate.exists() {
            return Some(candidate.to_string_lossy().into_owned());
        }
    }
    None
}

pub fn get_default_file_manager() -> Option<String> {
    read_mimeapps_default("inode/directory")
}

pub fn install_and_set_default_file_manager(set_default: bool) -> Result<String, String> {
    let apps_dir = xdg_data_home().join("applications");
    fs::create_dir_all(&apps_dir).map_err(|e| e.to_string())?;

    let exe_path = env::current_exe()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| "overfiles".to_string());

    let desktop_content = format!(
        "[Desktop Entry]\n\
         Version=1.0\n\
         Type=Application\n\
         Name=Overfiles\n\
         Comment=Modern Linux file manager built with Rust and Liquid Glass\n\
         Exec=\"{exe_path}\" %U\n\
         Icon=system-file-manager\n\
         Terminal=false\n\
         Categories=System;FileTools;FileManager;\n\
         MimeType=inode/directory;\n\
         StartupNotify=true\n\
         StartupWMClass=overfiles\n"
    );

    let desktop_file = apps_dir.join("overfiles.desktop");
    fs::write(&desktop_file, desktop_content).map_err(|e| e.to_string())?;

    if set_default {
        set_mimeapps_default("inode/directory", "overfiles.desktop")?;
    }

    Ok(desktop_file.to_string_lossy().into_owned())
}

/// Record `desktop_id` as the default handler for `mime` in the user's
/// `mimeapps.list`, replacing any existing entry for that MIME type.
pub fn set_mimeapps_default(mime: &str, desktop_id: &str) -> Result<(), String> {
    let mimeapps = xdg_config_home().join("mimeapps.list");
    if let Some(parent) = mimeapps.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let existing = fs::read_to_string(&mimeapps).unwrap_or_default();
    let mut lines: Vec<String> = existing.lines().map(|l| l.to_string()).collect();

    let mut section_idx = None;
    let mut key_idx = None;
    let key_prefix = format!("{mime}=");
    for (i, line) in lines.iter().enumerate() {
        let t = line.trim();
        if t.starts_with('[') && t.ends_with(']') {
            if t == "[Default Applications]" {
                section_idx = Some(i);
            } else if section_idx.is_some() {
                break;
            }
        } else if section_idx.is_some() && t.starts_with(&key_prefix) {
            key_idx = Some(i);
            break;
        }
    }

    let entry_line = format!("{mime}={desktop_id}");
    match (section_idx, key_idx) {
        (_, Some(k)) => lines[k] = entry_line,
        (Some(s), None) => lines.insert(s + 1, entry_line),
        (None, None) => {
            if !lines.is_empty() && !lines.last().unwrap().is_empty() {
                lines.push(String::new());
            }
            lines.push("[Default Applications]".to_string());
            lines.push(entry_line);
        }
    }

    let mut out = lines.join("\n");
    out.push('\n');
    fs::write(&mimeapps, out).map_err(|e| e.to_string())?;
    Ok(())
}

fn spawn_terminal_candidate(bin: &str, dir: &Path) -> bool {
    let mut cmd = Command::new(bin);
    cmd.current_dir(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    let name = Path::new(bin)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(bin);

    match name {
        "kitty" => {
            cmd.arg("--directory").arg(dir);
        }
        "alacritty" | "ghostty" | "gnome-terminal" | "xfce4-terminal" | "mate-terminal"
        | "terminator" => {
            cmd.arg("--working-directory").arg(dir);
        }
        "konsole" => {
            cmd.arg("--workdir").arg(dir);
        }
        "wezterm" => {
            cmd.arg("start").arg("--cwd").arg(dir);
        }
        "foot" => {
            cmd.arg("-D").arg(dir);
        }
        "tilix" => {
            cmd.arg("-w").arg(dir);
        }
        _ => {}
    }

    cmd.spawn().is_ok()
}

pub fn open_in_terminal(path: &str) -> Result<(), String> {
    let p = Path::new(path);
    let dir = if p.is_dir() {
        p.to_path_buf()
    } else if let Some(parent) = p.parent() {
        parent.to_path_buf()
    } else {
        home_dir()
    };

    if !dir.is_dir() {
        return Err(format!("Directory does not exist: {}", dir.display()));
    }

    if let Ok(term) = env::var("TERMINAL") {
        let t = term.trim();
        if !t.is_empty() && spawn_terminal_candidate(t, &dir) {
            return Ok(());
        }
    }

    const CANDIDATES: &[&str] = &[
        "xdg-terminal-exec",
        "kitty",
        "alacritty",
        "wezterm",
        "ghostty",
        "foot",
        "konsole",
        "gnome-terminal",
        "xfce4-terminal",
        "mate-terminal",
        "lxterminal",
        "tilix",
        "terminator",
        "urxvt",
        "xterm",
    ];

    for candidate in CANDIDATES {
        if spawn_terminal_candidate(candidate, &dir) {
            return Ok(());
        }
    }

    Err("No supported terminal emulator found (set $TERMINAL or install kitty/alacritty/gnome-terminal/konsole/xterm).".to_string())
}
