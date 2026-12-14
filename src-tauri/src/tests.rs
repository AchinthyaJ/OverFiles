use std::fs;
use std::time::Instant;

use crate::models::EntryKind;
use crate::mounts::list_mounts;
use crate::thumbnails::ThumbnailService;
use crate::trash::{delete_trash_item, list_trash_entries, move_to_trash, restore_from_trash};
use crate::util::{build_file_entry, detect_mime, percent_decode, percent_encode_path};
use crate::xdg::detect_xdg_dirs;

#[test]
fn test_percent_roundtrip() {
    let sample = "/home/user/My Documents/100% cool [file] #1.txt";
    let encoded = percent_encode_path(sample);
    assert_eq!(percent_decode(&encoded), sample);
}

#[test]
fn test_xdg_and_mounts_detection() {
    let xdg = detect_xdg_dirs();
    assert!(!xdg.home.is_empty());
    assert!(xdg.trash.ends_with("/Trash"));
    let mounts = list_mounts();
    assert!(mounts.iter().any(|m| m.mount_point == "/"));
}

#[test]
fn test_mime_extension_and_magic_sniffing() {
    let dir = std::env::temp_dir().join(format!("rf-mime-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();

    // PNG without extension -> magic byte sniffing detects image/png
    let png_no_ext = dir.join("mystery_image");
    let png_bytes: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48,
        0x44, 0x52,
    ];
    fs::write(&png_no_ext, png_bytes).unwrap();
    assert_eq!(detect_mime(&png_no_ext, false, true), "image/png");

    let rs_file = dir.join("main.rs");
    fs::write(&rs_file, "fn main() {}").unwrap();
    assert_eq!(detect_mime(&rs_file, false, false), "text/x-rust");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_trash_and_restore_roundtrip() {
    let base = std::env::temp_dir().join(format!("rf-trash-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&base);
    let data_home = base.join("xdg_data");
    let work_dir = base.join("work");
    fs::create_dir_all(&data_home).unwrap();
    fs::create_dir_all(&work_dir).unwrap();
    unsafe {
        std::env::set_var("XDG_DATA_HOME", &data_home);
    }

    let file = work_dir.join("important_note.txt");
    fs::write(&file, b"hello overfiles").unwrap();

    let (trashed_file, info_file) = move_to_trash(&file).unwrap();
    assert!(!file.exists());
    assert!(trashed_file.exists());
    assert!(info_file.exists());

    let listed = list_trash_entries().unwrap();
    assert!(listed.iter().any(|e| {
        e.path == trashed_file.to_string_lossy()
            && e.trash_original_path.as_deref() == Some(&file.to_string_lossy())
    }));

    let restored = restore_from_trash(&trashed_file).unwrap();
    assert_eq!(restored, file);
    assert_eq!(fs::read(&file).unwrap(), b"hello overfiles");
    assert!(!info_file.exists());

    // Cleanup via delete_trash_item test
    let (trashed_2, info_2) = move_to_trash(&file).unwrap();
    delete_trash_item(&trashed_2).unwrap();
    assert!(!trashed_2.exists());
    assert!(!info_2.exists());

    let _ = fs::remove_dir_all(&base);
}

#[test]
fn test_thumbnail_generation_and_cache() {
    let dir = std::env::temp_dir().join(format!("rf-thumb-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();

    let img_path = dir.join("sample.png");
    let img = image::RgbaImage::from_fn(256, 256, |x, y| {
        image::Rgba([(x % 256) as u8, (y % 256) as u8, 200, 255])
    });
    img.save(&img_path).unwrap();

    let rt = tokio::runtime::Runtime::new().unwrap();
    let svc = ThumbnailService::new_in(dir.join("cache"));
    let (bytes1, mime1) = rt.block_on(svc.get_or_generate(&img_path, 128)).unwrap();
    assert_eq!(mime1, "image/webp");
    assert!(!bytes1.is_empty());

    let t0 = Instant::now();
    let (bytes2, _) = rt.block_on(svc.get_or_generate(&img_path, 128)).unwrap();
    let cache_hit_ms = t0.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(bytes1, bytes2);
    println!("Thumbnail cache hit elapsed: {cache_hit_ms:.3} ms");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn bench_enumerate_10000_files() {
    let dir = std::env::temp_dir().join(format!("rf-bench-10k-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();

    for i in 0..10_000 {
        let p = dir.join(format!("file_{i:05}.txt"));
        fs::OpenOptions::new()
            .create(true)
            .write(true)
            .open(p)
            .unwrap();
    }

    let t0 = Instant::now();
    let mut entries = Vec::with_capacity(10_000);
    for item in fs::read_dir(&dir).unwrap().flatten() {
        let p = item.path();
        if let Ok(meta) = fs::symlink_metadata(&p) {
            entries.push(build_file_entry(&p, &meta, false));
        }
    }
    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(entries.len(), 10_000);
    assert!(entries.iter().all(|e| e.kind == EntryKind::File));
    println!("BENCHMARK 10,000 files enumerated + metadata built in: {elapsed_ms:.2} ms");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_thumbnail_guessed_format_on_extension_mismatch() {
    let dir = std::env::temp_dir().join(format!("rf-thumb-mismatch-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();

    // Write PNG bytes into a file with .jpg extension
    let wrong_ext = dir.join("actually_png.jpg");
    let img = image::RgbaImage::from_fn(64, 64, |x, y| {
        image::Rgba([(x * 4) as u8, (y * 4) as u8, 128, 255])
    });
    let mut png_buf = std::io::Cursor::new(Vec::new());
    img.write_to(&mut png_buf, image::ImageFormat::Png).unwrap();
    fs::write(&wrong_ext, png_buf.into_inner()).unwrap();

    let rt = tokio::runtime::Runtime::new().unwrap();
    let svc = ThumbnailService::new_in(dir.join("cache"));
    let (bytes, mime) = rt.block_on(svc.get_or_generate(&wrong_ext, 128)).unwrap();
    assert_eq!(mime, "image/webp");
    assert!(!bytes.is_empty());

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_zip_list_preview_and_extract() {
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    let dir = std::env::temp_dir().join(format!("rf-zip-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();

    let zip_path = dir.join("sample.zip");
    {
        let file = fs::File::create(&zip_path).unwrap();
        let mut writer = zip::ZipWriter::new(file);
        let opts = SimpleFileOptions::default();
        // Deliberately write nested file without explicit parent directory entries
        writer.start_file("docs/nested/readme.txt", opts).unwrap();
        writer.write_all(b"Hello from zip archive!").unwrap();
        writer.start_file("root.json", opts).unwrap();
        writer.write_all(b"{\"ok\":true}").unwrap();
        writer.finish().unwrap();
    }

    let listing = crate::zip_ops::list_zip_contents_blocking(&zip_path).unwrap();
    assert_eq!(listing.total_files, 2);
    assert_eq!(listing.total_dirs, 2); // synthesized "docs" and "docs/nested"
    assert!(listing.entries.iter().any(|e| e.is_dir && e.path == "docs"));
    assert!(listing.entries.iter().any(|e| e.is_dir && e.path == "docs/nested"));
    assert!(listing.entries.iter().any(|e| !e.is_dir && e.path == "docs/nested/readme.txt"));

    let rt = tokio::runtime::Runtime::new().unwrap();
    let preview = rt
        .block_on(crate::zip_ops::preview_zip_entry(
            zip_path.to_string_lossy().into_owned(),
            "docs/nested/readme.txt".to_string(),
        ))
        .unwrap();
    assert_eq!(preview.text.as_deref(), Some("Hello from zip archive!"));

    let out_dir = dir.join("extracted");
    let extracted = crate::zip_ops::extract_zip_blocking(&zip_path, &out_dir, None).unwrap();
    assert_eq!(extracted.len(), 2);
    assert_eq!(
        fs::read_to_string(out_dir.join("docs/nested/readme.txt")).unwrap(),
        "Hello from zip archive!"
    );

    let single_out = dir.join("single_extracted");
    crate::zip_ops::extract_zip_blocking(
        &zip_path,
        &single_out,
        Some(vec!["docs/nested/readme.txt".to_string()]),
    )
    .unwrap();
    assert_eq!(
        fs::read_to_string(single_out.join("readme.txt")).unwrap(),
        "Hello from zip archive!"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_parse_byte_range() {
    assert_eq!(crate::parse_byte_range("bytes=0-99", 1000), Some((0, 99)));
    assert_eq!(crate::parse_byte_range("bytes=900-", 1000), Some((900, 999)));
    assert_eq!(crate::parse_byte_range("bytes=-100", 1000), Some((900, 999)));
    assert_eq!(crate::parse_byte_range("bytes=1000-", 1000), None);
    assert_eq!(crate::parse_byte_range("bytes=50-10", 1000), None);
}

#[test]
fn test_srt_to_vtt_and_save_image_data() {
    let srt = "1\r\n00:00:01,500 --> 00:00:04,250\r\nHello world!\r\n\r\n2\r\n00:00:05,000 --> 00:00:07,000\r\nSecond line\r\n";
    let vtt = crate::media_ops::srt_to_vtt(srt);
    assert!(vtt.starts_with("WEBVTT\n\n"));
    assert!(vtt.contains("00:00:01.500 --> 00:00:04.250"));
    assert!(vtt.contains("Hello world!"));
    assert!(!vtt.contains("\r\n"));

    let dir = std::env::temp_dir().join(format!("rf-save-img-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let out_path = dir.join("saved.png");
    let data_url = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    let rt = tokio::runtime::Runtime::new().unwrap();
    let entry = rt
        .block_on(crate::media_ops::save_data_url_file(
            out_path.to_string_lossy().into_owned(),
            data_url.to_string(),
        ))
        .unwrap();
    assert_eq!(entry.name, "saved.png");
    assert!(entry.size > 0);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn test_read_and_save_text_file() {
    let dir = std::env::temp_dir().join(format!("rf-txt-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let txt_path = dir.join("notes.md");
    fs::write(&txt_path, "Line 1\nLine 2\n").unwrap();

    let rt = tokio::runtime::Runtime::new().unwrap();
    let read = rt
        .block_on(crate::media_ops::read_text_file(
            txt_path.to_string_lossy().into_owned(),
        ))
        .unwrap();
    assert_eq!(read.content, "Line 1\nLine 2\n");
    assert_eq!(read.line_count, 2);
    assert!(!read.lossy);

    let updated = rt
        .block_on(crate::media_ops::save_text_file(
            txt_path.to_string_lossy().into_owned(),
            "Updated\n".to_string(),
        ))
        .unwrap();
    assert_eq!(updated.size, 8);
    assert_eq!(fs::read_to_string(&txt_path).unwrap(), "Updated\n");

    let _ = fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn directory_stream_preserves_links_and_cleans_up_requests() {
    use crate::fs_ops::{list_directory_stream, search_directory_stream, OperationState};
    use std::sync::Arc;
    use tauri::ipc::{Channel, InvokeResponseBody};

    let root = std::env::temp_dir().join(format!("overfiles-list-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    fs::create_dir(root.join("folder")).unwrap();
    fs::write(root.join("folder/report.txt"), b"contents").unwrap();
    fs::write(root.join(".report-hidden"), b"hidden").unwrap();
    std::os::unix::fs::symlink("folder", root.join("alias")).unwrap();

    let state = Arc::new(OperationState::new());
    let path = root.to_string_lossy().into_owned();
    fn capture<T>() -> (Channel<T>, std::sync::mpsc::Receiver<serde_json::Value>) {
        let (tx, rx) = std::sync::mpsc::channel();
        let channel = Channel::new(move |body| {
            if let InvokeResponseBody::Json(data) = body {
                tx.send(serde_json::from_str(&data).unwrap()).unwrap();
            }
            Ok(())
        });
        (channel, rx)
    }

    let (channel, rx) = capture();
    list_directory_stream(state.clone(), "test-tab".into(), path.clone(), 1, false, channel)
        .await
        .unwrap();
    let batch = rx.try_recv().unwrap();
    assert_eq!(batch["done"], true);
    let entries = batch["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 2);
    let link = entries.iter().find(|e| e["name"] == "alias").unwrap();
    assert_eq!(link["kind"], "directory");
    assert_eq!(link["isSymlink"], true);
    assert!(state.dir_cancels.lock().unwrap().is_empty());

    let (results, rx) = capture();
    search_directory_stream(state, path, "REPORT".into(), 2, false, results)
        .await
        .unwrap();
    let batch = rx.try_recv().unwrap();
    assert_eq!(batch["done"], true);
    let hits = batch["entries"].as_array().unwrap();
    assert_eq!(hits.len(), 1, "skip hidden files and never recurse into symlinks");
    assert_eq!(hits[0]["name"], "report.txt");
    fs::remove_dir_all(root).unwrap();
}
