"""The title screen: the bedroom where the game starts in January 1996, by night and by day.

  Blender -b --factory-startup -P art/room.py [-- night|day]   writes src/ui/art/room-night.webp and room-day.webp
"""
import math
import os
import subprocess
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
import kit as K  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
which = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["night", "day"]


def at(x, y, z, fn, rot=0.0):
    """Build a prop, then move it to (x, y, z) in the room."""
    before = set(bpy.data.objects)
    fn()
    e = bpy.data.objects.new("at", None)
    bpy.context.scene.collection.objects.link(e)
    for o in set(bpy.data.objects) - before - {e}:
        o.parent = e
    e.location, e.rotation_euler[2] = (x, -y, z), -rot


def lamp(kind, x, y, z, energy, color, size=0.1, aim=None):
    d = bpy.data.lights.new("l", kind)
    d.energy, d.color = energy, color
    if kind == "SUN":
        d.angle = 0.02
    elif kind == "AREA":
        d.size = size
    else:
        d.shadow_soft_size = size
    o = bpy.data.objects.new("l", d)
    o.location = (x, -y, z)
    if aim:
        o.rotation_euler = (Vector((aim[0], -aim[1], aim[2])) - o.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)


def poster(x, z, w, h, bg, shapes):
    K.box(x, 0, z, w, 0.012, h, K.mat(bg, 0.8), 0)
    for i, (a, b, c, d, col) in enumerate(shapes):
        K.box(x + a * w, 0.012, z + b * h, c * w, 0.004 + i * 0.001, d * h, K.mat(col, 0.8), 0)


def scene(night):
    K.reset()
    K._mats.clear()
    gw, gh, wall = 6.4, 5.2, 2.7
    paint, dado = K.mat("#e9dfc9", 0.9), K.mat("#5f9a98", 0.8)
    # floor boards
    for i in range(13):
        K.box(0, i * 0.4, -0.3, gw, 0.394, 0.3, K.mat(["#c08a55", "#b9834f", "#c7925d"][i % 3], 0.5), 0.006)
    # back wall with a window hole, left wall
    wx, ww, z0, z1 = 0.9, 2.0, 0.86, 2.1
    for x, z, w, h in ((-0.22, 0, wx + 0.22, wall), (wx + ww, 0, gw - wx - ww, wall), (wx, 0, ww, z0), (wx, z1, ww, wall - z1)):
        K.box(x, -0.22, z, w, 0.22, h, paint, 0)
    K.box(-0.22, 0, 0, 0.22, gh, wall, paint, 0)
    K.box(0, 0, 0, gw, 0.012, 0.72, dado, 0)
    K.box(0, 0, 0, 0.012, gh, 0.72, dado, 0)
    K.box(0, 0, 0.72, gw, 0.03, 0.05, K.mat("#f6efdf"), 0.008)
    K.box(0, 0, 0.72, 0.03, gh, 0.05, K.mat("#f6efdf"), 0.008)
    at(wx, 0, 0, lambda: K.window("x"))
    # the town, on a panel just behind the window: it must not show above the walls
    import random

    r = random.Random(11)
    n0 = set(bpy.data.objects)
    K.box(wx - 1.2, -1.3, -0.6, ww + 2.4, 0.02, 3.1, K.mat("#142a52" if night else "#a9d4ee", 1, 0, 0.5 if night else 0.75), 0)
    for i in range(9):
        bx, bh = wx - 1.1 + i * 0.5, 0.9 + r.random() * 1.0
        K.box(bx, -1.2, -0.6, 0.44, 0.02, 0.6 + bh, K.mat("#0a142c" if night else "#7fa6bd", 1), 0)
        for z in range(10):
            for q in range(3):
                if r.random() < (0.4 if night else 0.8) and z * 0.2 < bh + 0.35:
                    K.box(bx + 0.06 + q * 0.125, -1.18, -0.45 + z * 0.2, 0.065, 0.01, 0.09, K.mat("#ffcf7a", 1, 0, 2.2) if night else K.mat("#c9e2ee", 1), 0)
    for o in set(bpy.data.objects) - n0:
        o.visible_shadow = False
    # furniture
    desk = (0.95, 0.35)
    at(*desk, 0, lambda: K.desk("kitchen"))
    at(*desk, 0.6, lambda: K.monitor("crt", 0))
    for o in bpy.data.objects:
        if o.name.startswith("SCREEN"):
            o.data.materials[0] = K.mat("#7dffd0" if night else "#9fe8d2", 1, 0, 3.2 if night else 0.9)
    at(desk[0] + 0.8, desk[1] + 1.05, 0, lambda: K.chair("wood"))
    before = set(bpy.data.objects)
    parts = K.person("sit", 0.15)
    tint = {"skin": "#e0ac69", "shirt": "#d9553f", "pants": "#2f3b52", "hair3": "#2b1b12", "face": "#17171f"}
    e = bpy.data.objects.new("me", None)
    bpy.context.scene.collection.objects.link(e)
    for layer, obs in parts.items():
        for o in obs:
            if layer not in tint:
                bpy.data.objects.remove(o)
                continue
            if layer != "face":
                o.data.materials[0] = K.mat(tint[layer], 0.75)
            o.parent = e
    e.location, e.rotation_euler[2] = (desk[0] + 0.8, -(desk[1] + 1.05), 0), math.pi
    at(4.2, 0.15, 0, K.bed)
    at(0.05, 2.5, 0, lambda: K.shelf(1.7, 1.75, "y"))
    at(3.55, 0.45, 0, K.lamp)
    at(1.7, 2.55, 0, lambda: K.rug(3.0, 2.0, "#c65a3a", "#efe0c4"))
    at(5.55, 3.2, 0, K.boxes)
    at(0.5, 4.75, 0, lambda: K.plant(0))
    at(0.42, 0.42, 0, lambda: K.plant(1))
    K.ball(4.9, 4.2, 0.17, 0.17, K.mat("#efb73e", 0.6))
    for i, c in enumerate(("#d9553f", "#2f6f9f", "#efe7d6", "#3a9d78")):  # floppy disks and magazines on the rug
        K.box(2.4 + i * 0.3, 3.1 + (i % 2) * 0.28, 0.03, 0.2, 0.2, 0.012, K.mat(c, 0.6), 0.004, i * 0.5)
    K.box(3.3, 3.6, 0.03, 0.34, 0.44, 0.02, K.mat("#6fd6e0", 0.6), 0.004, 0.4)
    poster(3.35, 1.3, 0.62, 0.86, "#17343a", [(0.12, 0.55, 0.76, 0.32, "#ffb547"), (0.12, 0.3, 0.5, 0.12, "#ff7a45"), (0.12, 0.12, 0.3, 0.08, "#eaf3f1")])
    poster(4.35, 1.55, 0.9, 0.6, "#efe0c4", [(0.1, 0.15, 0.22, 0.4, "#d9553f"), (0.39, 0.15, 0.22, 0.62, "#2f7f86"), (0.68, 0.15, 0.22, 0.8, "#efb73e")])

    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    if night:
        bg.inputs[0].default_value = (0.012, 0.045, 0.06, 1)
        bg.inputs[1].default_value = 1.0
        lamp("SUN", 0, 0, 5, 0.5, (0.45, 0.62, 1.0), aim=(1.6, 3.2, 0))
        lamp("POINT", 3.55, 0.45, 1.32, 70, (1.0, 0.62, 0.3), 0.16)
        lamp("AREA", desk[0] + 0.8, desk[1] + 0.42, 1.0, 16, (0.45, 1.0, 0.8), 0.45, aim=(desk[0] + 0.8, 3, 0.8))
        lamp("AREA", 9, 9, 7, 160, (0.3, 0.5, 0.62), 5, aim=(3, 2, 0))
    else:
        bg.inputs[0].default_value = (0.55, 0.74, 0.76, 1)
        bg.inputs[1].default_value = 0.85
        lamp("SUN", 0, 0, 5, 4.0, (1.0, 0.86, 0.66), aim=(1.9, 3.4, 0))
        lamp("AREA", 9, 9, 8, 520, (1.0, 0.96, 0.9), 6, aim=(3, 2, 0))

    sc = bpy.context.scene
    K.cycles(256)
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    sc.view_settings.exposure = 0.55 if night else 0.3
    sc.render.resolution_x, sc.render.resolution_y = 1920, 1200
    cam = bpy.data.cameras.new("c")
    cam.lens = 58
    cam.shift_x = -0.17  # leave the left side for the menu
    c = bpy.data.objects.new("c", cam)
    c.location = (11.6, -11.9, 7.6)
    c.rotation_euler = (Vector((2.7, -2.0, 0.75)) - c.location).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(c)
    sc.camera = c
    name = "night" if night else "day"
    png = os.path.join(ROOT, f"src/ui/art/room-{name}.png")
    sc.render.filepath = png
    bpy.ops.render.render(write_still=True)
    subprocess.run(["cwebp", "-quiet", "-q", "70", "-m", "6", png, "-o", png.replace(".png", ".webp")], check=True)
    print("ROOM", name)


for n in which:
    scene(n == "night")
