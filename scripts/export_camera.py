"""Export the Game Boy Camera to public/camera.glb for components/Handheld.js, as scripts/export_gb.py does the Game Boys.

The source is hatchman's Game-Boy-Camera-Shell (https://github.com/hatchman/Game-Boy-Camera-Shell, GPL-3.0, so camera.glb
is too), the original's shell measured and remodelled 1:1, in mm; not kept in the repo. Its OBJ/ folder's
CartridgeFrontOriginal, CartridgeRearOriginalBlank, BallFrontHousing, BallFrontCap and BallRearBlank .obj, in one directory:

    blender -b --factory-startup --python scripts/export_camera.py -- public/camera.glb <directory>

What it does:
- puts the parts together: the ball's centre where the dish it turns in has its own (0, 59.5, -12.15 in the source's mm);
- drops the faces nothing outside can see (the shell is hollow, with its screw posts);
- adds what isn't shell, from photos of the real one: the lens (a black disc across the hole's end, the little glass in its
  middle), the sticker (a sheet draped over its recess, UVs 0..1: Handheld draws on it) and the two smooth bands down the front;
- colours it as the blue one: front, ball and all, in charcoal, back in blue, the ring round the lens light grey.

As exported (glTF units, y up, 0.031515 a mm as dmg.glb): `camera`, front (the lens, the sticker) towards +z, its origin in
the middle of a cartridge's thickness, on the ledge that stops at the slot's mouth: 67.2 mm of it go in below, the rest shows.
Its child `eye` is the ball, its origin at the centre: it turns about y. Materials by name: `front`, `back`, `cap`,
`label`, `band`, `lens`, `glass`. Normals are the source's (its surfaces', smooth where they are), so unlike the consoles' they're kept.
Ambient occlusion is baked into TEXCOORD_0's map as export_gb.py's, the label's UVs being their own (its material has no map).
gltfpack: export_ds.py's version, simplifying (-si) as well: the source is meshed for printing.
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

out, src = sys.argv[sys.argv.index('--') + 1:][:2]
MM = 0.031515
BALL = Vector((0, 59.5, -12.15))
MOUTH = Vector((0, 33.7, -3.75))
LENS = Vector((0, 0.125, 0.992)).normalized()   # the hole's axis, through the ball's centre
COLOURS = {   # linear RGB
    'front': (0.022, 0.022, 0.026), 'back': (0.012, 0.035, 0.3), 'cap': (0.6, 0.62, 0.64), 'label': (1, 1, 1),
    'band': (0.016, 0.016, 0.019), 'lens': (0.008, 0.008, 0.009), 'glass': (0.003, 0.003, 0.006),
}
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name):
    m = bpy.data.materials.get(name)
    if not m:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*COLOURS[name], 1)
        m.diffuse_color = (*COLOURS[name], 1)
    return m


def select(*objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def load(name, mat):
    bpy.ops.wm.obj_import(filepath=os.path.join(src, name + '.obj'), forward_axis='Y', up_axis='Z')   # as it is: z the front
    o = bpy.context.selected_objects[0]
    o.data.materials.clear()
    o.data.materials.append(material(mat))
    while o.data.uv_layers:
        o.data.uv_layers.remove(o.data.uv_layers[0])
    return o


def join(name, *objects):
    select(*objects)
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def mesh(name, verts, faces, mat, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.materials.append(material(mat))
    me.shade_smooth() if smooth else None
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def tree(*objects):
    verts, faces = [], []
    for o in objects:
        faces += [[i + len(verts) for i in p.vertices] for p in o.data.polygons]
        verts += [v.co.copy() for v in o.data.vertices]
    return BVHTree.FromPolygons(verts, faces)


def strip_inside(o, blockers, rays=96):
    """drops the faces no ray gets out from (blockers: everything in the way)"""
    t = tree(*blockers)
    k = np.arange(rays) + 0.5
    phi, z = np.pi * (1 + 5 ** 0.5) * k, 1 - 2 * k / rays
    dirs = [Vector((np.cos(p) * (1 - c * c) ** 0.5, np.sin(p) * (1 - c * c) ** 0.5, c)) for p, c in zip(phi, z)]
    bm = bmesh.new()
    bm.from_mesh(o.data)
    seen = lambda f: any(d.dot(f.normal) > 0.05 and t.ray_cast(f.calc_center_median() + f.normal * 0.02, d)[0] is None for d in dirs)
    kept = {f.index for f in bm.faces if seen(f)}
    for _ in range(3):   # and their neighbours, so a seam's sides go on down out of sight
        kept |= {g.index for f in bm.faces if f.index in kept for v in f.verts for g in v.link_faces}
    hidden = {f.index for f in bm.faces} - kept
    bm.free()
    # through edit mode, so the custom normals stay
    select(o)
    for p in o.data.polygons:
        p.select = p.index in hidden
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    bpy.ops.mesh.delete(type='FACE')
    bpy.ops.object.mode_set(mode='OBJECT')
    print('stripped', o.name, len(hidden), 'left', len(o.data.polygons))


# the ball (its own origin), its lens; then the cartridge, the ball in place
def revolve(profile, mat, sides=48):
    """a surface of revolution about the lens' axis: profile (radius, distance from the ball's centre) from the middle out"""
    a = LENS.orthogonal().normalized()
    b = LENS.cross(a)
    verts = [LENS * d + (a * np.cos(t) + b * np.sin(t)) * r for r, d in profile for t in np.linspace(0, 2 * np.pi, sides, endpoint=False)]
    faces = [(i * sides + j, (i + 1) * sides + j, (i + 1) * sides + (j + 1) % sides, i * sides + (j + 1) % sides)
             for i in range(len(profile) - 1) for j in range(sides)]
    return mesh(mat, verts, faces, mat)


disc = revolve([(1.75, 12.2), (1.9, 12.9), (2.3, 12.9), (2.6, 12.5), (6.5, 12.5), (6.5, 8), (13.5, 7)], 'lens')   # (and on behind the ring: dark in its seam too)
glass = revolve([(0.001 + 1.8 * np.sin(t), 11.7 + 1.1 * np.cos(t)) for t in np.linspace(0, np.pi / 2, 8)], 'glass')
shell = [load('BallFrontHousing', 'front'), load('BallFrontCap', 'cap'), load('BallRearBlank', 'back')]
for o in shell:
    strip_inside(o, shell + [disc])
eye = join('eye', *shell, disc, glass)

front, back = load('CartridgeFrontOriginal', 'front'), load('CartridgeRearOriginalBlank', 'back')
surface = tree(front)


def drape(name, x0, x1, y0, y1, mat, nx, ny, lift=0.06, bow=0.0, uvs=False):
    """a sheet laid on the front as seen from it, lifted off it by a hair (bow: its rows arched, as the sticker's cut)"""
    verts, faces = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            x, y = x0 + (x1 - x0) * u, y0 + (y1 - y0) * v + bow * (1 - (2 * u - 1) ** 2)
            hit, normal, *_ = surface.ray_cast(Vector((x, y, 50)), Vector((0, 0, -1)))
            verts.append(hit + normal * lift)
    faces = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)]
    o = mesh(name, verts, faces, mat)
    if uvs:
        layer = o.data.uv_layers.new(name='label')
        for l in o.data.loops:
            layer.data[l.index].uv = ((l.vertex_index % (nx + 1)) / nx, (l.vertex_index // (nx + 1)) / ny)
    return o


label = drape('label', -16.2, 16.2, 35, 43, 'label', 24, 6, lift=0.12, bow=0.3, uvs=True)
bands = [drape('band', x - 1.3, x + 1.3, y0, y1, 'band', 2, 8, lift=0.03) for x in (-15.1, 15.1) for y0, y1 in ((0.8, 32), (-23, -14.5))]
ball = eye.copy()
ball.data = eye.data.copy()
ball.data.transform(Matrix.Translation(BALL))
for o in (front, back):
    strip_inside(o, [front, back, ball])
bpy.data.objects.remove(ball)
camera = join('camera', front, back, *bands)

# in place, to scale: Blender's z up is glTF's y, so the front (+z here) goes to -y
stand = Matrix.Rotation(np.pi / 2, 4, 'X') @ Matrix.Scale(MM, 4)
for o, at in ((camera, MOUTH), (label, MOUTH), (eye, Vector())):
    o.data.transform(stand @ Matrix.Translation(-at))
eye.location = stand @ (BALL - MOUTH)
for o in (eye, label):
    o.parent = camera
bpy.context.view_layer.update()

# ambient occlusion, export_gb.py's way
AO_SIZE, AO_OUT = 1024, 512
meshes = [camera, eye]
for o in meshes:
    o.data.uv_layers.new(name='ao')
select(*meshes)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.006, area_weight=0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
scene.world = bpy.data.worlds.new('World')
scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL' if sys.platform == 'darwin' else 'NONE'
prefs.get_devices()
for d in prefs.devices:
    d.use = True
scene.cycles.device = 'GPU' if sys.platform == 'darwin' else 'CPU'
scene.cycles.samples = 128
scene.world.light_settings.distance = 0.35
scene.render.bake.margin = 6
image = bpy.data.images.new('ao', AO_SIZE, AO_SIZE, alpha=False, float_buffer=True)
materials = {s.material for o in meshes for s in o.material_slots}
for m in materials:
    node = m.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = image
    m.node_tree.nodes.active = node
label.hide_render = True
select(*meshes)
image.pixels.foreach_set(np.full(AO_SIZE * AO_SIZE * 4, 1, dtype=np.float32))
bpy.ops.object.bake(type='AO', target='IMAGE_TEXTURES', use_clear=False)
px = np.empty(AO_SIZE * AO_SIZE * 4, dtype=np.float32)
image.pixels.foreach_get(px)
CURVE = [0, 0.459, 0.525, 0.588, 0.655, 0.694, 0.722, 0.745, 0.769, 0.831, 0.871, 0.894, 0.922, 0.949, 0.98, 0.992, 1]   # export_ds.py's
f = AO_SIZE // AO_OUT
grey = np.interp(px[0::4], np.linspace(0, 1, len(CURVE)), CURVE).reshape(AO_OUT, f, AO_OUT, f).mean(axis=(1, 3)).ravel()
image.scale(AO_OUT, AO_OUT)
image.pixels.foreach_set(np.stack([grey, grey, grey, np.ones_like(grey)], axis=1).ravel().astype(np.float32))
ao_file = os.path.join(tempfile.mkdtemp(), 'ao.webp')
scene.view_settings.view_transform = 'Raw'
settings = scene.render.image_settings
settings.media_type = 'IMAGE'
settings.file_format = 'WEBP'
settings.color_mode = 'RGB'
settings.quality = 90
image.save_render(ao_file, scene=scene)
baked = bpy.data.images.load(ao_file)
baked.colorspace_settings.name = 'Non-Color'
group = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
group.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
for m in materials:
    nodes, links = m.node_tree.nodes, m.node_tree.links
    node = nodes.active
    node.image = baked
    split = nodes.new('ShaderNodeSeparateColor')
    output = nodes.new('ShaderNodeGroup')
    output.node_tree = group
    links.new(node.outputs['Color'], split.inputs['Color'])
    links.new(split.outputs['Red'], output.inputs['Occlusion'])

bpy.ops.object.select_all(action='SELECT')
raw = os.path.join(tempfile.mkdtemp(), os.path.basename(out))
bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_animations=False, export_cameras=False, export_lights=False, export_normals=True,
                          export_image_format='AUTO')
subprocess.run(['npx', '-y', 'gltfpack@1.3.0', '-i', raw, '-o', out, '-cc', '-vpf', '-vtf', '-si', '0.2',
                '-kn', '-km', '-kv'], check=True)
print('size', os.path.getsize(out))
