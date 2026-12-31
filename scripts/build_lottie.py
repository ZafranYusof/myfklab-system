#!/usr/bin/env python3
"""Build the MyFKLab Lottie set.

Why generate instead of downloading: LottieFiles packs that are actually
relevant to a lab-operations dashboard are either 160KB+ or licensed in ways
we cannot verify. These are authored from scratch, so they are ours, they are
tiny (1-4 KB each), and they use the app's own ink/red palette instead of a
generic purple gradient.

Output: assets/lottie/<name>.json  (plain Lottie, loads in dotlottie-player
and lottie-player; no external images, no fonts)
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "lottie")
INK = [0.059, 0.090, 0.161, 1]        # #0f172a
RED = [0.690, 0.000, 0.125, 1]        # #b00020
GREEN = [0.000, 0.478, 0.239, 1]      # #007a3d
LINE = [0.886, 0.910, 0.941, 1]       # #e2e8f0
WHITE = [1, 1, 1, 1]


def tr():
    return {"ty": "tr", "p": {"a": 0, "k": [0, 0]}, "a": {"a": 0, "k": [0, 0]},
            "s": {"a": 0, "k": [100, 100]}, "r": {"a": 0, "k": 0},
            "o": {"a": 0, "k": 100}, "sk": {"a": 0, "k": 0}, "sa": {"a": 0, "k": 0}}


def stroke(color, width):
    return {"ty": "st", "c": {"a": 0, "k": color}, "o": {"a": 0, "k": 100},
            "w": {"a": 0, "k": width}, "lc": 2, "lj": 2, "ml": 4, "bm": 0}


def fill(color):
    return {"ty": "fl", "c": {"a": 0, "k": color}, "o": {"a": 0, "k": 100}, "r": 1, "bm": 0}


def gr(items):
    return {"ty": "gr", "it": list(items) + [tr()], "nm": "g", "bm": 0}


def kf(frames):
    """frames: list of (t, value[, ease]). Ease is 'lin' or 'out'."""
    out = []
    for i, f in enumerate(frames):
        t, v = f[0], f[1]
        e = f[2] if len(f) > 2 else "out"
        if i == len(frames) - 1:
            out.append({"t": t, "s": [v] if not isinstance(v, list) else v})
        else:
            if e == "lin":
                out.append({"t": t, "s": [v], "i": {"x": [1], "y": [1]}, "o": {"x": [0], "y": [0]}})
            else:
                out.append({"t": t, "s": [v], "i": {"x": [0.3], "y": [1]}, "o": {"x": [0.4], "y": [0]}})
    return {"a": 1, "k": out}


def static(v):
    return {"a": 0, "k": v}


def layer(ind, shapes, ip, op, pos=(250, 250), anchor=(0, 0), rot=None, opacity=None):
    d = {"ddd": 0, "ind": ind, "ty": 4, "nm": "l%d" % ind, "sr": 1,
         "ks": {"o": opacity or static(100), "r": rot or static(0),
                "p": static([pos[0], pos[1], 0]), "a": static([anchor[0], anchor[1], 0]),
                "s": static([100, 100, 100])},
         "ao": 0, "shapes": shapes, "ip": ip, "op": op, "st": 0, "bm": 0}
    return d


def doc(w, h, op, layers, fr=60, name="anim"):
    return {"v": "5.7.0", "fr": fr, "ip": 0, "op": op, "w": w, "h": h,
            "nm": name, "ddd": 0, "assets": [], "layers": layers,
            "markers": [], "meta": {"g": "myfklab-gen"}}


# ---------------------------------------------------------------- loading
def loading():
    """Rotating arc — 1.9 KB, no easing curves to bloat the file."""
    ring = gr([
        {"ty": "el", "p": static([0, 0]), "s": static([120, 120]), "d": 1},
        {"ty": "tm", "s": static(0), "e": static(62), "o": static(0), "m": 1},
        stroke(LINE, 10),
    ])
    arc = gr([
        {"ty": "el", "p": static([0, 0]), "s": static([120, 120]), "d": 1},
        {"ty": "tm", "s": static(0), "e": static(62), "o": static(0), "m": 1},
        stroke(INK, 10),
    ])
    return doc(200, 200, 60, [
        layer(1, [ring, arc], 0, 60, (100, 100), rot=kf([(0, 0, "lin"), (60, 360)])),
        layer(2, [gr([
            {"ty": "el", "p": static([50, 0]), "s": static([10, 10]), "d": 1},
            fill(RED),
        ])], 0, 60, (100, 100), rot=kf([(0, 0, "lin"), (60, 360)])),
    ], name="loading")


# ---------------------------------------------------------------- (moved)
# success / error are NOT Lottie here. lottie-web's SVG renderer mangles
# rotated polygon layers (emits matrix(...,-999999,-999999)) and drops the
# ring path, so a hand-authored clip cannot be trusted at 18-44px. They are
# implemented as animated SVG in frontend/core/anim.js (stroke-draw), which
# renders identically everywhere and costs 0 KB.

# ---------------------------------------------------------------- empty
def empty_flask():
    """Erlenmeyer flask with three bubbles rising — used for empty tables."""
    flask = gr([
        {"ty": "sh", "ks": static({
            "i": [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]],
            "o": [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]],
            "v": [[-14, -58], [14, -58], [14, -20], [44, 54], [-44, 54]], "c": True})},
        stroke(LINE, 6),
    ])
    neck = gr([
        {"ty": "sh", "ks": static({
            "i": [[0, 0], [0, 0]], "o": [[0, 0], [0, 0]],
            "v": [[-26, -58], [26, -58]], "c": False})},
        stroke(LINE, 6),
    ])
    liquid = gr([
        {"ty": "sh", "ks": static({
            "i": [[0, 0], [0, 0], [0, 0], [0, 0]], "o": [[0, 0], [0, 0], [0, 0], [0, 0]],
            "v": [[-32, 30], [32, 30], [44, 54], [-44, 54]], "c": True})},
        fill([0.0, 0.478, 0.239, 0.16]),
    ])
    bubbles = [layer(3 + i, [gr([
        {"ty": "el", "p": static([0, 0]), "s": static([10 + i * 3, 10 + i * 3]), "d": 1},
        stroke([0.0, 0.478, 0.239, 0.55], 4),
    ])], 0, 90,
        (100 + (i - 1) * 12, 46),
        opacity={"a": 1, "k": [
            {"t": i * 12, "s": [0], "i": {"x": [0.4], "y": [1]}, "o": {"x": [0.4], "y": [0]}},
            {"t": i * 12 + 12, "s": [100], "i": {"x": [0.4], "y": [1]}, "o": {"x": [0.4], "y": [0]}},
            {"t": i * 12 + 44, "s": [100], "i": {"x": [0.4], "y": [1]}, "o": {"x": [0.4], "y": [0]}},
            {"t": i * 12 + 62, "s": [0]}]}) for i in range(3)]
    # rising y handled by shape position per bubble is not animatable here, so
    # each bubble gets its own layer with an animated position instead.
    for i, bl in enumerate(bubbles):
        bl["ks"]["p"] = {"a": 1, "k": [
            {"t": i * 12, "s": [100 + (i - 1) * 12, 34, 0], "i": {"x": [0.4], "y": [1]}, "o": {"x": [0.4], "y": [0]}},
            {"t": i * 12 + 54, "s": [100 + (i - 1) * 12, -34, 0]}]}
    return doc(200, 200, 90, bubbles[:0] + [
        layer(1, [flask, neck, liquid], 0, 90, (100, 105)),
    ] + bubbles, name="empty-flask")


# ---------------------------------------------------------------- pulse dot
def pulse_dot():
    """Small live indicator used next to LIVE labels."""
    core = gr([{"ty": "el", "p": static([0, 0]), "s": static([16, 16]), "d": 1}, fill(GREEN)])
    halo = gr([{"ty": "el", "p": static([0, 0]), "s": static([16, 16]), "d": 1},
               stroke([0.0, 0.478, 0.239, 0.55], 4)])
    return doc(80, 80, 60, [
        layer(1, [halo], 0, 60, (40, 40),
              opacity={"a": 1, "k": [{"t": 0, "s": [70]}, {"t": 40, "s": [0]}]}),
        layer(2, [gr([{"ty": "el", "p": static([0, 0]), "s": {"a": 1, "k": [
            {"t": 0, "s": [16, 16], "i": {"x": [0.4], "y": [1]}, "o": {"x": [0.4], "y": [0]}},
            {"t": 40, "s": [46, 46]}]}, "d": 1}, stroke([0.0, 0.478, 0.239, 0.5], 3)])],
              0, 60, (40, 40),
              opacity={"a": 1, "k": [{"t": 0, "s": [80]}, {"t": 40, "s": [0]}]}),
        layer(3, [core], 0, 60, (40, 40)),
    ], name="pulse-dot")


BUILDERS = {
    "loading": loading,
    "empty-flask": empty_flask,
    "pulse-dot": pulse_dot,
}


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, fn in BUILDERS.items():
        data = fn()
        path = os.path.join(OUT, name + ".json")
        # separators keeps the files as small as possible
        with open(path, "w", encoding="utf-8", newline="") as fh:
            json.dump(data, fh, separators=(",", ":"))
        print("%-12s %6d bytes" % (name, os.path.getsize(path)))


if __name__ == "__main__":
    main()
