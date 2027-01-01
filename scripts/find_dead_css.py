"""Report CSS rules whose class tokens never appear in the live DOM.

Ground truth = classes actually observed in the DOM across every role/view plus
class names that appear in JS (innerHTML templates, classList.add, className).
A rule is only reported dead when *none* of its class tokens occur anywhere.

Safety rails (things this must never touch):
  * rules whose selector carries an attribute selector, [class*=...] wildcard,
    or :not(...) — the class may never appear literally;
  * rules with no class token at all (element, id, :root, *);
  * @media / @supports wrappers — their inner rules are parsed, the wrapper
    stays;
  * anything whose selector is a bare element chain (td, .tablewrap table, ...).

Usage:  python scripts/find_dead_css.py            # report only
        python scripts/find_dead_css.py --write     # write report to file
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIVE = os.path.join(os.environ.get('LOCALAPPDATA', ''), 'hermes', 'cache', 'scratch',
                    'live_classes.json')
OUT = os.path.join(ROOT, 'dead-css-report.txt')

UNSAFE = ('[class', 'class*=', ':not(', ':is(', ':where(')


def load_alive():
    live = set(json.load(open(LIVE, encoding='utf-8')))
    js = ''.join(open(f, encoding='utf-8', errors='ignore').read()
                 for f in glob.glob(os.path.join(ROOT, 'frontend', '**', '*.js'), recursive=True))
    extra = set()
    for d in re.findall(r'classList\.add\(["\'`]([\w-]+)', js):
        extra.add(d)
    for d in re.findall(r'className\s*=\s*["\'`]([^"\'`]+)["\'`]', js):
        extra |= set(d.split())
    for d in re.findall(r'class="([^"$]*)"', js):
        extra |= set(d.split())
    for d in re.findall(r'class=\\?"([\w\s-]{2,60})\\?"', js):
        extra |= set(d.split())
    return live | extra


def main():
    alive = load_alive()
    lines = [f'alive classes (dom + js templates): {len(alive)}', '']
    total = 0
    for cf in [os.path.join(ROOT, 'frontend', 'bundle-fe97d438.css')] + sorted(
            glob.glob(os.path.join(ROOT, 'frontend', 'inline-overrides-*.css'))):
        if not os.path.exists(cf):
            continue
        css = open(cf, encoding='utf-8').read()
        css_nc = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
        rules = re.findall(r'([^{}@]+)\{([^{}]*)\}', css_nc)
        dead = []
        for sel, decl in rules:
            s = sel.strip()
            if any(u in s for u in UNSAFE):
                continue
            classes = re.findall(r'\.([A-Za-z_][\w-]*)', s)
            if not classes:
                continue
            if not any(c in alive for c in classes):
                dead.append((s, len(s) + len(decl) + 2))
        sz = sum(d[1] for d in dead)
        total += sz
        lines.append(f'== {os.path.basename(cf)}  rules={len(rules)}  dead={len(dead)}  ~{sz/1024:.1f}KB')
        for s, n in sorted(dead, key=lambda x: -x[1])[:400]:
            lines.append(f'  [{n:5d}B] {s[:120]}')
        lines.append('')
    lines.append(f'TOTAL DEAD CSS ~ {total/1024:.1f}KB')
    report = '\n'.join(lines)
    print(report[:6000])
    if '--write' in sys.argv:
        open(OUT, 'w', encoding='utf-8').write(report)
        print('\nwritten:', OUT)


if __name__ == '__main__':
    main()
