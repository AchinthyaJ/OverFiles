use std::collections::HashSet;
use std::ffi::CString;
use std::fs;
use std::path::Path;

use crate::models::MountInfo;

const IGNORED_FS: &[&str] = &[
    "proc",
    "sysfs",
    "devtmpfs",
    "devpts",
    "tmpfs",
    "cgroup",
    "cgroup2",
    "pstore",
    "securityfs",
    "debugfs",
    "tracefs",
    "configfs",
    "fusectl",
    "hugetlbfs",
    "mqueue",
    "efivarfs",
    "bpf",
    "autofs",
    "binfmt_misc",
    "ramfs",
    "overlay",
    "squashfs",
    "nsfs",
    "rpc_pipefs",
];

const NETWORK_FS: &[&str] = &[
    "cifs",
    "smb3",
    "smbfs",
    "nfs",
    "nfs4",
    "sshfs",
    "fuse.sshfs",
    "fuse.rclone",
    "fuse.gvfsd-fuse",
    "9p",
    "davfs",
    "curlftpfs",
];

fn unescape_mount_field(s: &str) -> String {
    let mut out = Vec::with_capacity(s.len());
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\\' && i + 3 < bytes.len() {
            if let Ok(val) = u8::from_str_radix(&s[i + 1..i + 4], 8) {
                out.push(val);
                i += 4;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn statvfs_space(mount_point: &str) -> (u64, u64, u64) {
    let Ok(cpath) = CString::new(mount_point) else {
        return (0, 0, 0);
    };
    unsafe {
        let mut st: libc::statvfs = std::mem::zeroed();
        if libc::statvfs(cpath.as_ptr(), &mut st) == 0 {
            let frsize = if st.f_frsize > 0 { st.f_frsize } else { st.f_bsize };
            let total = (st.f_blocks as u64).saturating_mul(frsize as u64);
            let avail = (st.f_bavail as u64).saturating_mul(frsize as u64);
            let free = (st.f_bfree as u64).saturating_mul(frsize as u64);
            let used = total.saturating_sub(free);
            (total, avail, used)
        } else {
            (0, 0, 0)
        }
    }
}

pub fn list_mounts() -> Vec<MountInfo> {
    let Ok(content) = fs::read_to_string("/proc/self/mounts") else {
        return Vec::new();
    };

    let mut seen_points = HashSet::new();
    let mut mounts = Vec::new();

    for line in content.lines() {
        let mut parts = line.split(' ');
        let Some(device_raw) = parts.next() else { continue };
        let Some(mp_raw) = parts.next() else { continue };
        let Some(fs_type) = parts.next() else { continue };
        let Some(options) = parts.next() else { continue };

        let mount_point = unescape_mount_field(mp_raw);
        let device = unescape_mount_field(device_raw);

        if mount_point != "/" && IGNORED_FS.contains(&fs_type) {
            continue;
        }

        if mount_point.starts_with("/snap/")
            || mount_point.starts_with("/sys")
            || mount_point.starts_with("/proc")
            || mount_point.starts_with("/dev")
            || mount_point.starts_with("/boot")
        {
            continue;
        }

        if fs_type == "fuse.portal" || fs_type == "fuse.xdg-document-portal" {
            continue;
        }

        if !seen_points.insert(mount_point.clone()) {
            continue;
        }

        // Expand gvfs mounts into individual network entries if present
        if fs_type == "fuse.gvfsd-fuse" {
            if let Ok(entries) = fs::read_dir(&mount_point) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_dir() {
                        let mp = p.to_string_lossy().into_owned();
                        let name = p
                            .file_name()
                            .map(|n| n.to_string_lossy().into_owned())
                            .unwrap_or_else(|| mp.clone());
                        let (total_bytes, available_bytes, used_bytes) = statvfs_space(&mp);
                        mounts.push(MountInfo {
                            id: format!("gvfs:{mp}"),
                            name,
                            mount_point: mp,
                            device: "gvfs".to_string(),
                            fs_type: "gvfs".to_string(),
                            total_bytes,
                            available_bytes,
                            used_bytes,
                            is_removable: false,
                            is_network: true,
                            is_read_only: false,
                        });
                    }
                }
            }
            continue;
        }

        let is_network = NETWORK_FS.contains(&fs_type)
            || device.starts_with("//")
            || (device.contains(':') && !device.starts_with('/'));

        let is_removable = mount_point.starts_with("/run/media/")
            || mount_point.starts_with("/media/")
            || mount_point.starts_with("/mnt/")
            || fs_type == "vfat"
            || fs_type == "exfat"
            || fs_type == "ntfs"
            || fs_type == "ntfs3";

        let is_read_only = options.split(',').any(|o| o == "ro");
        let (total_bytes, available_bytes, used_bytes) = statvfs_space(&mount_point);

        if mount_point != "/" && total_bytes == 0 && !is_network {
            continue;
        }

        let name = if mount_point == "/" {
            "Root (/)".to_string()
        } else {
            Path::new(&mount_point)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| mount_point.clone())
        };

        mounts.push(MountInfo {
            id: mount_point.clone(),
            name,
            mount_point,
            device,
            fs_type: fs_type.to_string(),
            total_bytes,
            available_bytes,
            used_bytes,
            is_removable,
            is_network,
            is_read_only,
        });
    }

    // Sort: Root first, then local partitions, then removable, then network
    mounts.sort_by(|a, b| {
        (a.is_network, a.is_removable, a.mount_point != "/", &a.name).cmp(&(
            b.is_network,
            b.is_removable,
            b.mount_point != "/",
            &b.name,
        ))
    });

    mounts
}
