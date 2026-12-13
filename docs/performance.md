# Development performance

Run `pnpm tauri dev`. No release package was built for this optimization.

## Measuring startup

The terminal and Linux Integration & Telemetry dialog report **Startup to Ready**:
native process initialization through the initial directory/Home data, shortcuts,
mounts, and clipboard request settling, followed by a React paint opportunity.
This fixed measurement excludes compilation, Vite server startup, and independently
loaded thumbnails. Slow or disconnected filesystems can still affect it.

During this work, the animated version measured 17,278 ms. Static controls measured
4,026 ms on their first dependency rebuild and 2,991 ms on a repeat launch. After
switching to static SVG icons, a launch with rebuilt dependencies measured 3,657 ms.
After removing hidden-dialog mounts and stabilizing toolbar actions, the final
repeat development launch measured 2,589 ms. These are observations on this
machine, not a guarantee for every filesystem or
hardware configuration.

## Runtime changes

- CSS surfaces replace WebGL glass, canvas drawing, springs, and decorative motion.
  Menus and dialogs retain UI SDK keyboard/focus behavior.
- Compact top controls use 9–12 px corners, 18 px icons, and 13–14 px text. Navigation
  groups measure 38 px high, including padding and borders.
- Fifty icons share one 39,016-byte SVG sprite. `StaticIcon` and file icons are
  memoized; there is no icon JavaScript package in the runtime import graph.
  Regenerate the sprite with `pnpm icons:generate` after editing `scripts/icons.json`.
- Vite preoptimizes known dependencies and warms the source graph. Tailwind scans
  only active app/UI sources, excluding the old animation library and build output.
- Independent startup requests and asynchronous GTK clipboard callbacks avoid
  holding up the native event loop while waiting on external work.
- Directory metadata is cached for immediate revisits and always revalidated.
  Retention is bounded to eight directories and 40,000 entries. Background refresh
  preserves selection; stale responses and watcher timers are invalidated.
- Selection uses a path index. Virtualized scrolling and marquee updates are
  coalesced to frames. File selection has no color transition.
- Toolbar actions have stable identities; hidden dialogs are unmounted. Selecting
  another file does not rebuild unchanged toolbars and sidebar contents.

## Verification

```
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.node.json
cargo test --manifest-path src-tauri/Cargo.toml --lib -- --test-threads=1 --nocapture
```

All six Rust tests passed. Metadata enumeration of 10,000 files took 77.48 ms;
a thumbnail cache hit took 0.118 ms. These are backend timings.

With a development server running, `python3 tests/browser-smoke.py` uses the
system WebKitWebDriver and an isolated mock filesystem. It checks a 10,000-file
listing, virtualization, selection, search, menus, create-dialog opening/closing,
scrolling, compact control geometry, and the absence of canvas rendering. The
fixture performs no real native file operations. The test also reports selection
through two animation frames; this is not zero latency or a hardware-independent
benchmark. Its screenshot is saved to `/tmp/overfiles-ui-smoke.png`.

## Future AppImage size limit

No AppImage was built, so final bundle size remains unverified. The release profile
uses thin LTO, one codegen unit, and stripped debug symbols while retaining speed
optimization. When packaging is explicitly wanted, `pnpm package:appimage` builds
only the AppImage and then fails if any resulting image is 100,000,000 bytes or
larger. `pnpm check:appimage-size path/to/app.AppImage` checks an existing artifact.
The gate was checked at both sides of the exact limit. Dependency libraries in the
AppImage must be measured at packaging time; frontend asset size alone is not the
AppImage size.
