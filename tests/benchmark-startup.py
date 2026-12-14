"""Benchmark real Overfiles windows on a Linux desktop using temporary preferences."""
import argparse
import os
from pathlib import Path
import re
import selectors
import statistics
import subprocess
import tempfile
import time


def measure(command, env, verbose):
    start = time.monotonic()
    with subprocess.Popen(command, env=env, stderr=subprocess.PIPE) as app, selectors.DefaultSelector() as selector:
        try:
            selector.register(app.stderr, selectors.EVENT_READ)
            output = b''
            while time.monotonic() - start < 20:
                if not selector.select(max(0, 20 - (time.monotonic() - start))):
                    break
                data = os.read(app.stderr.fileno(), 4096)
                if not data:
                    break
                output += data
                match = re.search(rb'Startup to ready: (\d+) ms', output)
                if match:
                    elapsed = round((time.monotonic() - start) * 1000)
                    if verbose:
                        print(output.decode(errors='replace'))
                    return elapsed, int(match[1])
            raise RuntimeError('No ready signal within 20s. ' + output.decode(errors='replace'))
        finally:
            app.terminate()
            try:
                app.wait(timeout=3)
            except subprocess.TimeoutExpired:
                app.kill()


def benchmark(args, root):
    cases = {'Home': []}
    for size in [100, 10_000]:
        folder = root / str(size)
        folder.mkdir()
        for i in range(size):
            (folder / f'file_{i:05}.txt').touch()
        cases[f'{size} files'] = [str(folder)]

    samples = {label: [] for label in cases}
    for i in range(args.runs):
        for label, paths in cases.items():
            # Keep preferences and last-visited writes out of the user's config.
            env = dict(os.environ, XDG_CONFIG_HOME=str(root / 'config' / label))
            wall, native = measure([args.binary, *paths], env, args.verbose)
            print(f'{label} run {i + 1}: {wall} ms wall, {native} ms in app', flush=True)
            samples[label].append(wall)
            time.sleep(0.3)
    for label, times in samples.items():
        print(f'{label}: wall median {statistics.median(times)} ms, range {min(times)}–{max(times)} ms')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--binary', default='src-tauri/target/release/overfiles')
    parser.add_argument('--runs', type=int, default=3)
    parser.add_argument('--verbose', action='store_true')
    args = parser.parse_args()
    if args.runs < 1:
        parser.error('Expected a positive run count')
    with tempfile.TemporaryDirectory(prefix='overfiles-bench-') as tmp:
        benchmark(args, Path(tmp))
