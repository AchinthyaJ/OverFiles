import { stat } from 'node:fs/promises';
const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: node scripts/check-appimage-size.mjs path/to/Overfiles.AppImage');
  process.exit(2);
}
for (const file of files) {
  const {size} = await stat(file);
  const ok = size < 100_000_000;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${file}: ${(size / 1_000_000).toFixed(2)} MB (must be below 100 MB)`);
  if (!ok) process.exitCode = 1;
}
