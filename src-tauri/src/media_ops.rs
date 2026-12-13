use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;

use crate::models::{FileEntry, SubtitleTrackInfo, TextFileContent};
use crate::util::build_file_entry;

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.len() % 4 != 0 {
        return Err("Invalid base64 length".to_string());
    }
    let val = |b: u8| -> Result<u8, String> {
        match b {
            b'A'..=b'Z' => Ok(b - b'A'),
            b'a'..=b'z' => Ok(b - b'a' + 26),
            b'0'..=b'9' => Ok(b - b'0' + 52),
            b'+' => Ok(62),
            b'/' => Ok(63),
            _ => Err("Invalid base64 character".to_string()),
        }
    };
    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    for chunk in clean.chunks_exact(4) {
        let a = val(chunk[0])?;
        let b = val(chunk[1])?;
        let c = if chunk[2] == b'=' { 0 } else { val(chunk[2])? };
        let d = if chunk[3] == b'=' { 0 } else { val(chunk[3])? };
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            out.push((b << 4) | (c >> 2));
        }
        if chunk[3] != b'=' {
            out.push((c << 6) | d);
        }
    }
    Ok(out)
}

pub async fn save_data_url_file(path: String, data_url: String) -> Result<FileEntry, String> {
    tokio::task::spawn_blocking(move || {
        let b64 = data_url
            .split_once(";base64,")
            .map(|(_, rest)| rest)
            .unwrap_or(&data_url);
        let bytes = decode_base64(b64)?;
        let target = PathBuf::from(&path);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let tmp = target.with_extension("rf_tmp_save");
        if fs::write(&tmp, &bytes).is_ok() {
            if fs::rename(&tmp, &target).is_err() {
                let _ = fs::remove_file(&tmp);
                fs::write(&target, &bytes).map_err(|e| format!("Failed saving file: {e}"))?;
            }
        } else {
            fs::write(&target, &bytes).map_err(|e| format!("Failed saving file: {e}"))?;
        }
        let meta = fs::symlink_metadata(&target).map_err(|e| e.to_string())?;
        Ok(build_file_entry(&target, &meta, true))
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn srt_to_vtt(srt: &str) -> String {
    let normalized = srt.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let mut out = String::with_capacity(normalized.len() + 16);
    out.push_str("WEBVTT\n\n");
    for block in normalized.split("\n\n") {
        let lines: Vec<&str> = block.lines().collect();
        if lines.is_empty() {
            continue;
        }
        let mut idx = 0usize;
        if lines[0].trim().chars().all(|c| c.is_ascii_digit()) && lines.len() > 1 {
            idx = 1;
        }
        for (i, line) in lines[idx..].iter().enumerate() {
            if i == 0 && line.contains("-->") {
                out.push_str(&line.replace(',', "."));
            } else {
                out.push_str(line);
            }
            out.push('\n');
        }
        out.push('\n');
    }
    out
}

pub async fn list_video_subtitles(video_path: String) -> Result<Vec<SubtitleTrackInfo>, String> {
    tokio::task::spawn_blocking(move || list_video_subtitles_blocking(Path::new(&video_path)))
        .await
        .map_err(|e| e.to_string())?
}

fn list_video_subtitles_blocking(video_path: &Path) -> Result<Vec<SubtitleTrackInfo>, String> {
    let mut tracks = Vec::new();
    let video_stem = video_path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    if let Some(parent) = video_path.parent() {
        if let Ok(rd) = fs::read_dir(parent) {
            let mut sidecars = Vec::new();
            for item in rd.flatten() {
                let p = item.path();
                if !p.is_file() {
                    continue;
                }
                let ext = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.to_ascii_lowercase())
                    .unwrap_or_default();
                if ext != "srt" && ext != "vtt" {
                    continue;
                }
                let name = p
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let stem = p
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .map(|s| s.to_ascii_lowercase())
                    .unwrap_or_default();
                let is_matching = !video_stem.is_empty()
                    && (stem == video_stem || stem.starts_with(&format!("{video_stem}.")));
                sidecars.push((is_matching, name, p));
            }
            sidecars.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
            for (is_matching, name, p) in sidecars {
                let p_str = p.to_string_lossy().into_owned();
                tracks.push(SubtitleTrackInfo {
                    id: format!("file:{p_str}"),
                    label: name,
                    language: None,
                    source_kind: "file".to_string(),
                    path: p_str,
                    stream_index: None,
                    is_matching,
                });
            }
        }
    }

    // Probe embedded subtitle streams with ffprobe if installed
    if let Ok(output) = Command::new("ffprobe")
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_streams",
            "-select_streams",
            "s",
        ])
        .arg(video_path)
        .output()
    {
        if output.status.success() {
            if let Ok(json) = serde_json::from_slice::<Value>(&output.stdout) {
                if let Some(streams) = json.get("streams").and_then(|s| s.as_array()) {
                    for (i, st) in streams.iter().enumerate() {
                        let stream_idx = st
                            .get("index")
                            .and_then(|v| v.as_u64())
                            .unwrap_or(i as u64) as u32;
                        let tags = st.get("tags");
                        let lang = tags
                            .and_then(|t| t.get("language"))
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        let title = tags
                            .and_then(|t| t.get("title"))
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        let label = match (title, lang.as_deref()) {
                            (Some(t), Some(l)) => format!("{t} ({l}) [Embedded]"),
                            (Some(t), None) => format!("{t} [Embedded]"),
                            (None, Some(l)) => format!("Track {} ({l}) [Embedded]", i + 1),
                            (None, None) => format!("Subtitle Track {} [Embedded]", i + 1),
                        };
                        let v_str = video_path.to_string_lossy().into_owned();
                        tracks.push(SubtitleTrackInfo {
                            id: format!("embedded:{stream_idx}"),
                            label,
                            language: lang,
                            source_kind: "embedded".to_string(),
                            path: v_str,
                            stream_index: Some(stream_idx),
                            is_matching: true,
                        });
                    }
                }
            }
        }
    }

    Ok(tracks)
}

pub async fn load_subtitle_vtt(
    source_kind: String,
    path: String,
    stream_index: Option<u32>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        if source_kind == "embedded" {
            let idx = stream_index.ok_or_else(|| "Missing stream index".to_string())?;
            let output = Command::new("ffmpeg")
                .args(["-v", "error", "-i"])
                .arg(&path)
                .args(["-map", &format!("0:{idx}"), "-f", "webvtt", "-"])
                .output()
                .map_err(|e| format!("Failed to extract embedded subtitle: {e}"))?;
            if !output.status.success() {
                let err = String::from_utf8_lossy(&output.stderr);
                return Err(format!("Cannot extract embedded subtitle: {err}"));
            }
            return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
        }

        let raw = fs::read_to_string(&path)
            .map_err(|e| format!("Cannot read subtitle file: {e}"))?;
        let ext = Path::new(&path)
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .unwrap_or_default();
        if ext == "vtt" || raw.trim_start().starts_with("WEBVTT") {
            Ok(raw)
        } else {
            Ok(srt_to_vtt(&raw))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

pub async fn read_text_file(path: String) -> Result<TextFileContent, String> {
    tokio::task::spawn_blocking(move || {
        let p = Path::new(&path);
        let meta = fs::metadata(p).map_err(|e| format!("Cannot open file: {e}"))?;
        if !meta.is_file() {
            return Err("Not a regular file".to_string());
        }
        let size = meta.len();
        const MAX_EDIT_SIZE: u64 = 8 * 1024 * 1024;
        if size > MAX_EDIT_SIZE {
            return Err(format!(
                "File is too large for the built-in text editor ({} MB > 8 MB limit).",
                size / (1024 * 1024)
            ));
        }
        let bytes = fs::read(p).map_err(|e| format!("Failed reading file: {e}"))?;
        if bytes.contains(&0) {
            return Err("Binary file cannot be opened in the text editor.".to_string());
        }
        let (content, lossy) = match String::from_utf8(bytes) {
            Ok(s) => (s, false),
            Err(e) => (String::from_utf8_lossy(e.as_bytes()).into_owned(), true),
        };
        let line_count = content.lines().count().max(1);
        let is_read_only = meta.permissions().readonly();
        Ok(TextFileContent {
            path,
            content,
            size,
            line_count,
            is_read_only,
            lossy,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

pub async fn save_text_file(path: String, content: String) -> Result<FileEntry, String> {
    tokio::task::spawn_blocking(move || {
        let target = PathBuf::from(&path);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let tmp = target.with_extension("rf_tmp_txt");
        if fs::write(&tmp, content.as_bytes()).is_ok() {
            if fs::rename(&tmp, &target).is_err() {
                let _ = fs::remove_file(&tmp);
                fs::write(&target, content.as_bytes())
                    .map_err(|e| format!("Failed saving file: {e}"))?;
            }
        } else {
            fs::write(&target, content.as_bytes())
                .map_err(|e| format!("Failed saving file: {e}"))?;
        }
        let meta = fs::symlink_metadata(&target).map_err(|e| e.to_string())?;
        Ok(build_file_entry(&target, &meta, true))
    })
    .await
    .map_err(|e| e.to_string())?
}
