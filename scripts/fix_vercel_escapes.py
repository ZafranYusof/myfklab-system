"""Normalise the regex escapes in vercel.json header sources.

A JSON string that should contain the regex `\\.` (dot escaped) must be written
with two characters: backslash backslash. A doubled escape (four characters)
makes the regex match a literal backslash instead, which is why the CDN header
rules never applied.

This script fixes that by collapsing runs of 2+ backslashes down to 2.
Uses chr(92) so no literal backslash appears in this file (MSYS heredocs eat
them).
"""
import json
import re

BS = chr(92)
PATH = 'vercel.json'

raw = open(PATH, encoding='utf-8', newline='').read()
# collapse any run of 3+ backslashes to exactly 2 (JSON escape for a single \)
fixed = re.sub(re.escape(BS) + '{3,}', BS * 2, raw)

open(PATH, 'w', encoding='utf-8', newline='').write(fixed)

# verify the decoded values
d = json.loads(fixed)
for h in d['headers']:
    src = h['source']
    print(f'{src!r:58s} backslashes in source: {src.count(BS)}')
