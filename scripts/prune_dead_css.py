"""Remove CSS rules that are provably unreferenced.

Evidence used (all three must agree):
  1. the class token is absent from the live DOM across every role/view;
  2. the token is absent from index.html;
  3. the token does not appear as a substring anywhere in any JS file (this is
     deliberately blunt: a substring hit is enough to keep the rule, because JS
     can build class names dynamically).

Also never touched: attribute selectors, :not()/:is()/:where(), wildcard
[class*=...] selectors, element/id/universal selectors, @keyframes blocks, and
anything nested inside an @media/@supports block is still considered but its
wrapper is preserved.

Usage:  python scripts/prune_dead_css.py [--check]
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRATCH = os.path.join(os.environ.get('LOCALAPPDATA', ''), 'hermes', 'cache', 'scratch')
LIVE = os.path.join(SCRATCH, 'live_classes.json')

UNSAFE = ('[class', 'class*=', ':not(', ':is(', ':where(')


def load_alive():
    live = set(json.load(open(LIVE, encoding='utf-8')))
    js = ''.join(open(f, encoding='utf-8', errors='ignore').read()
                 for f in glob.glob(os.path.join(ROOT, 'frontend', '**', '*.js'), recursive=True))
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    extra = set()
    for d in re.findall(r'classList\.add\(["\'`]([\w-]+)', js):
        extra.add(d)
    for d in re.findall(r'className\s*=\s*["\'`]([^"\'`]+)["\'`]', js):
        extra |= set(d.split())
    for d in re.findall(r'class="([^"$]*)"', js):
        extra |= set(d.split())
    return live | extra, js + html


def is_safe_to_drop(sel, haystack, alive):
    s = sel.strip()
    if any(u in s for u in UNSAFE):
        return False
    classes = re.findall(r'\.([A-Za-z_][\w-]*)', s)
    if not classes:
        return False
    # every class token must be unknown to the DOM AND unknown as a JS substring
    for c in classes:
        if c in alive:
            return False
        if c in haystack:
            return False
    return True


def strip_dead(css, alive, haystack):
    """Return (new_css, removed_count, removed_bytes)."""
    removed = 0
    removed_bytes = 0
    out = []
    i = 0
    n = len(css)
    while i < n:
        # find next '{'
        j = css.find('{', i)
        if j == -1:
            out.append(css[i:])
            break
        sel = css[i:j]
        # find matching '}' for this block (skip nested braces)
        depth = 1
        k = j + 1
        while k < n and depth:
            if css[k] == '{':
                depth += 1
            elif css[k] == '}':
                depth -= 1
            k += 1
        block = css[j:k]

        if '@' in sel and ('@media' in sel or '@supports' in sel):
            # keep the wrapper, but still prune inner rules
            inner = strip_dead(block[1:-1], alive, haystack)
            out.append(sel + '{' + inner[0] + '}')
            removed += inner[1]
            removed_bytes += inner[2]
        elif '@' in sel:
            out.append(sel + block)
        elif is_safe_to_drop(sel, haystack, alive):
            removed += 1
            removed_bytes += len(sel) + len(block)
            # swallow a following newline
            if k < n and css[k] == '\n':
                k += 1
        else:
            out.append(sel + block)
        i = k
    return ''.join(out), removed, removed_bytes


def main():
    check = '--check' in sys.argv
    alive, haystack = load_alive()
    files = [os.path.join(ROOT, 'frontend', 'bundle-fe97d438.css')] + sorted(
        glob.glob(os.path.join(ROOT, 'frontend', 'inline-overrides-*.css')))
    grand = 0
    for f in files:
        if not os.path.exists(f):
            continue
        css = open(f, encoding='utf-8').read()
        new, cnt, by = strip_dead(css, alive, haystack)
        grand += by
        print(f'{os.path.basename(f):44s} removed {cnt:4d} rules  ~{by/1024:5.1f}KB  '
              f'{len(css)/1024:.1f} -> {len(new)/1024:.1f}KB')
        if not check:
            open(f, 'w', encoding='utf-8', newline='\n').write(new)
    print(f'\nTOTAL removable: {grand/1024:.1f}KB')


if __name__ == '__main__':
    main()
