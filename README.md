<p align="center">
  <img src="icon.png" alt="Overfiles" width="120" />
</p>

<h1 align="center">Overfiles</h1>

<p align="center">
  A modern, fast file manager for Linux, built with Rust, Tauri 2, and React.
</p>

## Features

- **Tabs & navigation** — multiple tabs, back/forward history, breadcrumb and
  address-bar navigation, Quick Access pins, mounted drives, and a Home/Recent/Trash
  virtual sidebar.
- **Grid, list, and details views** with sorting, virtualized scrolling for large
  directories, and live filesystem watching.
- **Built-in viewers** for images (with lightweight editing/annotation and save-back),
  video (subtitle tracks, transcoding fallback, frame snapshots), PDF (continuous
  scroll, zoom, text search, annotations, printing), text files (find/replace,
  save), and ZIP/archive contents (preview and extract).
- **File operations** — copy/cut/paste, drag and drop, rename, permissions editor,
  "Open With" app associations, trash with restore, and multi-step undo.
- **Properties dialog** with size calculation, ownership, POSIX permissions, and
  associated applications.
- **Light/dark/system theme**, with a custom "Liquid Glass" UI design system.

## Tech stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS
- **Backend:** Rust, [Tauri 2](https://tauri.app)

## System dependencies

Overfiles shells out to a few standard Linux command-line tools for previews and
conversions. Install these with your distro's package manager before running:

| Tool | Package (Debian/Ubuntu) | Used for |
| --- | --- | --- |
| `pdftoppm`, `pdfinfo`, `pdftotext` | `poppler-utils` | PDF rendering, metadata, and search |
| `ffmpeg`, `ffprobe` | `ffmpeg` | Video playback fallback, subtitles, thumbnails |
| `7z` | `p7zip-full` | Previewing/extracting non-ZIP archives |
| `xdg-open`, `gio` | `xdg-utils`, `glib2.0` (usually preinstalled) | Opening files with the system default app |

GTK 3 development headers are also required to build the Rust backend (e.g.
`libgtk-3-dev` on Debian/Ubuntu, `gtk3-devel` on Fedora).

## Development

Requires [Node.js](https://nodejs.org/) 18+, [pnpm](https://pnpm.io/), and a
[Rust toolchain](https://rustup.rs/).

```bash
pnpm install

# Run the app in development mode (hot-reloading frontend + native window)
pnpm tauri dev
```

Other useful scripts:

```bash
pnpm dev              # Frontend only, served by Vite
pnpm build             # Type-check and build the frontend
pnpm tauri build       # Build a release desktop bundle
pnpm icons:generate     # Regenerate the shared icon sprite
```

## License

Licensed under the [MIT License](LICENSE).
