"""Renders every office sprite and packs them into src/ui/art/office.webp + office.json.

  Blender -b --factory-startup -P art/atlas.py                 every sprite (about 20 minutes on an M1)
  Blender -b --factory-startup -P art/atlas.py -- sofa chair_  only the sprites starting with these; the rest is
                                                              reused from the last office.png (not in git)
"""
import json
import os
import subprocess
import sys
import tempfile

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import kit as K  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "src/ui/art")
TMP = tempfile.mkdtemp()
SCALE = 3  # atlas pixels per game pixel (52 x 26 tiles)
PX = SCALE * 26 / K.SQ
only = tuple(sys.argv[sys.argv.index("--") + 1 :]) if "--" in sys.argv else ()
frames = {}


def clear():
    for o in list(bpy.data.objects):
        if o.type == "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        if not m.users:
            bpy.data.meshes.remove(m)


def trim_shadow(a):
    """The sky's soft shadow fades out over a very wide area: cut the faint tail so a sprite stays small."""
    a = a.copy()
    dark = a[..., :3].max(-1) < 0.05
    a[..., 3] = np.where(dark & (a[..., 3] < 0.95), np.clip((a[..., 3] - 0.09) / 0.91, 0, 1), a[..., 3])
    return a


def shoot(name, res, center, visible=None):
    """Render; keep the trimmed pixels with the position of the game origin (the anchor)."""
    sc = bpy.context.scene
    for o in bpy.data.objects:
        if o.type == "CAMERA":
            bpy.data.objects.remove(o)
    K.iso_camera(res, PX, center)
    path = os.path.join(TMP, "f.png")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    a = trim_shadow(a.reshape(h, w, 4)[::-1])
    ys, xs = np.where(a[..., 3] > 0.012)
    if not len(xs):
        return
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    ox, oy = w / 2 + center[0], h / 2 + center[1]
    frames[name] = (a[y0:y1, x0:x1].copy(), ox - x0, oy - y0)


def catcher(on):
    if not on:
        return
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    bpy.context.object.is_shadow_catcher = True


def prop(name, fn, res=(520, 520), center=(0, 60), shadow=True, split=None):
    if only and not name.startswith(only):
        return
    clear()
    fn()
    catcher(shadow)
    shoot(name, res, center)
    if split:  # the monitor's lit face on its own, white, for tinting
        for o in bpy.data.objects:
            if o.type != "MESH":
                continue
            if o.is_shadow_catcher:
                o.hide_render = True
            o.is_holdout = not (o.name.startswith("SCREEN"))
        shoot(name + "_on", res, center)
        for o in bpy.data.objects:
            o.is_holdout = False


def reuse():
    """Start from the sprites of the last sheet."""
    src = os.path.join(OUT, "office.png")
    meta = json.load(open(src.replace(".png", ".json")))
    img = bpy.data.images.load(src)
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    a = a.reshape(h, w, 4)[::-1]
    for n, (x, y, fw, fh, ax, ay) in meta["f"].items():
        f = a[y : y + fh, x : x + fw]
        if os.environ.get("TRIM") and not n.startswith("p_"):
            f = trim_shadow(f)
        ys, xs = np.where(f[..., 3] > 0.012)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        frames[n] = (f[y0:y1, x0:x1].copy(), ax - x0, ay - y0)


K.reset()
if only:
    reuse()
K.cycles(96)
K.studio()

prop("desk", lambda: K.desk("wood"))
prop("desk_stand", lambda: K.desk("stand"))
prop("desk_kitchen", lambda: K.desk("kitchen"))
for m in ("laptop", "laptopw", "crt", "flat", "flatw", "dual", "ultra"):
    prop("mon_" + m, lambda m=m: K.monitor(m, 0.0), shadow=False, split=True)
for c in ("wood", "task", "ergo"):
    prop("chair_" + c, lambda c=c: K.chair(c))
    prop("chairback_" + c, lambda c=c: K.chair(c, True), shadow=False)
for i in range(3):
    prop(f"plant{i}", lambda i=i: K.plant(i))
prop("shelf_x", lambda: K.shelf(2.2, 1.75, "x"), (700, 600), (-40, 120))
prop("shelf_y", lambda: K.shelf(1.7, 1.75, "y"), (700, 600), (40, 120))
prop("bed", K.bed, (760, 620), (0, -60))
prop("counter", lambda: K.counter(1.9, 0.7), (700, 520), (-60, 20))
prop("coffee1", K.coffee, shadow=False)
prop("coffee2", lambda: K.coffee(True), shadow=False)
prop("rack", K.rack, (520, 640), (0, 160))
prop("foosball", K.foosball, (700, 560), (-20, 20))
prop("games", K.games, (700, 560), (-20, 20))
prop("booth", K.booth, (560, 640), (0, 130))
prop("meeting", K.meeting, (900, 700), (0, -60))
prop("stool", K.stool)
prop("sofa", K.sofa, (700, 560), (-40, 20))
prop("cooler", K.cooler)
prop("lamp", K.lamp, (520, 560), (0, 130))
prop("boxes", K.boxes)
prop("rug", lambda: K.rug(3.0, 2.4, "#c65a3a", "#efe0c4"), (900, 620), (0, -100), False)
prop("window_x", lambda: K.window("x"), (560, 640), (-60, 120), False)
prop("window_y", lambda: K.window("y"), (560, 640), (60, 120), False)
prop("whiteboard", K.whiteboard, (700, 700), (-140, 80), False)
prop("ac", K.ac, (560, 640), (-60, 200), False)
prop("greenwall", K.greenwall, (700, 760), (-120, 120), False)


def people():
    import math

    bpy.context.scene.cycles.samples = 36
    # direction the person faces -> rotation about z (Blender): +y game is the modelled facing
    turn = {"py": 0, "px": math.pi / 2, "ny": math.pi, "nx": -math.pi / 2}
    shots = [("sit", "ny", i, 4) for i in range(4)]
    shots += [("walk", d, i, 6) for d in turn for i in range(6)] + [("stand", d, 0, 1) for d in ("py", "px")]
    for pose, d, i, n in shots:
        clear()
        L = K.person(pose, i / n)
        root = bpy.data.objects.new("root", None)
        bpy.context.scene.collection.objects.link(root)
        for obs in L.values():
            for o in obs:
                o.parent = root
        root.rotation_euler[2] = turn[d]
        base = ("skin", "shirt", "pants", "face")
        for layer, obs in L.items():
            for other, os2 in L.items():
                for o in os2:
                    o.is_holdout = other != layer
                    # hair, beard and glasses only hide themselves: they are drawn over the body in the game
                    o.hide_render = not (other == layer or other in base)
            shoot(f"p_{layer}_{pose}_{d}_{i}", (300, 340), (0, 90))
        bpy.data.objects.remove(root)


if not only or any(o.startswith("p_") for o in only):
    people()

# ---------- pack (shelves by height) ----------
items = sorted(frames.items(), key=lambda kv: -kv[1][0].shape[0])
W = 2048
x = y = row = 0
pos = {}
for n, (a, ax, ay) in items:
    h, w = a.shape[:2]
    if x + w + 2 > W:
        x, y, row = 0, y + row + 2, 0
    pos[n] = (x, y)
    x += w + 2
    row = max(row, h)
H = y + row
sheet = np.zeros((H, W, 4), np.float32)
meta = {}
for n, (a, ax, ay) in items:
    h, w = a.shape[:2]
    px, py = pos[n]
    sheet[py : py + h, px : px + w] = a
    meta[n] = [int(px), int(py), int(w), int(h), round(float(ax), 1), round(float(ay), 1)]
os.makedirs(OUT, exist_ok=True)
img = bpy.data.images.new("sheet", W, H, alpha=True)
img.pixels.foreach_set(sheet[::-1].ravel())
dst = os.path.join(OUT, "office.png")
img.filepath_raw = dst
img.file_format = "PNG"
img.save()
json.dump({"scale": SCALE, "w": W, "h": H, "f": meta}, open(dst.replace(".png", ".json"), "w"), separators=(",", ":"))
webp = dst.replace(".png", ".webp")
subprocess.run(["cwebp", "-quiet", "-q", "80", "-alpha_q", "85", "-m", "6", dst, "-o", webp], check=True)
print("ATLAS", dst, W, H, len(meta))
