"""Export the Game Boys to public/dmg.glb and public/gbc.glb for components/Handheld.js, as scripts/export_ds.py does the DS.

The sources are downloaded models (CC BY 4.0), not kept in the repo:
- dmg: "GameBoy DMG-01" by Let's Do 3D (Sketchfab), a Blender file;
- gbc: "Game Boy Color Model" by BPoole (Sketchfab), a glTF file.

    blender -b --disable-autoexec "Skectfab gameboy.blend" --python scripts/export_gb.py -- dmg public/dmg.glb
    blender -b --factory-startup --python scripts/export_gb.py -- gbc public/gbc.glb game_boy_color_model.glb

(--disable-autoexec: the file comes from the internet, its scripts don't run.)

What it does, for both:
- keeps the console's parts and gives them the names Handheld.js looks up, all children of `base` (no parent-inverse
  matrices): `dpad`, `btn_a`, `btn_b`, `btn_start`, `btn_select` (origin at each part's centre, pressed along -y), `power`,
  `volume` (and `contrast` on the DMG), `screen` (a quad over the LCD's visible area, 10:9, facing +y), and two empties:
  `slot` (the middle of the cartridge slot's mouth, at a cartridge's mid-thickness) and `sticker` (on the front, where
  the maker's wordmark or emblem was: it's gone, a sticker goes there);
- lays it as ds.glb is: on its back, front towards +y (glTF), its top edge (the slot) towards -z, centred on its bounding
  box, at the DS's scale (0.031515 units a mm, ds.glb's card being 33 mm) after the real console's width;
- drops every texture, decal and wordmark: the materials are flat, named as Handheld rebuilds them (`Material` the shell,
  `bezel` the screen's surround, `screen` the LCD, `lights` the LED, `print` and `print_red` printing kept as geometry
  (the DMG lens' stripes, the GBC's speaker holes), `dpad`, `button` A and B, `rubber` Start and Select, `switch` the
  power switch, `dark` black plastic in ports and wheels, `metal` screws and contacts), each already its real colour;
- dmg: the cartridge goes out as a top-level `cart` node (materials `cart`, `label`), lying on its back as the console
  does (label towards +y, contacts towards +z), its label's UVs 0..1 over the label (glTF's: 0,0 at its top left);
- gbc: the battery cover closed (the source has it open), the batteries' metal, the charger plug and its own cartridge
  gone, the speaker's holes (printed in its texture) back as flat dark dots, its LED (an emissive texel) a flat disc.

As exported (glTF units, y up; `slot`, `sticker` and every part a child of `base`, at the identity):
- dmg 2.84 x 1.04 x 4.69 (90 x 33 x 149 mm; the power switch stands 0.045 over the top edge). `power` (on the top
  edge, left) rests ON, at the right (inner) end of its slot; OFF is 0.158 (5 mm) along -x. `slot` (-0.014, -0.325,
  -2.323); the cartridge sits with its middle at slot + (0, 0, 1.0835), turned half round z (quaternion 0, 0, 1, 0: its
  label to the back). `cart` 1.86 x 0.225 x 2.13, the label 1.364 x 1.219 on its +y face. `sticker` (-0.449, 0.472,
  0.048), where the wordmark was: flat and clear 0.13 above it (the lens at 0.155) and 0.31 below across the front
  (x -0.91..+1.56 from it), 0.41 below for x -0.91..+0.32 (then the d-pad's and the buttons' wells). `contrast` (left)
  and `volume` (right) are the wheels.
- gbc 2.46 x 0.90 x 4.14 (78 x 28.5 x 131 mm). `power` (on the right side, the real one's place) rests ON, at the top
  end of its slot; OFF is 0.126 (4 mm) along +z (down). `slot` (0, -0.137, -2.069); its own cartridge's top sat 0.010
  under the mouth (a DMG cartridge: its middle at slot + (0, 0, 1.077), the same turn). `sticker` (0, 0.419, 0.237),
  where the emblem was (18 x 4.6 mm): flat and clear 0.19 above it (the bezel) and 0.38 below for x +-0.41 from it, 0.53
  below for x +-0.27 (then the d-pad and the buttons).

Ambient occlusion is baked as in export_ds.py (Cycles, one 512x512 WebP, a UV set of its own as TEXCOORD_0 wired as each
material's occlusion), with no lid: R, G and B all hold the same factor, so Handheld's mix by the lid's angle gives it at
any angle. `screen` takes a white texel; the cartridge has none (its only UVs are the label's). The cartridge is out of
the slot while it bakes, so the slot is shaded empty.
Normals aren't exported: Handheld rebuilds them (area-weighted, after mergeVertices). No other UVs are kept, so that
merge welds every corner of a material's primitive. The gbc looks right so; the dmg's hard edges don't (the source
shades them by angle): its base and its cartridge want crease() (Handheld's, 50 degrees) on every primitive.

gltfpack: the same pinned version and options as export_ds.py (see there).
"""
import os
import subprocess
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
mode, out = args[0], args[1]
MM = 0.031515   # units a mm: ds.glb's game card is 1.04 units for 33 mm

COLOURS = {   # linear RGB, the real consoles'; Handheld recolours most of them
    'Material': (0.64, 0.6, 0.56), 'bezel': (0.16, 0.15, 0.16), 'print': (0.04, 0.03, 0.14), 'print_red': (0.22, 0.04, 0.11),
    'screen': (0.25, 0.26, 0.14), 'lights': (0.8, 0, 0.003), 'dpad': (0.045, 0.044, 0.041), 'button': (0.32, 0.005, 0.1),
    'rubber': (0.32, 0.28, 0.29), 'switch': (0.29, 0.29, 0.29), 'dark': (0.03, 0.03, 0.03), 'metal': (0.6, 0.6, 0.6),
    'cart': (0.25, 0.23, 0.29), 'label': (0.9, 0.9, 0.9),
}
if mode == 'gbc':
    COLOURS.update({'bezel': (0.01, 0.01, 0.012), 'screen': (0.02, 0.025, 0.02), 'dpad': (0.09, 0.09, 0.09),
                    'button': (0.09, 0.09, 0.09), 'rubber': (0.1, 0.1, 0.1), 'switch': (0.1, 0.1, 0.1),
                    'dark': (0.11, 0.11, 0.11), 'print': (0.02, 0.02, 0.02)})


def material(name):
    m = bpy.data.materials.get(name)
    if m and not m.get('gb'):
        m.name = name + '.source'   # a source material with the same name steps aside
        m = None
    if not m:
        m = bpy.data.materials.new(name)
        m['gb'] = True
        m.use_nodes = True
        colour = (*COLOURS[name], 1)
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = colour
        m.diffuse_color = colour
    return m


def select(*objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def apply(o, location=True):
    select(o)
    bpy.ops.object.transform_apply(location=location, rotation=True, scale=True)


def move(objects, m):
    """every object (and its geometry) moved by m in the world, transforms applied: their origins stay at the world's"""
    for o in objects:
        o.matrix_world = m @ o.matrix_world
        if o.type == 'MESH':
            apply(o)


def world_points(o, faces=None):
    me = o.data
    idx = range(len(me.vertices)) if faces is None else {v for p in faces for v in p.vertices}
    return np.array([o.matrix_world @ me.vertices[i].co for i in idx])


def bounds(points):
    points = np.asarray(points)
    return Vector(points.min(axis=0)), Vector(points.max(axis=0))


def groups(bm, key):
    """faces in connected groups, neighbours (sharing an edge) joined only when key gives both the same"""
    seen, out_ = set(), []
    for f0 in bm.faces:
        if f0.index in seen:
            continue
        k, stack, group = key(f0), [f0], []
        seen.add(f0.index)
        while stack:
            f = stack.pop()
            group.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g.index not in seen and key(g) == k:
                        seen.add(g.index)
                        stack.append(g)
        out_.append(group)
    return out_


def centre(faces):
    return sum((f.calc_center_bounds() for f in faces), Vector()) / len(faces)


def split(o, part_of, mat_of):
    """one object per part: part_of / mat_of map a face's index to its part's name and its material's"""
    o.name += '.source'   # the parts take its name
    parts = {}
    for part in sorted(set(part_of.values())):
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        names = sorted({mat_of[i] for i, p in part_of.items() if p == part})
        for f in bm.faces:
            f.material_index = names.index(mat_of[f.index]) if part_of[f.index] == part else 0
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if part_of[f.index] != part], context='FACES')
        me = bpy.data.meshes.new(part)
        bm.to_mesh(me)
        bm.free()
        for name in names:
            me.materials.append(material(name))
        while me.uv_layers:
            me.uv_layers.remove(me.uv_layers[0])
        ob = bpy.data.objects.new(part, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.matrix_world = o.matrix_world
        parts[part] = ob
    bpy.data.objects.remove(o, do_unlink=True)
    return parts


def recolour(o, name):
    o.data.materials.clear()
    o.data.materials.append(material(name))
    while o.data.uv_layers:
        o.data.uv_layers.remove(o.data.uv_layers[0])


def quad(name, c, w, h, mat):
    """a rectangle facing +z (glTF +y), its origin at its centre"""
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [], [(0, 1, 2, 3)])
    me.materials.append(material(mat))
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.location = c
    return o


def empty(name, at):
    o = bpy.data.objects.new(name, None)
    o.empty_display_type = 'ARROWS'
    o.empty_display_size = 0.2
    bpy.context.scene.collection.objects.link(o)
    o.location = at
    return o


def ray(o, origin, direction):
    tree = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
    return tree.ray_cast(Vector(origin), Vector(direction))[0]


def lay(objects, rotation, width_mm, measure):
    """rotate into ds.glb's frame and scale to the real width (measure: the points whose x extent is the shell's width)"""
    r = Matrix(rotation).to_4x4()
    x = [(r @ Vector(p)).x for p in measure]
    move(objects, Matrix.Scale(width_mm * MM / (max(x) - min(x)), 4) @ r)


def gl(v):
    """Blender coordinates as glTF's (y up)"""
    return tuple(round(c, 4) for c in (v[0], v[2], -v[1]))


# --- dmg -------------------------------------------------------------------------------------------------------------

def dmg():
    """Cube.001 is the whole console in one mesh, told apart by material; Cube the cartridge in its slot; Plane.005 the
    lens' two stripes; the other planes decals (wordmarks, labels: textures); Cube.002 the lens' glass"""
    objects = bpy.data.objects
    decal = objects['Plane.002']   # its biggest face is the "Nintendo GAME BOY" wordmark under the lens
    face = max(decal.data.polygons, key=lambda p: p.area)
    wordmark = [decal.matrix_world @ decal.data.vertices[v].co for v in face.vertices]
    body, cart, stripes = objects['Cube.001'], objects['Cube'], objects['Plane.005']
    for o in list(objects):
        if o not in (body, cart, stripes):
            objects.remove(o, do_unlink=True)
    select(body)
    bpy.ops.object.convert(target='MESH')   # its modifier only sets smooth shading: nothing changes, it's applied
    apply(body)

    # front +x, top +z, right +y in the source: front +z, top +y, right +x here
    shell = [p for p in body.data.polygons if body.material_slots[p.material_index].material.name == 'Base']
    marker = bpy.data.objects.new('wordmark', bpy.data.meshes.new('wordmark'))   # carried along, then dropped
    marker.data.from_pydata([tuple(v) for v in wordmark], [], [])
    bpy.context.scene.collection.objects.link(marker)
    lay([body, cart, stripes, marker], ((0, 1, 0), (0, 0, 1), (1, 0, 0)), 90, world_points(body, shell))
    wordmark = bounds(world_points(marker))
    objects.remove(marker, do_unlink=True)

    bm = bmesh.new()
    bm.from_mesh(body.data)
    names = [s.material.name for s in body.material_slots]
    mat = lambda f: names[f.material_index]
    lo, hi = bounds([v.co for f in bm.faces if mat(f) == 'Base' for v in f.verts])
    mid, size = (lo + hi) / 2, hi - lo
    part_of, mat_of = {}, {}
    by_material = groups(bm, mat)
    lens = next(g for g in groups(bm, lambda f: 0) if any(mat(f) == 'Front_Panel' for f in g))
    lens = {f.index for f in lens}
    dpad = max((g for g in by_material if mat(g[0]) == 'D-Pad'), key=len)
    pairs = {'Pink_Buttons': ('btn_b', 'btn_a', 'button'), 'Start-Select_Button': ('btn_select', 'btn_start', 'rubber')}
    for g in by_material:
        m, c = mat(g[0]), centre(g)
        side = (c.x - mid.x) / size.x   # -0.5 left edge .. 0.5 right edge
        up = (c.y - mid.y) / size.y
        if m in pairs:   # left one, right one
            other = next(h for h in by_material if mat(h[0]) == m and h is not g)
            part, name = pairs[m][c.x > centre(other).x], pairs[m][2]
        elif g is dpad:
            part, name = 'dpad', 'dpad'
        elif abs(side) > 0.36 and 0.1 < up < 0.22 and m in ('D-Pad', 'Base') and g[0].index not in lens:
            # the wheels at the sides, a third of the way down: volume on the right, contrast on the left
            part, name = 'volume' if side > 0 else 'contrast', 'dark'
        elif m == 'Power_Switch':
            part, name = 'power', 'switch'
        else:
            part = 'base'
            name = {'Base': 'Material', 'Front_Panel': 'bezel', 'Screen': 'screen', 'Screen_Edge': 'screen',
                    'Red_Light': 'lights', 'Metal': 'metal', 'D-Pad': 'dark'}[m]
            if m == 'Base' and g[0].index in lens:
                name = 'bezel'   # the lens' edges and its window's
        for f in g:
            part_of[f.index], mat_of[f.index] = part, name
    screen = bounds([v.co for f in bm.faces if mat(f) == 'Screen' for v in f.verts])
    bm.free()
    parts = split(body, part_of, mat_of)

    # the stripes on the lens: red over blue, printed
    for i, m in enumerate(stripes.data.materials):
        stripes.data.materials[i] = material({'Blue_Line': 'print', 'Red_Line': 'print_red'}[m.name])
    while stripes.data.uv_layers:
        stripes.data.uv_layers.remove(stripes.data.uv_layers[0])
    select(parts['base'], stripes)
    bpy.ops.object.join()

    # the cartridge: its front (the label, a rounded rectangle) and the recess at its top had textures
    names = [{'Cart': 'cart', 'Sticker': 'label', 'NormalMap': 'cart'}[m.name] for m in cart.data.materials]
    labelled = [names[p.material_index] == 'label' for p in cart.data.polygons]
    cart.data.materials.clear()
    cart.data.materials.append(material('cart'))
    cart.data.materials.append(material('label'))
    for p, is_label in zip(cart.data.polygons, labelled):
        p.material_index = is_label
    cart.name = cart.data.name = 'cart'
    print('wordmark decal', round(wordmark[1].x - wordmark[0].x, 4), 'x', round(wordmark[1].y - wordmark[0].y, 4), 'units')
    return parts, cart, screen, bounds(world_points(cart)), (wordmark[0] + wordmark[1]) / 2


# --- gbc -------------------------------------------------------------------------------------------------------------

def blobs(mask):
    """the connected blobs of a boolean image: (x, y, area) each, in pixels"""
    seen, found = np.zeros_like(mask), []
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        stack, pts = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            pts.append((y, x))
            for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= yy < mask.shape[0] and 0 <= xx < mask.shape[1] and mask[yy, xx] and not seen[yy, xx]:
                    seen[yy, xx] = True
                    stack.append((yy, xx))
        ys, xs = zip(*pts)
        found.append((np.mean(xs), np.mean(ys), len(pts)))
    return found


def surface(o):
    """a UV's point on o's front (faces towards +z), and its normal"""
    me = o.data
    me.calc_loop_triangles()
    uv = me.uv_layers.active.data
    tri_uv = np.array([[uv[i].uv for i in t.loops] for t in me.loop_triangles])
    tri_co = np.array([[me.vertices[i].co for i in t.vertices] for t in me.loop_triangles])
    front = np.array([t.normal.z for t in me.loop_triangles]) > 0.5

    def at(p):
        a = tri_uv[:, 0]
        e0, e1, e2 = tri_uv[:, 1] - a, tri_uv[:, 2] - a, np.asarray(p) - a
        d00, d01, d11 = (e0 * e0).sum(1), (e0 * e1).sum(1), (e1 * e1).sum(1)
        d20, d21 = (e2 * e0).sum(1), (e2 * e1).sum(1)
        den = np.where(np.abs(d00 * d11 - d01 * d01) > 1e-16, d00 * d11 - d01 * d01, np.inf)
        v, w = (d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den
        i = np.flatnonzero(front & (v >= 0) & (w >= 0) & (v + w <= 1) & np.isfinite(den))[0]
        c = tri_co[i]
        return Vector((1 - v[i] - w[i]) * c[0] + v[i] * c[1] + w[i] * c[2]), me.loop_triangles[i].normal.copy()
    return at


def discs(name, spots, mat, sides=8, lift=0.1 * MM):
    """flat round dots on a surface, a hair over it: spots are (point, normal, radius)"""
    verts, faces = [], []
    for p, n, r in spots:
        t = n.orthogonal().normalized()
        b = n.cross(t)
        faces.append(range(len(verts), len(verts) + sides))
        verts += [p + n * lift + (t * np.cos(a) + b * np.sin(a)) * r for a in np.linspace(0, 2 * np.pi, sides, endpoint=False)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(material(mat))
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def gbc(src):
    """every part has the one textured material: the bezel, the LCD, the speaker's holes, the LED, the wordmark and the
    emblem under the screen are in its textures (base colour, emission, normal map)"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    meshes = {o.parent.name: o for o in bpy.data.objects if o.type == 'MESH'}
    names = {'Gameboy_Shell_low': 'base', 'Gameboy_Back_low': 'cover', 'Gameboy_Screws': 'screws',
             'Directional_Button': 'dpad', 'A_Button': 'btn_a', 'B_Button': 'btn_b', 'Start_Button': 'btn_start',
             'Select_Button': 'btn_select', 'Gameboy_Switch': 'power', 'Volume_Wheel': 'volume',
             'Gameboy_Screen': 'glass', 'Cartridge_low': 'own_cart'}
    parts = {}
    for parent, name in names.items():
        o = meshes[parent]
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
        o.name = name
        parts[name] = o
    for o in list(bpy.data.objects):   # the empties, the batteries' metal and springs, the charger's plug
        if o not in parts.values():
            bpy.data.objects.remove(o, do_unlink=True)
    image = lambda name: np.array(bpy.data.images[name].pixels[:], dtype=np.float32).reshape(1024, 1024, 4)[..., :3]
    colour, glow, bumps = image('Image_0'), image('Image_2'), image('Image_3')   # rows bottom up, as UVs
    luminance = colour @ np.array([0.3, 0.59, 0.11])

    # the battery cover is modelled open, 11.85 behind: there its outer face meets the back's around the opening
    parts['cover'].matrix_world = Matrix.Translation((0, -11.85, 0)) @ parts['cover'].matrix_world
    # front -y, top +z, right +x in the source: front +z, top +y here
    lay(list(parts.values()), ((1, 0, 0), (0, 0, 1), (0, -1, 0)), 78, world_points(parts['base']))
    base = parts['base']
    at = surface(base)
    uv_of = lambda x, y: ((x + 0.5) / 1024, (y + 0.5) / 1024)
    scale = lambda u: (at((u[0] + 1 / 1024, u[1]))[0] - at(u)[0]).length   # units a texel there

    # the speaker's holes (dark dots on the front's lower right, in the texture) and the LED (an emissive texel on the
    # bezel): flat dots now
    spots = []
    for x, y, area in blobs(luminance[784:884, 330:450] < 0.35):
        u = uv_of(x + 330, y + 784)
        spots.append((*at(u), np.sqrt(area / np.pi) * scale(u)))
    speaker = discs('speaker', spots, 'print')
    x, y, area = max(blobs((glow[..., 0] > 0.3) & (glow[..., 0] > 2 * glow[..., 1])), key=lambda b: b[2])
    u = uv_of(x, y)
    led_r = np.sqrt(area / np.pi) * scale(u)
    led = discs('led', [(*at(u), led_r)], 'lights', sides=12)
    # the emblem embossed under the screen (only in the normal map: the front there is flat), where the sticker goes
    ys, xs = np.nonzero(np.abs(bumps[640:685, 230:350] - (0.5, 0.5, 1)).sum(-1) > 0.15)
    u = uv_of((xs.min() + xs.max()) / 2 + 230, (ys.min() + ys.max()) / 2 + 640)
    emblem = at(u)[0]
    print('emblem', round((xs.max() - xs.min()) * scale(u), 4), 'x', round((ys.max() - ys.min()) * (at((u[0], u[1] + 1 / 1024))[0] - emblem).length, 4), 'units')
    print('speaker', len(spots), 'holes, radius', round(float(np.mean([s[2] for s in spots])), 4), 'LED radius', round(led_r, 4))

    # the LCD: the faces at the bottom of the window, under the glass; the bezel: the faces on the front textured from the
    # lens' black print
    glass_lo, glass_hi = bounds(world_points(parts['glass']))
    lo, hi = bounds(world_points(base))
    me = base.data
    uv = me.uv_layers.active.data
    mat_of, lcd = {}, []
    for p in me.polygons:
        c, n = p.center, p.normal
        u = sum((uv[i].uv for i in p.loop_indices), Vector((0, 0))) / p.loop_total
        r, g, b = colour[min(int(u.y * 1024), 1023), min(int(u.x * 1024), 1023)]
        lime = g > 0.45 and b < 0.35 and g > 0.9 * r
        if glass_lo.x < c.x < glass_hi.x and glass_lo.y < c.y < glass_hi.y and n.z > 0.9 and c.z < glass_lo.z - 0.5 * MM:
            mat_of[p.index] = 'screen'
            lcd.append(p)
        elif 0.14 < u.x < 0.43 and 0.045 < u.y < 0.305 and not lime and c.z > hi.z - 6 * MM:
            mat_of[p.index] = 'bezel'   # textured from the lens' black print (bottom left), not the islands inside it
        else:
            mat_of[p.index] = 'Material'   # what else is dark is printing (the back's label): gone
    screen = bounds(world_points(base, lcd))
    slot_box = bounds(world_points(parts['own_cart']))
    for name in ('glass', 'own_cart'):
        bpy.data.objects.remove(parts.pop(name), do_unlink=True)
    parts.update(split(base, {i: 'base' for i in mat_of}, mat_of))
    for name, mat in (('cover', 'Material'), ('screws', 'metal'), ('dpad', 'dpad'), ('btn_a', 'button'),
                      ('btn_b', 'button'), ('btn_start', 'rubber'), ('btn_select', 'rubber'), ('power', 'switch'),
                      ('volume', 'dark')):
        recolour(parts[name], mat)
    select(parts['base'], parts.pop('cover'), parts.pop('screws'), speaker, led)
    bpy.ops.object.join()
    return parts, None, screen, slot_box, emblem


# --- both ------------------------------------------------------------------------------------------------------------

parts, cart, screen, slot_box, sticker_at = dmg() if mode == 'dmg' else gbc(args[2])
base = parts['base']

# centred on the console's bounding box (not the cartridge's)
console = [o for o in parts.values() if o.type == 'MESH']
lo, hi = bounds(np.concatenate([world_points(o) for o in console]))
move([*console, *([cart] if cart else [])], Matrix.Translation(-(lo + hi) / 2))
shift = -(lo + hi) / 2
screen, slot_box, sticker_at = (screen[0] + shift, screen[1] + shift), (slot_box[0] + shift, slot_box[1] + shift), sticker_at + shift

# parts keep their centre as origin, for pressing
for o in console:
    if o is not base:
        select(o)
        bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')

# the screen: the LCD's visible area, 10:9 (160x144) in its middle, a hair over it
(slo, shi), aspect = screen, 160 / 144
w, h = shi.x - slo.x, shi.y - slo.y
w, h = min(w, h * aspect), min(w, h * aspect) / aspect
quad('screen', ((slo.x + shi.x) / 2, (slo.y + shi.y) / 2, shi.z + 0.1 * MM), w, h, 'screen')
print('screen', round(w, 4), 'x', round(h, 4), 'units, aspect', round(w / h, 4))

# the slot's mouth: on the top edge, in the middle of the cartridge seated in it (the dmg's own, the gbc's own); the
# sticker on the front where the wordmark (dmg) or the emblem (gbc) was
lo, hi = bounds(world_points(base))
seated = (slot_box[0] + slot_box[1]) / 2
slot = empty('slot', (seated.x, hi.y, seated.z))
print('slot', gl(slot.location), 'seated cartridge: its top', round(hi.y - slot_box[1].y, 4), 'under the mouth')
sticker = empty('sticker', ray(base, (sticker_at.x, sticker_at.y, hi.z + 1), (0, 0, -1)))
print('sticker', gl(sticker.location))
if cart:   # turned to face +z (its label was towards the back), its middle at the origin
    print('cart seated: translation', gl(seated - slot.location), 'rotation (glTF quaternion xyzw) (0, 0, 1, 0)')
    move([cart], Matrix.Rotation(np.pi, 4, 'Y') @ Matrix.Translation(-seated))
    me = cart.data
    label = [p for p in me.polygons if me.materials[p.material_index].name == 'label']
    llo, lhi = bounds(world_points(cart, label))
    label = {p.index for p in label}
    uv = me.uv_layers.active.data
    for p in me.polygons:
        for i, v in zip(p.loop_indices, p.vertices):
            co = me.vertices[v].co
            uv[i].uv = ((co.x - llo.x) / (lhi.x - llo.x), (co.y - llo.y) / (lhi.y - llo.y)) if p.index in label else (0, 0)
    me.uv_layers.active.name = 'label'
    print('label', round(lhi.x - llo.x, 4), 'x', round(lhi.y - llo.y, 4), 'units, at y', round(llo.z, 4))

# flat hierarchy: everything a child of base, whose transform is the identity
bpy.context.view_layer.update()
for o in bpy.data.objects:
    if o is not base and o is not cart:
        mw = o.matrix_world.copy()
        o.parent = base
        o.matrix_parent_inverse = base.matrix_world.inverted()
        o.matrix_world = mw

# ambient occlusion: one map, one pose; the screen and the cartridge out of it
AO_SIZE, AO_OUT = 1024, 512
meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o is not cart and o.name != 'screen']
for o in meshes:
    o.data.uv_layers.new(name='ao')
screen_quad = bpy.data.objects['screen']
screen_quad.data.uv_layers.new(name='ao')
select(*meshes)
bpy.context.view_layer.objects.active = base
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.016, area_weight=0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
for o in meshes:   # a strip along the top and right kept clear: the screen samples it, white
    for d in o.data.uv_layers['ao'].data:
        d.uv *= 0.97
for d in screen_quad.data.uv_layers['ao'].data:
    d.uv = (0.995, 0.995)

scene = bpy.context.scene
if not scene.world:
    scene.world = bpy.data.worlds.new('World')
scene.render.engine = 'CYCLES'
scene.render.threads_mode = 'AUTO'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL' if sys.platform == 'darwin' else 'NONE'
prefs.get_devices()
for d in prefs.devices:
    d.use = True
scene.cycles.device = 'GPU' if sys.platform == 'darwin' else 'CPU'
scene.cycles.samples = 128
scene.world.light_settings.distance = 0.35   # as the DS's
scene.render.bake.margin = 6
image = bpy.data.images.new('ao', AO_SIZE, AO_SIZE, alpha=False, float_buffer=True)
materials = {s.material for o in meshes + [screen_quad] for s in o.material_slots if s.material}
for m in materials:
    node = m.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = image
    m.node_tree.nodes.active = node
if cart:
    cart.hide_render = True   # the slot shaded empty
select(*meshes)
bpy.context.view_layer.objects.active = base
image.pixels.foreach_set(np.full(AO_SIZE * AO_SIZE * 4, -1, dtype=np.float32))   # what stays -1: gaps between islands
bpy.ops.object.bake(type='AO', target='IMAGE_TEXTURES', use_clear=False)
if cart:
    cart.hide_render = False
px = np.empty(AO_SIZE * AO_SIZE * 4, dtype=np.float32)
image.pixels.foreach_get(px)
ao = px[0::4]
covered = ao >= 0


def soften(a, r=3):
    """export_ds.py's: three box blurs over covered texels only, the gaps white"""
    def box(x, axis):
        x = np.moveaxis(x, axis, -1)
        c = np.cumsum(np.pad(x, [(0, 0)] * (x.ndim - 1) + [(r + 1, r)], mode='edge'), axis=-1)
        return np.moveaxis((c[..., 2 * r + 1:] - c[..., :-2 * r - 1]) / (2 * r + 1), -1, axis)
    num, den = (a * covered).reshape(AO_SIZE, AO_SIZE), covered.reshape(AO_SIZE, AO_SIZE).astype(np.float32)
    for _ in range(3):
        for axis in (0, 1):
            num, den = box(num, axis), box(den, axis)
    return np.where(covered, num.ravel() / np.maximum(den.ravel(), 1e-6), 1)


CURVE = [0, 0.459, 0.525, 0.588, 0.655, 0.694, 0.722, 0.745, 0.769, 0.831, 0.871, 0.894, 0.922, 0.949, 0.98, 0.992, 1]   # export_ds.py's
f = AO_SIZE // AO_OUT
grey = np.interp(soften(ao), np.linspace(0, 1, len(CURVE)), CURVE).reshape(AO_OUT, f, AO_OUT, f).mean(axis=(1, 3)).ravel()
image.scale(AO_OUT, AO_OUT)
image.pixels.foreach_set(np.stack([grey, grey, grey, np.ones_like(grey)], axis=1).ravel().astype(np.float32))

ao_file = os.path.join(tempfile.mkdtemp(), 'ao.webp')
scene.view_settings.view_transform = 'Raw'
settings = scene.render.image_settings
settings.media_type = 'IMAGE'   # Blender 5: before the format
settings.file_format = 'WEBP'
settings.color_mode = 'RGB'
settings.quality = 95
image.save_render(ao_file, scene=scene)
baked = bpy.data.images.load(ao_file)
baked.colorspace_settings.name = 'Non-Color'
group = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
group.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
for m in materials:
    nodes, links = m.node_tree.nodes, m.node_tree.links
    node = nodes.active
    node.image = baked
    split_ = nodes.new('ShaderNodeSeparateColor')
    gltf_output = nodes.new('ShaderNodeGroup')
    gltf_output.node_tree = group
    links.new(node.outputs['Color'], split_.inputs['Color'])
    links.new(split_.outputs['Red'], gltf_output.inputs['Occlusion'])

bpy.ops.object.select_all(action='SELECT')
raw = os.path.join(tempfile.mkdtemp(), os.path.basename(out))
bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_animations=False, export_cameras=False, export_lights=False, export_normals=False,
                          export_image_format='AUTO')
subprocess.run(['npx', '-y', 'gltfpack@1.3.0', '-i', raw, '-o', out, '-cc', '-vpf', '-vp', '16', '-vtf',
                '-kn', '-km', '-ke', '-kv'], check=True)
