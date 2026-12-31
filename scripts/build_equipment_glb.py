"""Build three low-poly equipment GLBs for the MyFKLab 3D preview.

Geometry is authored in THIS repo (no third-party licence), 120-400
triangles per model, one shared matte PBR material plus per-face colours
so the files stay under ~12 KB.

Colours are authored in sRGB then converted to linear before writing:
glTF COLOR_0 is linear, so skipping the conversion makes every hue look
washed out in three.js / model-viewer.

Run: python scripts/build_equipment_glb.py
"""
import json
import os
import struct

import numpy as np
import trimesh

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "equipment")
os.makedirs(OUT, exist_ok=True)


def _linear(color):
    """sRGB 0-255 tuple -> linear uint8 tuple (glTF COLOR_0 is linear)."""
    lin = []
    for c in color:
        s = c / 255.0
        lin.append(int(round((s ** 2.2) * 255)))
    return tuple(lin)


def _paint(mesh, color):
    rgba = tuple(_linear(color)) + (255,)
    mesh.visual = trimesh.visual.ColorVisuals(
        mesh, face_colors=np.tile(np.array(rgba, dtype=np.uint8), (len(mesh.faces), 1))
    )
    return mesh


def box(extents, center, color):
    return _paint(trimesh.creation.box(extents=extents).apply_translation(center), color)


def cyl(radius, height, center, color, sections=18, axis="z"):
    m = trimesh.creation.cylinder(radius=radius, height=height, sections=sections)
    if axis == "x":
        m.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [0, 1, 0]))
    elif axis == "y":
        m.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]))
    m.apply_translation(center)
    return _paint(m, color)


def _inject_material(path):
    """Add one shared matte PBR material.

    Vertex colours stay in COLOR_0 (they multiply the white base colour);
    without a material three.js falls back to a glossy default that makes
    flat-shaded low-poly parts read as plastic blobs.
    """
    blob = open(path, "rb").read()
    _, _, total = struct.unpack("<III", blob[:12])
    json_len, json_type = struct.unpack("<II", blob[12:20])
    doc = json.loads(blob[20:20 + json_len].decode("utf-8"))
    rest = blob[20 + json_len:total]
    doc["materials"] = [{
        "name": "equipment-matte",
        "pbrMetallicRoughness": {
            "baseColorFactor": [1, 1, 1, 1],
            "metallicFactor": 0.18,
            "roughnessFactor": 0.62,
        },
        "doubleSided": False,
    }]
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            prim["material"] = 0
    new_json = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    new_json += b" " * ((4 - len(new_json) % 4) % 4)
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(new_json) + len(rest))
    out += struct.pack("<II", len(new_json), json_type) + new_json + rest
    open(path, "wb").write(out)


def scene(parts, name):
    s = trimesh.Scene()
    for i, p in enumerate(parts):
        s.add_geometry(p, node_name=f"{name}_{i}", geom_name=f"{name}_{i}")
    path = os.path.join(OUT, name + ".glb")
    s.export(path)
    _inject_material(path)
    tri = sum(len(p.faces) for p in parts)
    b = s.bounds
    size = (b[1] - b[0]).round(3).tolist()
    print(f"{name}.glb  {os.path.getsize(path)/1024:.1f} KB  {tri} tris  size={size}")
    return path


def arduino():
    pcb = (0, 150, 156)
    chip = (38, 40, 46)
    silver = (146, 152, 162)
    gold = (206, 176, 82)
    black = (28, 28, 32)
    red = (208, 58, 52)
    green = (72, 176, 96)

    parts = []
    parts.append(box((0.0686, 0.005, 0.0534), (0, 0, 0), pcb))
    parts.append(box((0.040, 0.007, 0.017), (0.006, 0.006, -0.006), chip))
    parts.append(box((0.022, 0.003, 0.006), (0.006, 0.0015, -0.006), chip))
    parts.append(box((0.007, 0.004, 0.011), (-0.018, 0.0045, -0.016), silver))
    parts.append(box((0.014, 0.014, 0.012), (-0.026, 0.008, 0.016), silver))
    parts.append(box((0.010, 0.010, 0.010), (-0.028, 0.006, -0.008), black))
    parts.append(box((0.006, 0.004, 0.006), (-0.012, 0.0045, 0.020), red))
    parts.append(box((0.050, 0.008, 0.005), (0.006, 0.006, 0.0235), black))
    parts.append(box((0.034, 0.008, 0.005), (0.014, 0.006, -0.0235), black))
    parts.append(box((0.048, 0.002, 0.002), (0.006, 0.0105, 0.0235), gold))
    parts.append(box((0.032, 0.002, 0.002), (0.014, 0.0105, -0.0235), gold))
    parts.append(box((0.004, 0.002, 0.004), (-0.026, 0.004, -0.022), green))
    parts.append(box((0.003, 0.002, 0.003), (-0.020, 0.004, -0.022), red))
    return scene(parts, "arduino-uno")


def multimeter():
    yellow = (226, 174, 30)
    dark = (32, 32, 36)
    screen = (168, 200, 176)
    grey = (128, 132, 138)

    parts = []
    parts.append(box((0.084, 0.150, 0.030), (0, 0, 0), yellow))
    parts.append(box((0.086, 0.014, 0.032), (0, 0.076, 0), dark))
    parts.append(box((0.086, 0.016, 0.032), (0, -0.078, 0), dark))
    parts.append(box((0.050, 0.034, 0.004), (0, 0.048, 0.0155), screen))
    parts.append(box((0.052, 0.006, 0.003), (0, 0.048, 0.0165), dark))
    parts.append(cyl(0.021, 0.010, (0, 0.006, 0.017), dark, sections=22))
    parts.append(box((0.004, 0.011, 0.004), (0, 0.020, 0.019), grey))
    parts.append(cyl(0.0046, 0.008, (-0.022, -0.046, 0.016), dark))
    parts.append(cyl(0.0046, 0.008, (0.0, -0.046, 0.016), dark))
    parts.append(cyl(0.0046, 0.008, (0.022, -0.046, 0.016), dark))
    return scene(parts, "digital-multimeter")


def raspberry():
    pcb = (18, 138, 74)
    silver = (146, 152, 162)
    dark = (30, 30, 34)
    gold = (206, 176, 82)
    chip = (40, 42, 48)

    parts = []
    parts.append(box((0.085, 0.004, 0.056), (0, 0, 0), pcb))
    parts.append(box((0.015, 0.016, 0.020), (-0.038, 0.010, 0.016), silver))
    parts.append(box((0.015, 0.016, 0.020), (-0.038, 0.010, -0.008), silver))
    parts.append(box((0.019, 0.017, 0.018), (-0.036, 0.0105, -0.022), silver))
    parts.append(box((0.010, 0.006, 0.012), (0.039, 0.005, 0.016), dark))
    parts.append(box((0.010, 0.006, 0.012), (0.039, 0.005, 0.002), dark))
    parts.append(box((0.009, 0.005, 0.008), (0.039, 0.0045, -0.016), dark))
    parts.append(box((0.050, 0.008, 0.005), (-0.002, 0.006, 0.024), dark))
    parts.append(box((0.048, 0.002, 0.002), (-0.002, 0.011, 0.024), gold))
    parts.append(box((0.017, 0.005, 0.017), (0.010, 0.0055, -0.002), chip))
    parts.append(cyl(0.0035, 0.008, (-0.012, 0.006, -0.020), silver))
    parts.append(cyl(0.0035, 0.008, (-0.004, 0.006, -0.020), silver))
    return scene(parts, "raspberry-pi-4")


def gltf_from_glb(name):
    """Also emit .gltf (JSON + embedded base64 buffer) from the finished GLB.

    One asset ships in both formats so the catalogue demonstrates GLB and
    glTF, and the .gltf stays self-contained (single file, same ~12 KB).
    """
    import base64

    src = os.path.join(OUT, name + ".glb")
    blob = open(src, "rb").read()
    json_len, _ = struct.unpack("<II", blob[12:20])
    doc = json.loads(blob[20:20 + json_len].decode("utf-8"))
    off = 20 + json_len
    bin_len, _ = struct.unpack("<II", blob[off:off + 8])
    bin_chunk = blob[off + 8:off + 8 + bin_len]
    doc["buffers"] = [{
        "uri": "data:application/octet-stream;base64," + base64.b64encode(bin_chunk).decode("ascii"),
        "byteLength": bin_len,
    }]
    out = os.path.join(OUT, name + ".gltf")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, separators=(",", ":"))
    print(f"{name}.gltf  {os.path.getsize(out)/1024:.1f} KB  (embedded buffer)")
    return out


if __name__ == "__main__":
    arduino()
    multimeter()
    raspberry()
    gltf_from_glb("raspberry-pi-4")
