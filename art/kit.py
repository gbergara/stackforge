"""Shared modelling helpers for the Stackforge art (run inside Blender, see art/README.md).

Everything is original and built from primitives. Game axes map to Blender as (x, -y, z), so the isometric
camera shows +x going right-down and +y going left-down, like the office scene in src/ui/officeScene.ts.
"""
import math

import bpy

ELEV = math.radians(30)  # 2:1 isometric (dimetric) ground tiles
SQ = math.sqrt(0.5)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


_mats = {}


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def mat(color, rough=0.6, metal=0.0, emit=0.0, alpha=1.0):
    key = (color, rough, metal, emit, alpha)
    m = _mats.get(key)
    try:
        if m and m.name:
            return m
    except ReferenceError:
        pass
    m = bpy.data.materials.new("m")
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = srgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Alpha"].default_value = alpha
    if emit:
        b.inputs["Emission Color"].default_value = srgb(color)
        b.inputs["Emission Strength"].default_value = emit
    _mats[key] = m
    return m


def _finish(o, m, bevel=0.0, smooth=True):
    o.data.materials.clear()
    o.data.materials.append(m)
    if bevel:
        b = o.modifiers.new("b", "BEVEL")
        b.width = bevel
        b.segments = 3
        b.limit_method = "ANGLE"
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
        w = o.modifiers.new("w", "WEIGHTED_NORMAL")
        w.keep_sharp = False
    return o


def box(x, y, z, w, d, h, m, bevel=0.02, rot=0.0):
    """A box from its game-space corner (x, y, z), size w (x) by d (y) by h (z)."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x + w / 2, -(y + d / 2), z + h / 2))
    o = bpy.context.object
    o.scale = (w, d, h)
    o.rotation_euler[2] = -rot
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _finish(o, m, min(bevel, w / 2.2, d / 2.2, h / 2.2))


def cyl(x, y, z, r, h, m, r2=None, bevel=0.0, verts=28):
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts, radius1=r, radius2=r if r2 is None else r2, depth=h, location=(x, -y, z + h / 2)
    )
    return _finish(bpy.context.object, m, bevel)


def ball(x, y, z, r, m, s=(1, 1, 1), seg=28):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=r, location=(x, -y, z))
    o = bpy.context.object
    o.scale = s
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _finish(o, m)


def limb(a, b, r, m, r2=None):
    """A capsule between two game-space points."""
    from mathutils import Vector

    A, B = Vector((a[0], -a[1], a[2])), Vector((b[0], -b[1], b[2]))
    d = B - A
    bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=r, radius2=r2 or r, depth=max(d.length, 1e-3), location=(A + B) / 2)
    o = bpy.context.object
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = d.to_track_quat("Z", "Y")
    _finish(o, m)
    e1 = ball(a[0], a[1], a[2], r, m, seg=20)
    e2 = ball(b[0], b[1], b[2], r2 or r, m, seg=20)
    return [o, e1, e2]


# ---------- props: each builds around the game-space origin ----------
WOOD, WOOD2, DARK, METAL = "#c98f56", "#8d5f3b", "#262b36", "#b9c0ca"


def desk(kind="wood"):
    h = 0.69 if kind == "stand" else 0.6
    top = {"wood": "#d6a066", "stand": "#e8dcc8", "kitchen": "#a0693f"}[kind]
    box(0, 0, h - 0.06, 1.6, 0.8, 0.06, mat(top, 0.45), 0.02)
    if kind == "kitchen":
        for x in (0.06, 1.46):
            for y in (0.06, 0.66):
                box(x, y, 0, 0.08, 0.08, h - 0.06, mat("#7b4d2c"), 0.015)
    elif kind == "stand":
        for x in (0.16, 1.36):
            box(x, 0.34, 0, 0.1, 0.12, h - 0.06, mat("#d7dce3", 0.35, 0.6), 0.01)
            box(x - 0.02, 0.08, 0, 0.14, 0.64, 0.05, mat("#d7dce3", 0.35, 0.6), 0.01)
    else:
        box(0.05, 0.08, 0, 0.05, 0.64, h - 0.06, mat("#39404d", 0.5), 0.01)
        box(1.1, 0.08, 0.04, 0.42, 0.62, h - 0.12, mat("#ecebe6", 0.5), 0.02)
        for z in (0.1, 0.27, 0.42):
            box(1.13, 0.69, z, 0.36, 0.025, 0.11, mat("#dcdad3", 0.5), 0.01)
            box(1.25, 0.712, z + 0.05, 0.12, 0.02, 0.015, mat("#7b8290", 0.3, 0.8), 0)
    # keyboard, mouse, mug and papers
    box(0.52, 0.5, h, 0.48, 0.16, 0.025, mat("#e6e2d7", 0.6), 0.008)
    for r in range(3):
        box(0.54, 0.515 + r * 0.045, h + 0.022, 0.44, 0.034, 0.012, mat("#c9c4b6", 0.7), 0.004)
    ball(1.13, 0.58, h + 0.015, 0.035, mat("#e6e2d7"), (0.8, 1.3, 0.7))
    cyl(0.22, 0.56, h, 0.045, 0.1, mat("#d9553f", 0.35), bevel=0.008)
    cyl(0.22, 0.56, h + 0.096, 0.036, 0.006, mat("#3b2417", 0.3))
    box(1.24, 0.16, h, 0.2, 0.27, 0.03, mat("#f4f1e8", 0.9), 0.004, 0.2)
    box(1.25, 0.17, h + 0.03, 0.19, 0.25, 0.02, mat("#8fb7cf", 0.8), 0.004, -0.1)


def _screen(x, y, z, w, h, name):
    """The lit face of a monitor, looking at +y. Kept in its own object so it can be rendered as a tintable mask."""
    o = box(x, y, z, w, 0.012, h, mat("#ffffff", 1, 0, 1.0), 0.004)
    o.name = "SCREEN"
    dark = mat("#000000", 1)
    rows = max(4, int(h / 0.05))
    for i in range(1, rows):  # rows of code / cells
        k = (i * 7 + len(name)) % 5
        l = box(x + w * 0.08 + (k % 3) * w * 0.05, y + 0.012, z + h - (i + 0.2) * h / rows, w * (0.3 + 0.1 * k), 0.004, h / rows * 0.36, dark, 0)
        l.name = "LINES"
    return o


def monitor(kind, h=0.6):
    beige, black, silver = mat("#ddd3bb", 0.55), mat("#1c2029", 0.4), mat("#cdd2da", 0.35, 0.5)
    if kind in ("laptop", "laptopw"):
        b = black if kind == "laptop" else mat("#e9ebee", 0.35)
        box(0.52, 0.2, h, 0.56, 0.28, 0.03, b, 0.01)
        box(0.52, 0.17, h + 0.03, 0.56, 0.03, 0.36, b, 0.01)
        _screen(0.55, 0.2, h + 0.06, 0.5, 0.3, kind)
    elif kind == "crt":
        cyl(0.8, 0.22, h, 0.17, 0.05, beige, bevel=0.01)
        box(0.5, 0.16, h + 0.05, 0.6, 0.18, 0.52, beige, 0.04)
        box(0.56, -0.12, h + 0.1, 0.48, 0.3, 0.4, beige, 0.06)
        _screen(0.57, 0.342, h + 0.15, 0.46, 0.35, kind)
        box(0.98, 0.342, h + 0.085, 0.04, 0.012, 0.025, mat("#58c07a", 0.4, 0, 1.5), 0)
        box(0.12, 0.08, h, 0.24, 0.42, 0.5, beige, 0.02)  # the tower on the desk
        box(0.15, 0.5, h + 0.36, 0.18, 0.012, 0.05, mat("#b3a98f"), 0)
        box(0.15, 0.5, h + 0.28, 0.18, 0.012, 0.03, mat("#6f6857"), 0)
    elif kind in ("flat", "flatw"):
        b = black if kind == "flat" else silver
        cyl(0.8, 0.24, h, 0.13, 0.015, b)
        box(0.77, 0.2, h, 0.06, 0.04, 0.18, b, 0.01)
        box(0.42, 0.2, h + 0.15, 0.76, 0.045, 0.46, b, 0.015)
        _screen(0.45, 0.246, h + 0.18, 0.7, 0.4, kind)
    elif kind == "dual":
        for x in (0.1, 0.83):
            cyl(x + 0.33, 0.24, h, 0.11, 0.015, black)
            box(x + 0.3, 0.2, h, 0.06, 0.04, 0.18, black, 0.01)
            box(x, 0.2, h + 0.15, 0.68, 0.045, 0.44, black, 0.015)
            _screen(x + 0.03, 0.246, h + 0.18, 0.62, 0.38, kind + str(x))
    else:
        cyl(0.8, 0.24, h, 0.17, 0.015, black)
        box(0.76, 0.2, h, 0.08, 0.04, 0.18, black, 0.01)
        box(0.17, 0.2, h + 0.15, 1.26, 0.05, 0.52, black, 0.02)
        _screen(0.2, 0.25, h + 0.18, 1.2, 0.46, kind)


def chair(kind, back_only=False):
    """Sits at the origin, facing -y (the desk); we see its back."""
    if kind == "wood":
        m = mat("#a8743f", 0.55)
        if not back_only:
            box(-0.2, -0.22, 0.33, 0.4, 0.4, 0.05, m, 0.015)
            for x in (-0.19, 0.14):
                for y in (-0.2, 0.13):
                    box(x, y, 0, 0.05, 0.05, 0.33, m, 0.01)
        for x in (-0.19, 0.14):
            box(x, 0.15, 0.36, 0.05, 0.045, 0.4, m, 0.01)
        for z in (0.5, 0.64):
            box(-0.17, 0.155, z, 0.34, 0.03, 0.08, m, 0.01)
        return
    ergo = kind == "ergo"
    m, f = mat("#2b3240" if ergo else "#3f6e86", 0.85), mat("#20242d", 0.4)
    if not back_only:
        for i in range(5):
            a = i * 2 * math.pi / 5 + 0.3
            limb((0, 0, 0.07), (0.24 * math.cos(a), 0.24 * math.sin(a), 0.045), 0.022, f)
            ball(0.24 * math.cos(a), 0.24 * math.sin(a), 0.03, 0.03, f)
        cyl(0, 0, 0.07, 0.03, 0.26, mat(METAL, 0.3, 0.9))
        box(-0.22, -0.24, 0.32, 0.44, 0.44, 0.08, m, 0.035)
        for x in (-0.26, 0.21):
            box(x, -0.1, 0.52, 0.05, 0.24, 0.03, f, 0.012)
            box(x + 0.01, 0.02, 0.36, 0.03, 0.04, 0.17, f, 0.01)
    box(-0.03, 0.17, 0.34, 0.06, 0.04, 0.24, f, 0.01)
    box(-0.2, 0.17, 0.5, 0.4, 0.07, 0.42 if ergo else 0.32, m, 0.035)
    if ergo:
        box(-0.12, 0.18, 0.97, 0.24, 0.06, 0.12, m, 0.03)
        box(-0.02, 0.2, 0.88, 0.04, 0.03, 0.14, f, 0.008)


def plant(kind=0):
    import random

    r = random.Random(kind + 5)
    pot = mat(["#c8693f", "#e9e4d8", "#4b7f8c"][kind], 0.6)
    cyl(0, 0, 0, 0.15, 0.3, pot, 0.2, 0.012)
    cyl(0, 0, 0.28, 0.17, 0.02, mat("#3a2a1e", 1))
    greens = ["#2f7d4b", "#3f9a5c", "#5cb873"]
    if kind == 0:  # broad leaves
        for i in range(13):
            a, t = i * 2.4, 0.28 + 0.5 * r.random()
            x, y, z = math.cos(a) * 0.24 * t * 1.6, math.sin(a) * 0.24 * t * 1.6, 0.36 + t
            limb((0, 0, 0.28), (x, y, z), 0.01, mat("#3a6b3f"))
            o = ball(x * 1.25, y * 1.25, z, 0.13, mat(greens[i % 3], 0.5), (1.15, 0.72, 0.16))
            o.rotation_euler = (r.uniform(-0.5, 0.5), 0.5, -a)
    elif kind == 1:  # snake plant
        for i in range(12):
            a = i * 2.4
            x, y, h = math.cos(a) * 0.09, math.sin(a) * 0.09, 0.5 + 0.4 * r.random()
            limb((x * 0.6, y * 0.6, 0.28), (x * 1.9, y * 1.9, 0.3 + h), 0.042, mat(greens[i % 3], 0.5), 0.008)
    else:  # small tree
        limb((0, 0, 0.28), (0.02, 0, 0.9), 0.028, mat("#7a5636"), 0.02)
        for i in range(9):
            a = i * 2.4
            q = 0.17 * (0.4 + 0.6 * r.random())
            ball(math.cos(a) * q, math.sin(a) * q, 0.98 + 0.3 * r.random(), 0.15, mat(greens[i % 3], 0.8), seg=14)


BOOKS = ["#d9553f", "#2f6f9f", "#3a9d78", "#efb73e", "#7a62c9", "#efe7d6", "#1f4e5a"]


def shelf(w=2.2, h=1.75, along="x"):
    """A bookcase against the back wall (along x) or the left wall (along y)."""
    import random

    r = random.Random(3)
    m = mat("#a9713f", 0.55)
    B = (lambda x, y, z, a, b, c, mm, bv=0.01: box(x, y, z, a, b, c, mm, bv)) if along == "x" else (
        lambda x, y, z, a, b, c, mm, bv=0.01: box(y, x, z, b, a, c, mm, bv)
    )
    d = 0.36
    B(0.01, 0, 0.002, w - 0.02, 0.03, h - 0.006, m)
    for x in (0, w - 0.04):
        B(x, 0, 0, 0.04, d, h, m)
    n = 4
    for i in range(n + 1):
        B(0.035, 0.005, i * (h - 0.04) / n + 0.001, w - 0.07, d - 0.012, 0.038, m)
    for i in range(n):
        x, z = 0.07, i * (h - 0.04) / n + 0.04
        while x < w - 0.14:
            if r.random() < 0.1:
                x += 0.14
                continue
            t, bh = 0.045 + r.random() * 0.04, 0.22 + r.random() * 0.12
            B(x, 0.05, z, t, 0.24, bh, mat(r.choice(BOOKS), 0.75), 0.004)
            x += t + 0.004


def bed():
    box(0, 0, 0, 1.9, 2.2, 0.22, mat("#9c6b41", 0.55), 0.03)
    box(0, -0.02, 0, 1.9, 0.1, 0.75, mat("#9c6b41", 0.55), 0.03)
    box(0.06, 0.08, 0.2, 1.78, 2.06, 0.2, mat("#f3efe6", 0.9), 0.07)
    box(0.03, 0.8, 0.24, 1.84, 1.38, 0.2, mat("#2f7f86", 0.95), 0.08)
    box(0.03, 0.66, 0.27, 1.84, 0.3, 0.2, mat("#f2b84b", 0.95), 0.07)
    for x in (0.16, 1.0):
        box(x, 0.16, 0.38, 0.72, 0.4, 0.15, mat("#ffffff", 0.95), 0.07)


def counter(w=1.9, d=0.7, h=0.8):
    box(0, 0, 0, w, d, h - 0.06, mat("#2f6b70", 0.55), 0.02)
    box(-0.03, -0.02, h - 0.06, w + 0.06, d + 0.05, 0.06, mat("#efe6d3", 0.35), 0.015)
    n = max(2, round(w / 0.6))
    for i in range(n):
        box(0.04 + i * w / n, d, 0.08, w / n - 0.08, 0.02, h - 0.22, mat("#387b81", 0.55), 0.008)
        box(0.1 + i * w / n, d + 0.02, h - 0.24, 0.16, 0.02, 0.02, mat("#e9c877", 0.3, 0.9), 0)


def coffee(big=False):
    if big:
        s = mat("#d3d8de", 0.22, 0.85)
        box(0, 0, 0.06, 0.8, 0.42, 0.36, s, 0.05)
        box(0, 0.34, 0.0, 0.8, 0.16, 0.06, mat("#2a2e37", 0.4), 0.01)
        for x in (0.2, 0.5):
            cyl(x + 0.05, 0.44, 0.18, 0.035, 0.05, mat("#2a2e37", 0.3))
            box(x + 0.03, 0.46, 0.19, 0.04, 0.16, 0.03, mat("#6b3f22", 0.5), 0.01)
        for i in range(5):
            cyl(0.12 + i * 0.14, 0.18, 0.42, 0.045, 0.07, mat("#f6f3ea", 0.4), 0.055)
        box(0.3, 0.42, 0.3, 0.2, 0.015, 0.05, mat("#d9553f", 0.4), 0.004)
    else:
        b = mat("#22262f", 0.4)
        box(0, 0, 0, 0.3, 0.36, 0.05, b, 0.01)
        box(0, 0, 0, 0.3, 0.13, 0.42, b, 0.02)
        box(0, 0, 0.32, 0.3, 0.34, 0.12, b, 0.02)
        cyl(0.15, 0.23, 0.06, 0.09, 0.18, mat("#5a3620", 0.15), 0.075)


def rack():
    b = mat("#1b202b", 0.45)
    box(0, 0, 0, 0.7, 0.7, 2.1, b, 0.02)
    for i in range(12):
        box(0.05, 0.7, 0.1 + i * 0.16, 0.6, 0.02, 0.13, mat("#2c3444" if i % 3 else "#3c4760", 0.4, 0.3), 0.004)
        box(0.7, 0.06, 0.1 + i * 0.16, 0.012, 0.58, 0.1, mat("#232936", 0.5), 0.002)


def foosball():
    box(0, 0, 0.42, 1.8, 1.0, 0.24, mat("#8d5a34", 0.45), 0.03)
    box(0.09, 0.09, 0.64, 1.62, 0.82, 0.03, mat("#3c9c5f", 0.8), 0)
    for x in (0.06, 1.62):
        for y in (0.06, 0.82):
            box(x, y, 0, 0.12, 0.12, 0.42, mat("#5d3b22", 0.5), 0.02)
    for i in range(6):
        x = 0.28 + i * 0.25
        limb((x, -0.14, 0.76), (x, 1.16, 0.76), 0.012, mat(METAL, 0.25, 0.9))
        ball(x, 1.18, 0.76, 0.035, mat("#20242d"))
        for j in range(3):
            box(x - 0.03, 0.24 + j * 0.24, 0.67, 0.06, 0.05, 0.16, mat("#d9553f" if i % 2 else "#2f6f9f", 0.5), 0.015)


def games():
    box(0, 0, 0, 1.8, 0.42, 0.36, mat("#efe6d3", 0.5), 0.03)
    box(0.35, 0.12, 0.42, 1.1, 0.06, 0.62, mat("#1c2029", 0.35), 0.02)
    box(0.4, 0.18, 0.47, 1.0, 0.01, 0.52, mat("#4fb3c4", 0.4, 0, 0.8), 0)
    box(0.86, 0.12, 0.36, 0.1, 0.08, 0.08, mat("#1c2029", 0.35), 0)
    box(0.06, 0.08, 0.36, 0.24, 0.26, 0.07, mat("#20242d", 0.4), 0.01)
    for x, c in ((0.45, "#d9553f"), (1.15, "#efb73e")):
        ball(x, 0.95, 0.16, 0.3, mat(c, 0.95), (1, 1, 0.55))


def booth():
    g, f = mat("#9fdbe3", 0.1, 0, 0, 0.28), mat("#e8dcc8", 0.5)
    box(0, 0, 0, 1.15, 0.9, 0.06, f, 0.02)
    box(0, 0, 1.6, 1.15, 0.9, 0.08, f, 0.03)
    box(0, 0, 0.06, 1.15, 0.05, 1.54, mat("#d9553f", 0.8), 0.01)
    box(0, 0, 0.06, 0.05, 0.9, 1.54, mat("#d9553f", 0.8), 0.01)
    box(1.1, 0.02, 0.06, 0.03, 0.86, 1.54, g, 0)
    box(0.05, 0.86, 0.06, 1.05, 0.03, 1.54, g, 0)
    box(0.15, 0.08, 0.7, 0.8, 0.3, 0.05, mat("#d6a066"), 0.01)
    cyl(0.55, 0.5, 0.06, 0.15, 0.36, mat("#2b3240", 0.7), bevel=0.02)


def meeting():
    m = mat("#d6a066", 0.4)
    box(0, 0, 0.5, 2.4, 2.6, 0.08, m, 0.04)
    for x in (0.4, 1.8):
        box(x, 0.5, 0, 0.16, 1.6, 0.5, mat("#39404d", 0.5), 0.02)
    box(0.9, 0.9, 0.58, 0.34, 0.26, 0.02, mat("#f4f1e8", 0.9), 0.004, 0.3)
    box(1.4, 1.5, 0.58, 0.3, 0.24, 0.02, mat("#f4f1e8", 0.9), 0.004, -0.3)
    cyl(1.1, 1.6, 0.58, 0.05, 0.1, mat("#2f7f86", 0.4))


def stool():
    cyl(0, 0, 0, 0.17, 0.02, mat("#39404d", 0.4))
    cyl(0, 0, 0.02, 0.025, 0.32, mat(METAL, 0.3, 0.9))
    cyl(0, 0, 0.33, 0.19, 0.07, mat("#2f7f86", 0.85), bevel=0.025)


def sofa():
    m, c = mat("#c65a3a", 0.95), mat("#d5694a", 0.95)
    box(0.03, 0.03, 0.1, 1.94, 0.74, 0.22, m, 0.05)
    box(0.02, 0.0, 0.11, 1.96, 0.24, 0.7, m, 0.08)
    for x in (0, 1.8):
        box(x, 0.01, 0.09, 0.2, 0.8, 0.45, m, 0.07)
    for x in (0.21, 1.01):
        box(x, 0.22, 0.3, 0.78, 0.58, 0.16, c, 0.06)
    box(0.3, 0.24, 0.45, 0.4, 0.14, 0.34, mat("#efb73e", 0.95), 0.06)
    for x in (0.08, 1.84):
        for y in (0.06, 0.66):
            cyl(x + 0.04, y + 0.04, 0, 0.03, 0.1, mat("#5d3b22"))


def cooler():
    box(0, 0, 0, 0.4, 0.4, 0.95, mat("#eef0f2", 0.4), 0.03)
    cyl(0.2, 0.2, 0.95, 0.15, 0.42, mat("#6fc3dd", 0.15, 0, 0, 0.7), bevel=0.04)
    box(0.1, 0.4, 0.62, 0.2, 0.03, 0.12, mat("#3b4350", 0.5), 0.01)


def lamp():
    cyl(0, 0, 0, 0.17, 0.03, mat("#20242d", 0.4), bevel=0.008)
    cyl(0, 0, 0.03, 0.014, 1.35, mat("#20242d", 0.4))
    cyl(0, 0, 1.28, 0.22, 0.28, mat("#fff0cf", 0.8, 0, 0.5), 0.14)


def rug(w, d, c1, c2):
    box(0, 0, 0, w, d, 0.02, mat(c1, 1), 0.01)
    box(0.14, 0.14, 0.004, w - 0.28, d - 0.28, 0.02, mat(c2, 1), 0.01)
    box(0.24, 0.24, 0.008, w - 0.48, d - 0.48, 0.02, mat(c1, 1), 0.01)


def window(along="x", w=2.0):
    """Frame only: the sky is drawn by the game behind it. On the wall plane y = 0 (x wall) or x = 0 (y wall)."""
    z0, z1 = 0.82, 2.14
    m, s = mat("#f7f3ea", 0.5), mat("#d9d0be", 0.6)
    B = (lambda a, z, l, h, d, mm: box(a, -0.02, z, l, d, h, mm, 0.012)) if along == "x" else (
        lambda a, z, l, h, d, mm: box(-0.02, a, z, d, l, h, mm, 0.012)
    )
    B(0, z0, 0.07, z1 - z0, 0.08, m)
    B(w - 0.07, z0, 0.07, z1 - z0, 0.08, m)
    B(0.06, z1 - 0.072, w - 0.12, 0.07, 0.076, m)
    B(0.06, z0 + 0.002, w - 0.12, 0.07, 0.076, m)
    B(w / 2 - 0.025, z0, 0.05, z1 - z0, 0.05, m)
    B(0.05, z0 + (z1 - z0) * 0.66, w - 0.1, 0.04, 0.04, m)
    B(-0.08, z0 - 0.05, w + 0.16, 0.06, 0.17, s)


def whiteboard():
    box(0, -0.01, 0.85, 3.0, 0.05, 1.2, mat("#aeb6c1", 0.4, 0.5), 0.015)
    box(0.06, 0.04, 0.91, 2.88, 0.01, 1.08, mat("#fbfcfc", 0.3), 0)
    ink = [mat("#2f6f9f"), mat("#d9553f"), mat("#3a9d78")]
    for i, (x, z, w, h) in enumerate([(0.3, 1.55, 0.5, 0.28), (1.1, 1.55, 0.5, 0.28), (0.7, 1.05, 0.5, 0.28)]):
        for a, b, c, d in ((x, z, w, 0.02), (x, z + h, w, 0.02), (x, z, 0.02, h), (x + w, z, 0.02, h)):
            box(a, 0.05, b, c, 0.006, d, ink[i], 0)
    box(0.8, 0.05, 1.69, 0.3, 0.006, 0.02, mat("#262b36"), 0)
    for i in range(5):
        box(1.9, 0.05, 1.75 - i * 0.14, 0.75 - 0.12 * (i % 3), 0.006, 0.025, ink[i % 3], 0)
    box(0.2, 0.04, 0.83, 2.6, 0.08, 0.03, mat("#aeb6c1", 0.4, 0.5), 0.005)


def ac():
    box(0, 0, 1.95, 1.4, 0.28, 0.36, mat("#f7f8f8", 0.4), 0.05)
    box(0.08, 0.27, 1.98, 1.24, 0.02, 0.06, mat("#7f8894", 0.6), 0)
    box(1.2, 0.28, 2.18, 0.05, 0.01, 0.03, mat("#58c07a", 0.4, 0, 2), 0)


def greenwall():
    import random

    r = random.Random(9)
    box(0, 0, 0.25, 2.6, 0.08, 2.0, mat("#5b4430", 0.9), 0.02)
    for i in range(230):
        x, z = 0.08 + r.random() * 2.44, 0.34 + r.random() * 1.84
        o = ball(x, 0.1 + r.random() * 0.07, z, 0.09 + r.random() * 0.05, mat(r.choice(["#2f7d4b", "#3f9a5c", "#6cc07f", "#9ccf6b"]), 0.7), (1, 0.35, 0.75), 12)
        o.rotation_euler = (r.uniform(-0.8, 0.8), r.uniform(-0.8, 0.8), r.uniform(-1, 1))


def boxes():
    box(0, 0, 0, 0.5, 0.42, 0.36, mat("#c99a62", 0.9), 0.012)
    box(0.2, -0.002, 0.0, 0.08, 0.425, 0.363, mat("#e4c79a", 0.6), 0)
    box(0.06, 0.05, 0.36, 0.36, 0.32, 0.26, mat("#d6aa74", 0.9), 0.012, 0.25)


# ---------- people: white parts that the game tints ----------
def person(pose, phase=0.0, arms=None):
    """Faces +y at the origin. Returns {layer: [objects]}. pose: walk | stand | sit. arms: (elbow, hand) from the
    shoulder, for the left and the right arm."""
    W = mat("#ffffff", 0.75)
    L = {k: [] for k in ("skin", "shirt", "pants", "hair0", "hair1", "hair2", "hair3", "hair5", "beard", "face", "glasses")}
    sw = math.sin(phase * 2 * math.pi)
    sit = pose == "sit"
    hip = 0.42 if sit else 0.44 + (0.018 * abs(sw) if pose == "walk" else 0)
    sh = hip + 0.36
    hz = sh + 0.27
    k = 0.17 * sw if pose == "walk" else 0
    shoe = mat("#8c8c8c", 0.6)
    # legs
    for sx, q in ((-0.085, k), (0.085, -k)):
        if sit:
            L["pants"] += limb((sx, 0.02, hip), (sx * 1.2, 0.34, hip - 0.01), 0.08, W, 0.07)
            L["pants"] += limb((sx * 1.2, 0.34, hip), (sx * 1.2, 0.33, 0.1), 0.065, W, 0.055)
            L["pants"].append(ball(sx * 1.2, 0.38, 0.05, 0.075, shoe, (0.85, 1.4, 0.65)))
        else:
            lift = max(0, -q if sw * sx > 0 else q) * 0.35
            kn = (sx, q * 0.45 + 0.03, hip * 0.52)
            L["pants"] += limb((sx, 0, hip), kn, 0.085, W, 0.07)
            L["pants"] += limb(kn, (sx, q, 0.1 + lift), 0.07, W, 0.055)
            L["pants"].append(ball(sx, q + 0.045, 0.055 + lift, 0.08, shoe, (0.85, 1.45, 0.65)))
    # torso
    L["shirt"].append(ball(0, 0, hip + 0.04, 0.165, W, (1.0, 0.82, 0.8)))
    L["shirt"].append(cyl(0, 0, hip + 0.02, 0.165, 0.27, W, 0.15))
    L["shirt"][-1].scale = (1, 0.82, 1)
    L["shirt"].append(ball(0, 0, hip + 0.29, 0.155, W, (1.12, 0.82, 0.62)))
    # arms
    for sx, q in ((-1, -k), (1, k)):
        s0 = (sx * 0.17, 0, sh - 0.06)
        if sit:
            t = 0.02 * math.sin(phase * 2 * math.pi + (0 if sx < 0 else math.pi))
            el, ha = (sx * 0.23, 0.13, sh - 0.23), (sx * 0.12, 0.36, sh - 0.2 + t)
        else:
            el, ha = (sx * 0.215, q * 0.45 - 0.01, sh - 0.2), (sx * 0.2, q * 1.0 + 0.05, sh - 0.35)
        if arms:
            el, ha = (tuple(s0[i] + v[i] for i in range(3)) for v in arms[0 if sx < 0 else 1])
        L["shirt"] += limb(s0, el, 0.062, W, 0.055)
        mid = tuple(el[i] + (ha[i] - el[i]) * 0.55 for i in range(3))
        L["shirt"] += limb(el, mid, 0.055, W, 0.052)
        L["skin"] += limb(mid, ha, 0.04, W, 0.045)
    # head
    L["skin"].append(cyl(0, 0, sh - 0.02, 0.06, 0.1, W))
    r = 0.205
    L["skin"].append(ball(0, 0, hz, r, W, (1, 0.95, 1.02)))
    for sx in (-1, 1):
        L["skin"].append(ball(sx * r * 0.98, 0, hz - 0.02, 0.042, W, (0.6, 1, 1.1)))
    L["skin"].append(ball(0, r * 0.95, hz - 0.03, 0.028, W))
    ink = mat("#17171f", 0.3)
    for sx in (-1, 1):
        L["face"].append(ball(sx * 0.075, r * 0.88, hz + 0.01, 0.026, ink, (0.8, 0.5, 1.2)))
    for i in range(5):
        a = (i - 2) * 0.3
        L["face"].append(ball(math.sin(a) * 0.07, r * 0.86, hz - 0.075 - math.cos(a) * 0.028 + 0.02, 0.0095, ink))
    # hair: caps cut from a slightly larger skull, open at the face
    def cap(rad, y=-0.02, z=0.02, cut=0.45, s=(1, 1, 1)):
        o = ball(0, y, hz + z, rad, W, s)
        import bmesh

        bm = bmesh.new()
        bm.from_mesh(o.data)
        # drop what covers the face and the neck: keep verts above a plane that rises towards the front
        dead = [v for v in bm.verts if v.co.z < -rad * cut + max(0, -v.co.y) * 1.25]
        bmesh.ops.delete(bm, geom=dead, context="VERTS")
        bm.to_mesh(o.data)
        bm.free()
        so = o.modifiers.new("s", "SOLIDIFY")
        so.thickness = 0.03
        return o

    L["hair0"].append(cap(0.226))
    L["hair1"].append(cap(0.23, cut=0.6))
    L["hair1"].append(ball(0, -0.1, hz - 0.12, 0.19, W, (1.08, 0.62, 1.15)))
    for sx in (-1, 1):
        L["hair1"].append(ball(sx * 0.185, 0.0, hz - 0.12, 0.07, W, (0.7, 1.0, 1.9)))
    L["hair2"].append(cap(0.226))
    L["hair2"].append(ball(0, -0.07, hz + 0.25, 0.095, W))
    import random

    rr = random.Random(4)
    L["hair3"].append(cap(0.222))
    for i in range(34):
        a, e = i * 2.4, 0.15 + 0.85 * (i / 34)
        x, y, z = math.cos(a) * math.cos(e * 1.5), math.sin(a) * math.cos(e * 1.5), math.sin(e * 1.5)
        if y > 0.45 and z < 0.62:
            continue
        L["hair3"].append(ball(x * 0.22, y * 0.21 - 0.02, hz + 0.03 + z * 0.21, 0.07 + 0.015 * rr.random(), W, seg=14))
    L["hair5"].append(cap(0.224))
    for i in range(9):
        a = (i - 4) * 0.34
        L["hair5"].extend(
            limb((math.sin(a) * 0.15, 0.03, hz + 0.17 + 0.03 * math.cos(a)), (math.sin(a) * 0.23, 0.1 + 0.03 * (i % 2), hz + 0.31 * math.cos(a * 0.8) + 0.02 * (i % 2)), 0.05, W, 0.012)
        )
    b = ball(0, 0.03, hz - 0.075, 0.185, W, (1.03, 1.0, 0.8))
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(b.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > -0.025 or v.co.y > 0.05], context="VERTS")
    bm.to_mesh(b.data)
    bm.free()
    b.modifiers.new("s", "SOLIDIFY").thickness = 0.03
    L["beard"].append(b)
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.052, minor_radius=0.009, location=(sx * 0.076, -(r * 0.97), hz + 0.008), rotation=(math.pi / 2, 0, 0), major_segments=24, minor_segments=8)
        L["glasses"].append(_finish(bpy.context.object, ink))
    L["glasses"].append(box(-0.026, r * 0.97, hz + 0.004, 0.052, 0.01, 0.012, ink, 0))
    return L


# ---------- camera and light ----------
def iso_camera(res, px, center=(0, 0)):
    """Orthographic 2:1 camera. px = pixels per unit; center = screen offset (px) of the game origin from the middle."""
    cam = bpy.data.cameras.new("c")
    cam.type = "ORTHO"
    o = bpy.data.objects.new("c", cam)
    bpy.context.scene.collection.objects.link(o)
    D = 30
    o.location = (D * math.cos(ELEV) * SQ, -D * math.cos(ELEV) * SQ, D * math.sin(ELEV))
    o.rotation_euler = (math.pi / 2 - ELEV, 0, math.pi / 4)
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = res
    big = max(res)
    cam.ortho_scale = big / px
    cam.shift_x = -center[0] / big
    cam.shift_y = center[1] / big
    cam.clip_end = 100
    sc.camera = o
    return o


def cycles(samples, denoise=True):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    try:
        p = bpy.context.preferences.addons["cycles"].preferences
        p.compute_device_type = "METAL"
        p.get_devices()
        for d in p.devices:
            d.use = True
        sc.cycles.device = "GPU"
    except Exception as e:  # noqa: BLE001 - fall back to the CPU
        print("CPU:", e)
    sc.cycles.samples = samples
    sc.cycles.use_denoising = denoise
    sc.render.film_transparent = True
    sc.view_settings.view_transform = "Standard"
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"


def studio(sun=2.6, sky=0.75):
    """Key light from the left (+y side), soft sky fill: tops brightest, right faces darkest."""
    from mathutils import Vector

    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.86, 0.92, 1.0, 1)
    bg.inputs[1].default_value = sky
    s = bpy.data.lights.new("s", "SUN")
    s.energy = sun
    s.angle = 0.25
    s.color = (1.0, 0.95, 0.87)
    o = bpy.data.objects.new("s", s)
    o.rotation_euler = Vector((0.35, 0.8, -1.35)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)


# ---------- sprite sheets ----------
def pack(frames, dst, extra, quality=80, alpha=75):
    """Writes {name: (pixels, anchor x, anchor y)} as one sheet, shelves by height: a PNG, its WebP and its JSON."""
    import json
    import os
    import subprocess

    import numpy as np

    items = sorted(frames.items(), key=lambda kv: -kv[1][0].shape[0])
    W = 2048
    x = y = row = 0
    meta = {}
    for n, (a, ax, ay) in items:
        h, w = a.shape[:2]
        if x + w + 2 > W:
            x, y, row = 0, y + row + 2, 0
        meta[n] = [int(x), int(y), int(w), int(h), round(float(ax), 1), round(float(ay), 1)]
        x += w + 2
        row = max(row, h)
    H = y + row
    sheet = np.zeros((H, W, 4), np.float32)
    for n, (a, _, _) in items:
        px, py, w, h = meta[n][:4]
        sheet[py : py + h, px : px + w] = a
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    img = bpy.data.images.new("sheet", W, H, alpha=True)
    img.pixels.foreach_set(sheet[::-1].ravel())
    img.filepath_raw = dst
    img.file_format = "PNG"
    img.save()
    json.dump({**extra, "w": W, "h": H, "f": meta}, open(dst.replace(".png", ".json"), "w"), separators=(",", ":"))
    webp = dst.replace(".png", ".webp")
    subprocess.run(["cwebp", "-quiet", "-q", str(quality), "-alpha_q", str(alpha), "-m", "6", dst, "-o", webp], check=True)
    print("ATLAS", dst, W, H, len(meta))
