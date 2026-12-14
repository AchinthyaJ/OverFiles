# Overfiles performance

## Measuring launch on Linux

Build the desktop executable, then run the benchmarks from the project root in a graphical session.

```sh
pnpm build
cargo build --locked --manifest-path src-tauri/Cargo.toml --release --features tauri/custom-protocol --bin overfiles
python3 tests/benchmark-startup.py --verbose
python3 tests/browser-smoke.py --dist
```

The startup benchmark opens a fresh process three times for each case, alternating
between Home, a temporary folder with 100 files, and one with 10,000 files. It
uses a temporary settings directory, retains the desktop’s recent-file list and
mounts, and closes only the windows it launches. Use `--runs 5` for more samples.
The filesystem cache is left intact. Run the tests after compilation finishes.

**Wall time** begins just before launching the process. **Startup to Ready** in
the app begins at Rust initialization. Both finish when the initial listing or
Home data, shortcuts, mounts, clipboard, and undo requests have settled and React
has committed the interface with two animation frame callbacks. The timing
includes a paint opportunity. Thumbnail decoding can continue afterward.

## Local release results

These are median wall times for three launches per case on the same Linux
desktop, with the compiler idle. The one-second goal remains unmet.

| Initial location | Before | After | Reduction |
| --- | ---: | ---: | ---: |
| Home | 2,152 ms | 1,486 ms | 31% |
| 100 files | 2,249 ms | 1,734 ms | 23% |
| 10,000 files | 2,498 ms | 2,121 ms | 15% |

The WebKit smoke test rendered 27 rows for 10,000 files in both runs. One
selection through two animation frames took 99 ms before and 73 ms afterward.
This single interaction is a spot check and can vary with system load.

## What runs at startup

- The app requests preferences, the command-line path, shortcuts, mounts, undo
  history and clipboard data concurrently. It selects the initial path before
  requesting any listing. A command-line folder takes priority over preferences.
- The first listing and sidebar normally appear together. If either takes more
  than 120 ms after mounting, the shell can appear while data loads. The ready
  signal still waits for completion.
- Toolbar buttons use native elements with keyboard navigation. The menu code
  loads on interaction. Dialogs and viewers load when opened. The media server,
  PDF cache and filesystem watcher initialize on demand.
- The initial minified JavaScript dropped from 503,518 to 342,685 bytes.
  The SVG sprite can be regenerated with `pnpm icons:generate`.

## Browsing and search

- The active listing and directory cache share the completed entry array.
  The cache retains up to eight directories and 40,000 entries, with at most
  20,000 entries per directory. Revisits revalidate cached listings.
- Virtual rows, keyboard navigation and selection share one index by path.
  Image and video lists and filename collision sets are built when needed.
- Recursive search checks directory entry types first and reads metadata for
  matching names. Clearing or replacing a query cancels the old scan.

## Verification

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib -- --test-threads=1 --nocapture
```

The WebKit smoke test uses a mocked filesystem and the system WebKitWebDriver.
It checks startup preferences, a 10,000-file listing, virtualization, selection,
keyboard navigation, search, menus, the create dialog, and scrolling. It saves
a screenshot to `/tmp/overfiles-ui-smoke.png`. For a running development server,
omit `--dist`. Development timing includes Vite module loading and React's
development checks.

For packaged builds, `pnpm package:appimage` checks the 100,000,000-byte size
limit. Use `pnpm check:appimage-size path/to/app.AppImage` for an existing image.
