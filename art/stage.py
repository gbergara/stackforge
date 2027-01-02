"""Launch night and all-hands: the stages, and the people on them and in front of them (#414, #415). Writes
src/ui/art/stage-*.webp, stages.json and crew.webp/json; OUT keeps the full-size pictures.

  Blender -b --factory-startup -P art/stage.py -- OUT [club|modern|arena|kitchen|atrium|people ...] [--draft]
"""
import json
import math
import os
import random
import shutil
import subprocess
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit as K  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :]
DRAFT = "--draft" in args
args = [a for a in args if a != "--draft"]
OUT, which = args[0], args[1:] or ["club", "arena", "modern", "kitchen", "atrium", "people"]
os.makedirs(OUT, exist_ok=True)
W, H = 1920, 1080
CAM_Y, CAM_Z, LENS, MID = 13.0, 2.2, 35.0, 2.35  # the camera looks straight at the wall, so the screen stays a rectangle


def px(x, y, z):
    """Where a point of the stage lands in the picture."""
    span = 36 / LENS * (CAM_Y - y)
    full = 36 / LENS * CAM_Y
    shift = (MID - CAM_Z) / full
    return [round(W * (0.5 + x / span), 1), round(H / 2 - W * ((z - CAM_Z) / span - shift), 1)]


def lamp(kind, pos, energy, color, size=0.5, aim=None, spot=40, blend=0.5):
    d = bpy.data.lights.new("l", kind)
    d.energy, d.color = energy, color
    if kind == "AREA":
        d.size = size
    elif kind == "SPOT":
        d.spot_size, d.spot_blend, d.shadow_soft_size = math.radians(spot), blend, size
    else:
        d.shadow_soft_size = size
    o = bpy.data.objects.new("l", d)
    o.location = (pos[0], -pos[1], pos[2])
    if aim:
        o.rotation_euler = (Vector((aim[0], -aim[1], aim[2])) - o.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)


def world(c, k=1.0):
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value, bg.inputs[1].default_value = (*c, 1), k


def render(name, w, h, alpha=False, spp=160, exposure=0.0):
    sc = bpy.context.scene
    K.cycles(24 if DRAFT else spp)
    sc.render.film_transparent = alpha
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    sc.view_settings.exposure = exposure
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.resolution_percentage = 50 if DRAFT and not alpha else 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA" if alpha else "RGB"
    sc.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)
    print("DONE", name, flush=True)


def stage_camera():
    cam = bpy.data.cameras.new("c")
    cam.lens = LENS
    cam.shift_y = (MID - CAM_Z) / (36 / LENS * CAM_Y)
    c = bpy.data.objects.new("c", cam)
    c.location, c.rotation_euler = (0, -CAM_Y, CAM_Z), (math.pi / 2, 0, 0)
    bpy.context.scene.collection.objects.link(c)
    bpy.context.scene.camera = c


def put(x, y, z, fn, rot=0.0):
    before = set(bpy.data.objects)
    fn()
    e = bpy.data.objects.new("at", None)
    bpy.context.scene.collection.objects.link(e)
    for o in set(bpy.data.objects) - before - {e}:
        o.parent = e
    e.location, e.rotation_euler[2] = (x, -y, z), -rot


def modern():
    """The same hall, years later."""
    return club(True)


def club(late=False):
    """The back room of a computer club, 1996."""
    K.reset()
    K._mats.clear()
    wall, dado, trim = K.mat("#d9c7a0", 0.9), K.mat("#7a4f30", 0.55), K.mat("#4f321f", 0.5)
    K.box(-9, -2.2, -0.5, 18, 0.2, 8, wall, 0)
    for i in range(37):  # wood panelling
        K.box(-9 + i * 0.49, -2.0, -0.5, 0.47, 0.05, 1.75, dado, 0.012)
    K.box(-9, -2.0, 1.25, 18, 0.1, 0.08, trim, 0.01)
    for i in range(26):  # the platform's boards and front
        K.box(-5.2 + i * 0.4, -2, -0.3, 0.394, 4.4, 0.3, K.mat(["#a56f40", "#9b6638", "#ad7847"][i % 3], 0.4), 0.006)
    K.box(-5.3, 2.4, -0.34, 10.6, 0.06, 0.38, trim, 0.01)
    K.box(-12, -2.2, -0.55, 24, 18, 0.06, K.mat("#6d4a33", 0.5), 0)
    # ceiling tiles and strip lights
    K.box(-9, -2.2, 6.0, 18, 15, 0.1, K.mat("#cfc6b0", 0.9), 0)
    for x in (-4.4, 0, 4.4):
        K.box(x - 1, 1.2, 5.86, 2, 0.3, 0.1, K.mat("#fff1cf", 1, 0, 2.6), 0.02)
    # pull-down screen
    sx, sz, sw, sh = -2.55, 1.75, 5.1, 2.87
    K.box(sx - 0.14, -1.86, sz - 0.14, sw + 0.28, 0.03, sh + 0.28, K.mat("#15151a", 0.8), 0.01)
    K.box(sx, -1.82, sz, sw, 0.02, sh, K.mat("#dfe8ff", 1, 0, 0.55), 0)
    K.box(sx - 0.3, -1.9, sz + sh + 0.12, sw + 0.6, 0.2, 0.2, K.mat("#e9e6dc", 0.5), 0.06)
    # curtains
    for side in (-1, 1):
        for i in range(13):
            x = side * (3.35 + i * 0.17)
            K.cyl(x, -1.72 + 0.07 * (i % 2), 0.0, 0.12, 5.6, K.mat("#8f2230" if i % 2 else "#7a1a28", 0.85), 0.095)
        K.box(side * 4.4 - 1.35, -1.9, 5.5, 2.7, 0.5, 0.35, K.mat("#6d1624", 0.85), 0.05)
    # table with the demo PC
    put(1.75, -0.1, 0, lambda: K.desk("kitchen"))
    put(1.75, -0.1, 0.6, lambda: K.monitor("laptop" if late else "crt", 0))
    for o in bpy.data.objects:
        if o.name.startswith("SCREEN"):
            o.data.materials[0] = K.mat("#8fe6ff", 1, 0, 2.2)
    if not late:
        K.box(2.95, 0.05, 0.6, 0.3, 0.45, 0.42, K.mat("#ddd6c3", 0.6), 0.02)
        K.box(3.0, 0.5, 0.86, 0.2, 0.01, 0.03, K.mat("#55504a"), 0)
    # lectern
    K.box(-3.0, 0.5, 0, 0.62, 0.42, 0.66, K.mat("#8a5a35", 0.45), 0.02)
    K.box(-3.08, 0.44, 0.66, 0.78, 0.56, 0.05, K.mat("#6c4327", 0.4), 0.015)
    K.limb((-2.69, 0.55, 0.7), (-2.62, 0.62, 0.95), 0.012, K.mat("#222222", 0.4))
    K.ball(-2.62, 0.62, 0.97, 0.04, K.mat("#222222", 0.7))
    # noticeboard, clock, stacked chairs, plant, boxes
    K.box(-6.75, -1.98, 1.75, 1.15, 0.05, 0.95, K.mat("#b98a55", 0.9), 0.02)
    for i, (a, b, c) in enumerate(((0.08, 0.5, "#f4f1e8"), (0.42, 0.45, "#efb73e"), (0.75, 0.52, "#8fb7cf"), (0.15, 0.08, "#d9553f"), (0.55, 0.06, "#f4f1e8"))):
        K.box(-6.75 + a, -1.92, 1.78 + b, 0.3, 0.01, 0.34, K.mat(c, 0.9), 0, 0)
    c = K.cyl(6.2, -1.95, 2.9, 0.4, 0.08, K.mat("#f4f1e8", 0.5), verts=48)
    c.rotation_euler[0] = math.pi / 2
    K.box(6.185, -1.88, 2.94, 0.03, 0.02, 0.28, K.mat("#222222"), 0)
    K.box(6.2, -1.88, 2.925, 0.2, 0.02, 0.03, K.mat("#222222"), 0)
    for i in range(5):
        put(5.9, -0.9, i * 0.12 - 0.3, lambda: K.chair("wood"))
    put(-5.8, -0.9, -0.4, lambda: K.plant(0))
    put(-4.4, -0.8, 0, K.boxes)
    # bunting
    cols = ("#d9553f", "#efb73e", "#3a9d78", "#2f6f9f", "#efe7d6")
    for i in range(34):
        t = i / 33
        x, z = -6.6 + 13.2 * t, 5.45 - 0.55 * math.sin((t * 3 % 1) * math.pi)
        m = bpy.data.meshes.new("f")
        m.from_pydata([(x - 0.15, 0.6, z), (x + 0.15, 0.6, z), (x, 0.6, z - 0.3)], [], [(0, 1, 2)])
        o = bpy.data.objects.new("f", m)
        m.materials.append(K.mat(cols[i % 5], 0.8))
        bpy.context.scene.collection.objects.link(o)
    world((0.5, 0.38, 0.25), 0.4)
    lamp("SPOT", (-2.5, 8, 5.4), 5200, (1.0, 0.82, 0.58), 0.25, (-0.8, 0.5, 0.5), 44)
    lamp("SPOT", (3, 8, 5.4), 2600, (1.0, 0.78, 0.52), 0.25, (1.8, 0, 0.6), 40)
    for side in (-1, 1):  # warm pools on the curtains and walls
        lamp("SPOT", (side * 4.2, 3.0, 5.6), 900, (1.0, 0.7, 0.42), 0.3, (side * 5.2, -1.9, 1.6), 60, 0.8)
    lamp("AREA", (0, -1.2, 3.2), 50, (0.7, 0.82, 1.0), 4, (0, 4, 0))
    stage_camera()
    render("modern" if late else "club", W, H, exposure=0.1)
    return {"screen": px(sx, -1.8, sz + sh) + px(sx + sw, -1.8, sz), "walk": [px(-4.6, 0.9, 0), px(-0.9, 1.5, 0)], "old": 1, "desk": 1150, "k": round(W / (36 / LENS * (CAM_Y - 1.5)), 2), "floor": px(0, 2.4, 0)[1]}


def truss(x0, x1, y, z):
    m = K.mat("#4c5464", 0.35, 0.8)
    for dy, dz in ((0, 0), (0.3, 0), (0, 0.3), (0.3, 0.3)):
        K.limb((x0, y + dy, z + dz), (x1, y + dy, z + dz), 0.03, m)
    n = int((x1 - x0) / 0.4)
    for i in range(n):
        a = x0 + i * 0.4
        up = i % 2
        K.limb((a, y + 0.3, z + 0.3 * up), (a + 0.4, y + 0.3, z + 0.3 * (1 - up)), 0.016, m)


def arena():
    """A keynote in a full arena, 2010."""
    K.reset()
    K._mats.clear()
    black = K.mat("#0c0f18", 0.5)
    K.box(-16, -4.2, -1, 32, 0.2, 14, K.mat("#2a2f48", 0.8), 0)
    deck = K.mat("#2a3044", 0.2)
    K.box(-16, -4, -0.7, 32, 24, 0.05, K.mat("#0a0c13", 0.35), 0)
    K.box(-6.6, -3.4, -0.35, 13.2, 5.6, 0.35, deck, 0.03)
    # a round thrust at the front, with light in its edge
    for r, z, h, col, e in ((3.5, -0.35, 0.35, None, 0), (3.53, -0.1, 0.045, "#ff8a4a", 7.0), (4.1, -0.62, 0.27, None, 0), (4.13, -0.42, 0.035, "#4b7bff", 5.0)):
        o = K.cyl(0, 1.0, z, r, h, K.mat(col, 1, 0, e) if col else deck, verts=128)
        o.scale = (1.35, 0.62, 1)
        for f in o.data.polygons:
            f.use_smooth = False
        o.modifiers.clear()
    K.box(-6.6, 2.2, -0.1, 13.2, 0.02, 0.045, K.mat("#ff8a4a", 1, 0, 7.0), 0)
    # the big screen and two tall side panels
    sx, sz, sw, sh = -3.9, 1.35, 7.8, 4.05
    K.box(sx - 0.1, -3.2, sz - 0.1, sw + 0.2, 0.12, sh + 0.2, K.mat("#05060a", 0.3), 0.02)
    K.box(sx, -3.07, sz, sw, 0.02, sh, K.mat("#7aa2ff", 1, 0, 1.5), 0)
    for side in (-1, 1):
        for i in range(3):  # LED blades
            x = side * (4.75 + i * 0.72)
            K.box(x - 0.2, -3.1 + i * 0.35, 0.0, 0.4, 0.1, 5.3 - i * 0.5, K.mat(["#ff7a45", "#c4488a", "#5a4bd6"][i], 1, 0, 1.5), 0.02)
            K.box(x - 0.24, -3.2 + i * 0.35, 0.0, 0.48, 0.1, 5.34 - i * 0.5, black, 0.02)
        # speaker arrays
        for i in range(7):
            K.box(side * 7.05 - 0.4, -1.2 + 0.045 * i * i * 0.35, 5.2 - i * 0.36, 0.8, 0.5, 0.33, K.mat("#1b1f2b", 0.5), 0.03)
    truss(-9, 9, -1.4, 5.85)
    for i in range(13):  # moving heads
        x = -6.6 + i * 1.1
        K.cyl(x, -1.2, 5.55, 0.12, 0.28, K.mat("#20242f", 0.4, 0.5), 0.16)
        K.cyl(x, -1.2, 5.53, 0.11, 0.02, K.mat("#fff0d8", 1, 0, 16.0))
    # a plinth for the product
    K.box(2.0, 0.3, 0, 0.9, 0.6, 0.62, K.mat("#e9edf6", 0.25), 0.05)
    world((0.02, 0.03, 0.07), 0.5)
    lamp("SPOT", (-3, 9, 9), 12000, (1.0, 0.88, 0.74), 0.3, (-0.7, 1.4, 0.3), 24, 0.7)
    lamp("SPOT", (4, 9, 9), 6000, (0.7, 0.8, 1.0), 0.3, (1.4, 1, 0.3), 26, 0.8)
    lamp("AREA", (-9, 1, 5), 260, (0.45, 0.3, 1.0), 3, (0, 0, 0))
    lamp("AREA", (9, 1, 5), 260, (1.0, 0.4, 0.2), 3, (0, 0, 0))
    for i in range(9):  # colour washing up the back wall
        x = -8.8 + i * 2.2
        t = abs(x) / 8.8
        lamp("SPOT", (x, -3.6, -0.3), 420, (0.35 + 0.65 * t, 0.3, 1.0 - 0.5 * t), 0.1, (x, -4.0, 5), 70, 0.9)
    r = random.Random(7)
    for _ in range(150):  # a star cloth behind everything
        x, z = r.uniform(-9.5, 9.5), r.uniform(0.3, 7)
        if abs(x) > 4.1 or z > 5.6:
            K.box(x, -3.98, z, 0.025, 0.01, 0.025, K.mat("#dfe6ff", 1, 0, r.choice((2.0, 5.0, 9.0))), 0)
    stage_camera()
    render("arena", W, H, exposure=0.15)
    return {"screen": px(sx, -3.05, sz + sh) + px(sx + sw, -3.05, sz), "walk": [px(-5.6, 1.5, 0), px(-0.9, 1.9, 0)], "big": 1, "desk": 1160, "k": round(W / (36 / LENS * (CAM_Y - 1.9)), 2), "floor": px(0, 3.3, -0.3)[1], "lamps": [px(-6.6 + i * 1.1, -1.2, 5.53) for i in range(13)]}


def kitchen():
    """A young company's kitchen, where everyone fits."""
    K.reset()
    K._mats.clear()
    r = random.Random(5)
    K.box(-10, -2.2, -0.5, 20, 0.15, 8, K.mat("#a8988c", 0.95), 0)
    reds = ("#8f6657", "#876053", "#987062", "#7f594d")
    for row in range(36):  # bricks, where the wall shows
        z = row * 0.17
        for i in range(44):
            x = -9.4 + i * 0.44 + (row % 2) * 0.22
            K.box(x, -2.05, z, 0.42, 0.05, 0.15, K.mat(r.choice(reds), 0.9), 0.008)
    for i in range(34):
        K.box(-9 + i * 0.54, -2, -0.06, 0.53, 9, 0.06, K.mat(("#c89a68", "#c09060", "#d0a473")[i % 3], 0.45), 0.004)
    # the screen: a pale wall panel with a projector's picture
    sx, sz, sw, sh = -2.5, 1.6, 5.0, 2.81
    K.box(sx - 0.1, -1.97, sz - 0.1, sw + 0.2, 0.05, sh + 0.2, K.mat("#f1ede4", 0.7), 0.02)
    K.box(sx, -1.9, sz, sw, 0.02, sh, K.mat("#e6ecff", 1, 0, 0.7), 0)
    # windows on both sides, with the evening outside
    for x in (-6.3, 4.1):
        K.box(x - 0.08, -1.98, 1.42, 2.36, 0.08, 2.16, K.mat("#2f3440", 0.5), 0.02)
        for i in range(2):
            for j in range(2):
                K.box(x + i * 1.12, -1.89, 1.5 + j * 1.02, 1.07, 0.02, 0.97, K.mat(("#ffb36b", "#8fa6e0")[j], 1, 0, 1.5), 0)
    # kitchen units on the left
    for i in range(4):
        K.box(-7.1 + i * 0.85, -1.95, 0, 0.83, 0.75, 0.86, K.mat("#2f7f86", 0.5), 0.015)
        K.box(-6.95 + i * 0.85, -1.19, 0.68, 0.5, 0.03, 0.03, K.mat("#d9c9a0", 0.3, 0.8), 0.01)
    K.box(-7.15, -1.98, 0.86, 3.5, 0.84, 0.07, K.mat("#efe7d6", 0.35), 0.015)
    put(-5.2, -1.85, 0.93, lambda: K.box(0, 0, 0, 0.55, 0.45, 0.55, K.mat("#22262f", 0.3, 0.3), 0.04))
    K.box(-5.1, -1.39, 1.3, 0.35, 0.01, 0.08, K.mat("#7dffd0", 1, 0, 2.5), 0)
    for i, c in enumerate(("#d9553f", "#efb73e", "#f4f1e8", "#3a9d78")):
        K.cyl(-6.7 + i * 0.2, -1.5, 0.93, 0.07, 0.15, K.mat(c, 0.4), bevel=0.01)
    # a long table with pizza, and a cake
    K.box(2.55, -0.9, 0.62, 2.9, 0.95, 0.07, K.mat("#e2b47c", 0.45), 0.02)
    for x in (2.7, 5.2):
        for y in (-0.8, -0.1):
            K.box(x, y, 0, 0.08, 0.08, 0.62, K.mat("#39404d", 0.5), 0.01)
    for i, (x, n) in enumerate(((2.75, 3), (3.5, 2), (4.25, 4))):
        for j in range(n):
            K.box(x, -0.75, 0.69 + j * 0.075, 0.6, 0.6, 0.065, K.mat("#e8d3ae" if j % 2 else "#dcc49a", 0.8), 0.01, 0.05 * (j % 3 - 1))
    K.cyl(5.15, -0.42, 0.69, 0.22, 0.2, K.mat("#f7efe2", 0.5), bevel=0.02)
    K.cyl(5.15, -0.42, 0.89, 0.2, 0.03, K.mat("#d9553f", 0.4), bevel=0.01)
    put(-7.0, 0.3, 0, lambda: K.plant(0))
    put(6.5, -0.2, 0, lambda: K.plant(1))
    put(-4.3, -1.3, 0, K.cooler)
    # bulbs on a string, and lamps
    for i in range(23):
        t = i / 22
        x, z = -7.4 + 14.8 * t, 5.35 - 0.5 * math.sin((t * 4 % 1) * math.pi)
        K.ball(x, -0.6, z, 0.065, K.mat("#ffdf9e", 1, 0, 9.0), seg=12)
        if i:
            K.limb(last, (x, -0.6, z + 0.08), 0.01, K.mat("#22262f"))
        last = (x, -0.6, z + 0.08)
    world((0.6, 0.45, 0.34), 0.45)
    lamp("SPOT", (-2.5, 8, 5.6), 4800, (1.0, 0.85, 0.66), 0.4, (-1.0, 0.5, 0.4), 52, 0.8)
    lamp("SPOT", (4, 8, 5.6), 3800, (1.0, 0.82, 0.6), 0.4, (3.0, -0.5, 0.6), 50, 0.8)
    lamp("AREA", (-6, 2, 5.5), 260, (1.0, 0.7, 0.45), 2.5, (-6, -1.5, 1))
    lamp("AREA", (6, 2, 5.5), 260, (1.0, 0.7, 0.45), 2.5, (6, -1.5, 1))
    stage_camera()
    render("kitchen", W, H, exposure=0.1)
    return {"screen": px(sx, -1.88, sz + sh) + px(sx + sw, -1.88, sz), "walk": [px(-5.4, 0.7, 0), px(-1.2, 1.3, 0)], "k": round(W / (36 / LENS * (CAM_Y - 1.3)), 2), "side": px(6.2, 0.9, 0), "old": 1, "desk": px(2.3, 1.0, 0)[0]}


def atrium():
    """The hall of a large company: daylight, a balcony and a green wall."""
    K.reset()
    K._mats.clear()
    r = random.Random(9)
    white, glass = K.mat("#eef0f2", 0.7), K.mat("#bfe0ee", 0.1, 0, 0.0)
    K.box(-16, -5.2, -0.6, 32, 0.2, 12, K.mat("#e6e9ec", 0.8), 0)
    K.box(-16, -5, -0.45, 32, 24, 0.05, K.mat("#cdd1d4", 0.25), 0)
    for side in (-1, 1):  # tall windows with the sky
        for i in range(3):
            x = side * (6.0 + i * 1.5) - 0.7
            for j in range(4):
                K.box(x, -4.95, -0.3 + j * 1.75, 1.4, 0.03, 1.66, K.mat(("#cfe9f4", "#b4dcf0", "#97cdea", "#7fbde4")[j], 1, 0, 1.25), 0)
        for i in range(260):  # the green walls beside the screen
            x, z = side * r.uniform(4.15, 5.15), r.uniform(0.0, 5.0)
            K.ball(x, -4.3 + r.uniform(-0.08, 0.1), z, r.uniform(0.1, 0.2), K.mat(r.choice(("#3d8a4f", "#4fa35f", "#2f7344", "#6bb56a", "#8cc66d")), 0.8), (1, 0.6, 0.8), seg=10)
        K.box(side * 4.65 - 0.6, -4.7, -0.05, 1.2, 0.35, 5.3, K.mat("#24482f", 0.9), 0.02)
        K.box(side * 5.5 - 0.16, -4.2, -0.4, 0.32, 0.32, 9, white, 0.04)
    # the balcony above, with people's desks out of sight
    K.box(-12, -4.9, 5.55, 24, 2.0, 0.3, white, 0.03)
    K.box(-12, -2.92, 5.55, 24, 0.03, 0.3, K.mat("#ff8a4a", 0.6), 0)
    for i in range(25):
        K.box(-12 + i, -2.95, 5.85, 0.03, 0.03, 0.9, K.mat("#8b949c", 0.3, 0.8), 0)
    K.box(-12, -2.95, 6.72, 24, 0.06, 0.05, K.mat("#8b949c", 0.3, 0.8), 0.01)
    # stage in pale wood with a step
    for i in range(30):
        K.box(-6.3 + i * 0.42, -3.6, -0.3, 0.415, 5.6, 0.3, K.mat(("#dcb582", "#d5ac78", "#e2bd8c")[i % 3], 0.4), 0.004)
    K.box(-6.35, 2.0, -0.3, 12.7, 0.04, 0.31, K.mat("#b98a58", 0.5), 0.01)
    K.box(-7.0, 2.04, -0.42, 14, 0.5, 0.14, K.mat("#cfa371", 0.5), 0.01)
    sx, sz, sw, sh = -3.7, 1.35, 7.4, 3.95
    K.box(sx - 0.12, -4.0, sz - 0.12, sw + 0.24, 0.14, sh + 0.24, K.mat("#1a1e26", 0.3), 0.03)
    K.box(sx, -3.85, sz, sw, 0.02, sh, K.mat("#dfe8ff", 1, 0, 0.8), 0)
    # three steps for the winners
    for i, (x, h) in enumerate(((2.15, 0.34), (3.0, 0.2), (3.85, 0.1))):
        K.box(x, -0.7, 0, 0.84, 0.8, h, K.mat(("#efb73e", "#c9ced6", "#c98a55")[i], 0.35, 0.2), 0.02)
    for x in (-5.7, 5.6):
        put(x, 0.6, 0, lambda: K.plant(0))
    for i, x in enumerate((-4.5, -2.2, 0, 2.2, 4.5)):  # hanging lamps
        z = 5.0 + 0.25 * (i % 2)
        K.limb((x, -1.0, z), (x, -1.0, 8), 0.012, K.mat("#444444"))
        K.ball(x, -1.0, z, 0.2, K.mat("#fff0d2", 1, 0, 3.0))
    world((0.72, 0.84, 0.95), 0.55)
    lamp("SUN", (6, 6, 9), 1.5, (1.0, 0.92, 0.8), 0.1, (0, 0, 0))
    lamp("SPOT", (-3, 9, 7), 3600, (1.0, 0.94, 0.84), 0.5, (-0.6, 0.6, 0.4), 46, 0.8)
    lamp("SPOT", (5, 9, 7), 2600, (1.0, 0.94, 0.84), 0.5, (3, 0, 0.4), 40, 0.8)
    stage_camera()
    render("atrium", W, H, exposure=-0.35)
    return {"screen": px(sx, -3.83, sz + sh) + px(sx + sw, -3.83, sz), "walk": [px(-5.2, 1.0, 0), px(-1.4, 1.5, 0)], "k": round(W / (36 / LENS * (CAM_Y - 1.5)), 2), "side": px(5.8, 0.2, 0), "big": 1, "desk": px(1.2, 1.0, 0)[0], "podium": [px(x, -0.3, h) for x, h in ((2.57, 0.34), (3.42, 0.2), (4.27, 0.1))], "pk": round(W / (36 / LENS * (CAM_Y + 0.3)), 2)}


DOWN_L, DOWN_R = ((-0.045, 0.02, -0.16), (-0.03, 0.08, -0.3)), ((0.045, 0.02, -0.16), (0.03, 0.08, -0.3))
POSES = {  # elbow and hand from the shoulder; the presenter faces us, so their right arm is on the left
    "stand": (((-0.09, 0.03, -0.15), (0.03, 0.17, -0.13)), ((0.09, 0.03, -0.15), (-0.03, 0.17, -0.13))),
    "talk": (((-0.14, 0.05, -0.11), (-0.27, 0.16, -0.02)), ((0.1, 0.03, -0.15), (0.0, 0.17, -0.12))),
"point": (((-0.045, 0.02, -0.16), (-0.03, 0.08, -0.3)), ((0.17, 0.0, 0.03), (0.33, -0.02, 0.15))),
    "cheer": (((-0.14, 0.0, 0.1), (-0.2, 0.02, 0.3)), ((0.14, 0.0, 0.1), (0.2, 0.02, 0.3))),
    "oops": (((-0.16, 0.06, 0.04), (-0.03, 0.17, 0.2)), DOWN_R),
}
PX = 190  # pixels per unit of the people


def shot(name, w, h, low):
    """One layer, cut to what shows, with its anchor at the middle of the feet."""
    sc = bpy.context.scene
    f = os.path.join(bpy.app.tempdir, "shot.png")
    sc.render.resolution_x, sc.render.resolution_y, sc.render.filepath = w, h, f
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(f, check_existing=False)
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    a = a.reshape(h, w, 4)[::-1]
    ys, xs = np.where(a[..., 3] > 0.012)
    if not len(xs):
        return
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    FRAMES[name] = (a[y0:y1, x0:x1].copy(), w / 2 - x0, h + low * PX - y0)


FRAMES = {}


def layers(prefix, pose, phase, arms, back, hair):
    """Everyone is made of white layers that the game tints: skin, shirt, trousers, hair."""
    K.reset()
    K._mats.clear()
    K.cycles(24 if DRAFT else 64)
    L = K.person(pose, phase, arms)
    if back:  # hair down to the neck, which only shows from behind
        for n in ("hair0", "hair2", "hair3", "hair5"):
            L[n].append(K.ball(0, -0.04, 1.03, 0.2, K.mat("#ffffff", 0.75)))
    e = bpy.data.objects.new("e", None)
    bpy.context.scene.collection.objects.link(e)
    for o in [o for o in bpy.data.objects if o is not e and o.parent is None]:
        o.parent = e
    if back:
        e.rotation_euler[2] = math.pi
        lamp("AREA", (-1.6, -2.4, 2.6), 90, (1, 1, 1), 1.2, (0, 0, 0.8))  # the stage lights their edges
        lamp("AREA", (1.8, -2.2, 2.2), 75, (1, 1, 1), 1.0, (0, 0, 0.8))
        world((0.5, 0.52, 0.6), 0.42)
    else:
        lamp("AREA", (-1.8, 3, 3), 105, (1.0, 0.97, 0.93), 1.4, (0, 0, 0.7))
        lamp("AREA", (2.2, -1.6, 2.2), 70, (0.9, 0.94, 1.0), 1, (0, 0, 0.8))
        world((0.9, 0.92, 1.0), 0.45)
    w, h, low = (200, 210, 0.55) if back else (200, 310, -0.04)
    cam = bpy.data.cameras.new("c")
    cam.type, cam.ortho_scale = "ORTHO", max(w, h) / PX
    c = bpy.data.objects.new("c", cam)
    c.location, c.rotation_euler = (0, -8, low + h / PX / 2), (math.pi / 2, 0, 0)
    bpy.context.scene.collection.objects.link(c)
    bpy.context.scene.camera = c
    base = ("skin", "shirt", "pants", "face")
    for layer, obs in L.items():
        if (layer not in base) != hair or (back and layer in ("pants", "face", "beard", "glasses")):
            continue
        for other, more in L.items():
            for o in more:
                o.is_holdout = other != layer
                o.hide_render = not (other == layer or other in base)
        shot(f"{prefix}_{layer}" if hair else f"{prefix}_{layer}_{NAME[0]}", w, h, low)


NAME = [""]


def people():
    """The presenter and the colleagues on stage, and the audience from behind."""
    for n, a in POSES.items():
        NAME[0] = n
        layers("f", "stand", 0, a, False, False)
    NAME[0] = "walk"
    layers("f", "walk", 0.25, None, False, False)
    layers("f", "stand", 0, POSES["stand"], False, True)
    for n, a in (("sit", None), ("up", POSES["cheer"]), ("hand", (POSES["cheer"][0], DOWN_R))):
        NAME[0] = n
        layers("b", "stand", 0, a, True, False)
    layers("b", "stand", 0, None, True, True)


SRC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src", "ui", "art")
meta = {}
for n in which:
    r = globals()[n]()
    if r:
        meta[n] = r
        size = ["-resize", "1600", "900"] if not DRAFT else []
        subprocess.run(["cwebp", "-quiet", "-q", "70", "-m", "6", *size, os.path.join(OUT, n + ".png"), "-o", os.path.join(SRC, f"stage-{n}.webp")], check=True)
if meta:
    f = os.path.join(SRC, "stages.json")
    old = json.load(open(f)) if os.path.exists(f) else {}
    json.dump({**old, **meta}, open(f, "w"), separators=(",", ":"))
if FRAMES:
    K.pack(FRAMES, os.path.join(OUT, "crew.png"), {"scale": PX}, 76, 70)
    for e in ("webp", "json"):
        shutil.copy(os.path.join(OUT, "crew." + e), os.path.join(SRC, "crew." + e))
