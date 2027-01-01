#!/usr/bin/env python3
"""Build the MyFKLab stylesheet bundle.

The page linked 10 stylesheets from <head>. Each is a render-blocking request
in its own right, and the browser cannot paint until all of them arrive, so
the critical path was a 10-deep CSS waterfall (~390ms of pure waiting in a
cold run). Concatenating them in the exact source order keeps the cascade
identical and turns 10 requests into 1.

Run from the repo root:  python scripts/build_css.py
"""
import hashlib
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, "index.html")
OUT = os.path.join(ROOT, "frontend")
ESBUILD = os.environ.get(
    "ESBUILD_BIN",
    os.path.join(os.path.expanduser("~"), "node_modules", "@esbuild", "win32-x64", "esbuild.exe"),
)

LINK = re.compile(r'<link rel="stylesheet" href="(/[^"?]+\.css)(?:\?v=[^"]*)?">')


def main() -> int:
    html = open(INDEX, encoding="utf-8").read()
    manifest = os.path.join(OUT, "bundle-css-sources.json")
    if not os.path.isfile(manifest):
        print(f"missing css manifest: {manifest}", file=sys.stderr)
        return 1
    paths = json.load(open(manifest, encoding="utf-8"))["order"]

    parts = []
    for rel in paths:
        f = os.path.join(ROOT, rel.lstrip("/"))
        if not os.path.isfile(f):
            print(f"missing stylesheet: {f}", file=sys.stderr)
            return 1
        parts.append(f"\n/* ==== {rel} ==== */\n" + open(f, encoding="utf-8").read())
    css = "".join(parts)

    tmp = os.path.join(OUT, "bundle.raw.css")
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(css)

    out = os.path.join(OUT, "bundle.min.css")
    if os.path.isfile(ESBUILD):
        proc = subprocess.run(
            [ESBUILD, tmp, "--minify", "--loader:.css=css", "--target=chrome90", f"--outfile={out}"],
            capture_output=True, text=True,
        )
        if proc.returncode != 0:
            print(proc.stderr[-500:], file=sys.stderr)
            return 1
    else:
        os.replace(tmp, out)
    if os.path.exists(tmp):
        os.remove(tmp)

    digest = hashlib.md5(open(out, "rb").read()).hexdigest()[:8]
    versioned = os.path.join(OUT, f"bundle-{digest}.css")
    os.replace(out, versioned)
    for name in os.listdir(OUT):
        if name.startswith("bundle-") and name.endswith(".css") and os.path.join(OUT, name) != versioned:
            os.remove(os.path.join(OUT, name))

    tag = f'<link rel="stylesheet" href="/frontend/bundle-{digest}.css">'

    # Where the bundle goes matters. <head> has 10 stylesheet links followed by
    # ~15 inline <style> overrides (the auth layout fixes, the landing overrides,
    # etc). The inline blocks come LAST in the original cascade, so they win.
    # Dropping the bundle right before </head> put all 10 files AFTER those
    # inline blocks and inverted the cascade: .login-box:before{display:none}
    # (inline) lost to .login-box:before{display:flex} (bundle), the pseudo
    # element became a grid item, column 1 ballooned to 733px and the login
    # form column collapsed to 124px on desktop / 0px on a phone.
    # The bundle must therefore replace the FIRST stylesheet link in place.
    new_html = re.sub(LINK, "", html)
    new_html = re.sub(r'<link rel="stylesheet" href="/frontend/bundle-[^"]*\.css">\n?', "", new_html)

    anchor = new_html.find("<style")
    head_end = new_html.find("</head>")
    if anchor != -1 and (head_end == -1 or anchor < head_end):
        new_html = new_html[:anchor] + tag + "\n" + new_html[anchor:]
    else:
        print("no inline <style> in <head>; appending bundle before </head>", file=sys.stderr)
        new_html = new_html.replace("</head>", tag + "\n</head>", 1)
    open(INDEX, "w", encoding="utf-8", newline="").write(new_html)

    print(f"css bundle: frontend/bundle-{digest}.css  {os.path.getsize(versioned)/1024:.1f} KB "
          f"({len(paths)} files -> 1)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
