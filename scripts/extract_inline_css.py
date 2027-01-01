"""Extract the inline <style> blocks from index.html into one external,
cacheable stylesheet.

Why: index.html is served with `Cache-Control: no-cache, must-revalidate`, so
27.5 KB of inline CSS was re-downloaded on every single visit. The inline blocks
come AFTER the main stylesheet <link> and therefore act as overrides, so the new
file must be linked at exactly the same position in the document (a separate
file linked after the bundle keeps that cascade order intact).

Usage:  python scripts/extract_inline_css.py [--check]
        --check only reports, does not write.
"""
import glob
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, 'index.html')
FRONTEND = os.path.join(ROOT, 'frontend')
PREFIX = 'inline-overrides-'
MANIFEST = os.path.join(FRONTEND, 'inline-overrides.manifest.json')

LINK_RE = re.compile(
    r'<link rel="stylesheet" href="/frontend/inline-overrides-[0-9a-f]+\.css">\n?')
STYLE_RE = re.compile(r'<style(?![^>]*\bsrc=)[^>]*>(.*?)</style>', re.S)


def main():
    check = '--check' in sys.argv
    html = open(INDEX, encoding='utf-8').read()

    # Idempotency: if it was already extracted, re-extract from the external at
    # the linked position instead of failing with "no blocks".
    existing = LINK_RE.search(html)
    if existing and not STYLE_RE.search(html):
        src_name = existing.group(0).split('"')[3].rsplit('/', 1)[-1]
        src = os.path.join(FRONTEND, src_name)
        if not os.path.exists(src):
            raise SystemExit(f'already extracted but {src} is missing')
        css = open(src, encoding='utf-8').read()
        blocks = 0
        insert_at = existing.start()
        new_html = LINK_RE.sub('', html)
    else:
        blocks = STYLE_RE.findall(html)
        if not blocks:
            print('no inline <style> blocks found — nothing to do')
            return
        chunks = [f'/* ---- extracted inline block {i} ---- */\n{b.strip()}'
                  for i, b in enumerate(blocks) if b.strip()]
        css = '\n\n'.join(chunks) + '\n'
        m = STYLE_RE.search(html)
        if m is None:
            raise SystemExit('could not locate the first inline block position')
        insert_at = m.start()
        new_html = STYLE_RE.sub('', html)

    size = len(css.encode('utf-8'))
    digest = hashlib.sha256(css.encode()).hexdigest()[:12]
    name = f'{PREFIX}{digest}.css'
    out = os.path.join(FRONTEND, name)

    if check:
        print(f'{blocks or "(already extracted)"} blocks, {size/1024:.1f} KB -> {name}')
        return

    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write(css)

    link = f'<link rel="stylesheet" href="/frontend/{name}">\n'
    new_html = new_html[:insert_at] + link + new_html[insert_at:]
    with open(INDEX, 'w', encoding='utf-8', newline='\n') as f:
        f.write(new_html)

    # drop older hashed copies so the deploy never carries orphans
    for old in glob.glob(os.path.join(FRONTEND, PREFIX + '*.css')):
        if os.path.basename(old) != name:
            os.remove(old)
            print('removed stale', os.path.basename(old))

    with open(MANIFEST, 'w', encoding='utf-8') as f:
        json.dump({'file': f'frontend/{name}', 'sha256': digest,
                   'bytes': size, 'blocks': blocks}, f, indent=1)

    print(f'wrote frontend/{name}  {size/1024:.1f} KB from {blocks} blocks')
    print('index.html now links it at the original cascade position')


if __name__ == '__main__':
    main()
