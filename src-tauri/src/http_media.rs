use std::io::SeekFrom;
use std::path::Path;
use std::process::Stdio;
use std::time::{SystemTime, UNIX_EPOCH};

use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::process::Command;

use crate::models::MediaServerInfo;
use crate::util::{detect_mime, percent_decode};

fn generate_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let mut h = blake3::Hasher::new();
    h.update(&nanos.to_le_bytes());
    h.update(&pid.to_le_bytes());
    h.update(b"overfiles-local-media-server");
    h.finalize().to_hex()[..32].to_string()
}

pub fn start_media_server() -> Result<MediaServerInfo, String> {
    let std_listener = std::net::TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed binding local media server: {e}"))?;
    let port = std_listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .port();
    std_listener
        .set_nonblocking(true)
        .map_err(|e| e.to_string())?;

    let token = generate_token();
    let token_clone = token.clone();

    tauri::async_runtime::spawn(async move {
        let Ok(listener) = TcpListener::from_std(std_listener) else {
            return;
        };
        loop {
            let Ok((stream, _)) = listener.accept().await else {
                continue;
            };
            let tok = token_clone.clone();
            tauri::async_runtime::spawn(async move {
                let _ = handle_connection(stream, &tok).await;
            });
        }
    });

    Ok(MediaServerInfo { port, token })
}

fn parse_http_range(header: &str, total: u64) -> Option<(u64, u64)> {
    let spec = header.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_s, end_s) = first.split_once('-')?;
    if start_s.is_empty() {
        let suffix: u64 = end_s.parse().ok()?;
        if suffix == 0 || total == 0 {
            return None;
        }
        return Some((total.saturating_sub(suffix), total - 1));
    }
    let start: u64 = start_s.parse().ok()?;
    if start >= total {
        return None;
    }
    let end = if end_s.is_empty() {
        total - 1
    } else {
        let req_end: u64 = end_s.parse().ok()?;
        if req_end < start {
            return None;
        }
        req_end.min(total - 1)
    };
    Some((start, end))
}

async fn write_simple_response(
    stream: &mut TcpStream,
    status: &str,
    extra_headers: &str,
) -> std::io::Result<()> {
    let resp = format!(
        "HTTP/1.1 {status}\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n{extra_headers}\r\n"
    );
    stream.write_all(resp.as_bytes()).await
}

async fn handle_connection(mut stream: TcpStream, expected_token: &str) -> std::io::Result<()> {
    let _ = stream.set_nodelay(true);
    let mut req_buf = Vec::with_capacity(2048);
    let mut tmp = [0u8; 2048];
    loop {
        let n = stream.read(&mut tmp).await?;
        if n == 0 {
            return Ok(());
        }
        req_buf.extend_from_slice(&tmp[..n]);
        if req_buf.windows(4).any(|w| w == b"\r\n\r\n") || req_buf.len() >= 16_384 {
            break;
        }
    }

    let req_text = String::from_utf8_lossy(&req_buf);
    let mut lines = req_text.split("\r\n");
    let Some(request_line) = lines.next() else {
        return Ok(());
    };
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("/");

    if method == "OPTIONS" {
        return write_simple_response(
            &mut stream,
            "204 No Content",
            "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range\r\n",
        )
        .await;
    }

    if method != "GET" && method != "HEAD" {
        return write_simple_response(&mut stream, "405 Method Not Allowed", "").await;
    }

    let mut range_header: Option<String> = None;
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("range") {
                range_header = Some(v.trim().to_string());
            }
        }
    }

    let (route, query) = target.split_once('?').unwrap_or((target, ""));
    let mut token = None;
    let mut file_path = None;
    let mut start_sec: f64 = 0.0;

    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            match k {
                "token" => token = Some(percent_decode(v)),
                "path" => file_path = Some(percent_decode(v)),
                "start" => start_sec = v.parse().unwrap_or(0.0),
                _ => {}
            }
        }
    }

    if token.as_deref() != Some(expected_token) {
        return write_simple_response(&mut stream, "403 Forbidden", "").await;
    }

    let Some(path_str) = file_path else {
        return write_simple_response(&mut stream, "400 Bad Request", "").await;
    };

    if route == "/transcode" {
        return serve_transcoded(&mut stream, Path::new(&path_str), start_sec, method == "HEAD").await;
    }

    serve_file_range(
        &mut stream,
        Path::new(&path_str),
        range_header.as_deref(),
        method == "HEAD",
    )
    .await
}

async fn serve_file_range(
    stream: &mut TcpStream,
    path: &Path,
    range_header: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    let Ok(meta) = tokio::fs::metadata(path).await else {
        return write_simple_response(stream, "404 Not Found", "").await;
    };
    if !meta.is_file() {
        return write_simple_response(stream, "404 Not Found", "").await;
    }

    let total = meta.len();
    let mime = detect_mime(path, false, true);

    if total == 0 {
        let hdr = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: 0\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n"
        );
        return stream.write_all(hdr.as_bytes()).await;
    }

    let (status_line, start, end, content_range_hdr) = if let Some(rh) = range_header {
        let Some((s, e)) = parse_http_range(rh, total) else {
            return write_simple_response(
                stream,
                "416 Range Not Satisfiable",
                &format!("Content-Range: bytes */{total}\r\n"),
            )
            .await;
        };
        (
            "206 Partial Content",
            s,
            e,
            format!("Content-Range: bytes {s}-{e}/{total}\r\n"),
        )
    } else {
        ("200 OK", 0, total - 1, String::new())
    };

    let len = end - start + 1;
    let header = format!(
        "HTTP/1.1 {status_line}\r\nContent-Type: {mime}\r\nContent-Length: {len}\r\n{content_range_hdr}Accept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(header.as_bytes()).await?;

    if head_only {
        return Ok(());
    }

    let mut file = tokio::fs::File::open(path).await?;
    if start > 0 {
        file.seek(SeekFrom::Start(start)).await?;
    }

    let mut remaining = len;
    let mut buf = vec![0u8; 256 * 1024];
    while remaining > 0 {
        let to_read = (remaining as usize).min(buf.len());
        let n = file.read(&mut buf[..to_read]).await?;
        if n == 0 {
            break;
        }
        stream.write_all(&buf[..n]).await?;
        remaining -= n as u64;
    }
    Ok(())
}

async fn is_h264_video(path: &Path) -> bool {
    let Ok(out) = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_name",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
        ])
        .arg(path)
        .output()
        .await
    else {
        return false;
    };
    String::from_utf8_lossy(&out.stdout).trim() == "h264"
}

async fn serve_transcoded(
    stream: &mut TcpStream,
    path: &Path,
    start_sec: f64,
    head_only: bool,
) -> std::io::Result<()> {
    if !path.is_file() {
        return write_simple_response(stream, "404 Not Found", "").await;
    }

    let header = "HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
    stream.write_all(header.as_bytes()).await?;
    if head_only {
        return Ok(());
    }

    let copy_h264 = is_h264_video(path).await;
    let mut cmd = Command::new("ffmpeg");
    cmd.kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .args(["-v", "error"]);
    if start_sec > 0.1 {
        cmd.args(["-ss", &format!("{start_sec:.2}")]);
    }
    cmd.arg("-i").arg(path);
    if copy_h264 {
        cmd.args(["-c:v", "copy"]);
    } else {
        cmd.args(["-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-pix_fmt", "yuv420p"]);
    }
    cmd.args([
        "-c:a",
        "aac",
        "-ac",
        "2",
        "-f",
        "mp4",
        "-movflags",
        "frag_keyframe+empty_moov+default_base_moof",
        "pipe:1",
    ]);

    let Ok(mut child) = cmd.spawn() else {
        return Ok(());
    };
    let Some(mut stdout) = child.stdout.take() else {
        return Ok(());
    };

    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = stdout.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        if stream.write_all(&buf[..n]).await.is_err() {
            break;
        }
    }
    let _ = child.kill().await;
    Ok(())
}
