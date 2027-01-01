#!/usr/bin/env python3
"""Build the MyFKLab frontend bundle.

The page used to load 25 separate <script defer> files. Each one is a
round-trip, and the last script in source order did not start until the
previous 24 had been requested, so DOMContentLoaded waited on the whole
chain (~968ms measured). Concatenating them into one minified bundle turns
25 requests into 1 and lets the parser get on with rendering.

Run from the repo root:  python scripts/build_bundle.py
"""
import hashlib
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, "index.html")
OUT_DIR = os.path.join(ROOT, "frontend")
ESBUILD = os.environ.get(
    "ESBUILD_BIN",
    os.path.join(os.path.expanduser("~"), "node_modules", "@esbuild", "win32-x64", "esbuild.exe"),
)

# Source order matters: these files share globals (window.dv, window.ix, ...)
# and are written to be concatenated in exactly this order.
SCRIPT_TAG = re.compile(r'<script defer src="/frontend/bundle-[^"]*\.js"></script>')
BUNDLE_LINK = re.compile(r'<script defer src="/frontend/bundle-[^"]*\.js"></script>')


def main() -> int:
    html = open(INDEX, encoding="utf-8").read()

    manifest = os.path.join(OUT_DIR, "bundle-sources.json")
    if not os.path.isfile(manifest):
        print(f"missing manifest: {manifest}", file=sys.stderr)
        return 1
    srcs = json.load(open(manifest, encoding="utf-8"))["order"]

    parts = []
    for rel in srcs:
        path = os.path.join(ROOT, rel.lstrip("/"))
        if not os.path.isfile(path):
            print(f"missing source: {path}", file=sys.stderr)
            return 1
        body = open(path, encoding="utf-8").read()
        parts.append(f"\n/* ---- {os.path.basename(path)} ---- */\n{body}")
    raw = "".join(parts)

    tmp = os.path.join(OUT_DIR, "bundle.raw.js")
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(raw)

    if os.path.isfile(ESBUILD):
        out = os.path.join(OUT_DIR, "bundle.min.js")
        proc = subprocess.run(
            [ESBUILD, tmp, "--minify", "--target=es2018", f"--outfile={out}"],
            capture_output=True, text=True,
        )
        if proc.returncode != 0:
            print(proc.stderr[-600:], file=sys.stderr)
            return 1
    else:
        # no esbuild on this box: fall back to the unminified concat
        out = os.path.join(OUT_DIR, "bundle.min.js")
        os.replace(tmp, out)
        print("esbuild not found, using unminified bundle", file=sys.stderr)

    os.remove(tmp) if os.path.exists(tmp) else None

    digest = hashlib.md5(open(out, "rb").read()).hexdigest()[:8]
    versioned = os.path.join(OUT_DIR, f"bundle-{digest}.js")
    os.replace(out, versioned)

    # keep exactly one bundle file around
    for name in os.listdir(OUT_DIR):
        if name.startswith("bundle-") and name.endswith(".js") and os.path.join(OUT_DIR, name) != versioned:
            os.remove(os.path.join(OUT_DIR, name))

    tag = f'<script defer src="/frontend/bundle-{digest}.js"></script>'
    new_html = BUNDLE_LINK.sub("", html).replace("</body>", tag + "\n</body>")
    open(INDEX, "w", encoding="utf-8", newline="").write(new_html)

    print(f"bundle: frontend/bundle-{digest}.js  {os.path.getsize(versioned)/1024:.1f} KB "
          f"({len(srcs)} scripts -> 1)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
