"""Export the handheld model to public/ds.glb for components/Handheld.js.

The source is a purchased DS Lite model (project_main.blend, Blender 2.81 file), not kept in the repo.

    blender -b project_main.blend --python scripts/export_ds.py -- public/ds.glb

What it does:
- keeps only the device's parts and gives them the names Handheld.js looks up;
- bakes every transform so the parts sit in one flat hierarchy under `base` (no parent-inverse matrices);
- leaves the lid's origin on the hinge pivot, with rotation 0 = shut. The source animation closes it at 2*pi;
- splits each screen's face into `screen_bottom` / `screen_top`, so the DOM screens can be placed on them;
- turns the lid's faces outwards (its hinge barrel is inside out in the source);
- compresses the export with gltfpack (run through npx, so Node must be on PATH): EXT_meshopt_compression + KHR_mesh_quantization.

Materials export as plain defaults (the source uses Cycles diffuse/glossy mixes); Handheld.js rebuilds them by name.

Ambient occlusion is baked here (Cycles, about a minute on the GPU) into one 512x512 WebP map for the whole device: the
lid open in R, shut in G (Handheld mixes them by the lid's angle), already as the factor Handheld multiplies the final
colour by. It sits on its own UV set, TEXCOORD_0 (the lid's own UVs become TEXCOORD_1), wired as every material's
occlusion texture so the exporter keeps it. Its UVs have seams of their own: Handheld leaves them out of the merge that
rebuilds the normals.
Normals aren't exported: Handheld.js deletes them and rebuilds them after mergeVertices. UVs are, untouched (-vtf):
nothing is textured, but mergeVertices keys on them, so they keep the lid's UV seams (and its shading) where they are.

gltfpack options: -cc meshopt at its highest ratio; -vpf -vp 16 positions stay float (no dequantization scale on the
nodes, so the hierarchy and every node's transform are as exported), 16-bit mantissa: they move by under 5e-5 and
mergeVertices merges exactly the same vertices (at the default 14 bits it doesn't); -kn -km -ke keep the named nodes,
the materials and any extras; -kv keeps the UVs (gltfpack drops attributes no material reads). gltfpack does share the
identical caps of A/B/X/Y, so those nodes become a Mesh with the label as a child instead of a Group of two.
gltfpack is pinned: 1.3.0 writes the v0 vertex codec under EXT_meshopt_compression, which three's
examples/jsm/libs/meshopt_decoder.module.js (meshoptimizer 0.18, set on the GLTFLoader with setMeshoptDecoder) reads.
"""
import os
import subprocess
import sys
import tempfile

import bmesh
import bpy
import numpy as np

out = sys.argv[sys.argv.index('--') + 1]
NAMES = {'Cube': 'base', 'Sphere.005': 'lid', 'Sphere.001': 'hinge', 'Cube.002': 'dpad', 'Cylinder.001': 'btn_y',
         'Cylinder.002': 'btn_a', 'Cylinder.003': 'btn_b', 'Cylinder.004': 'btn_x', 'Cylinder.006': 'btn_start',
         'Cylinder.007': 'btn_select', 'Cube.004': 'vol', 'Cube.006': 'power'}

keep = [bpy.data.objects[n] for n in NAMES]
for o in list(bpy.data.objects):
    if o not in keep:
        bpy.data.objects.remove(o, do_unlink=True)

for o in keep:  # flatten: every part keeps its world transform, no parent
    mw = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw


def select(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply(o, location, rotation, scale):
    select(o)
    bpy.ops.object.transform_apply(location=location, rotation=rotation, scale=scale)


for o in keep:
    if o.name == 'Sphere.005':
        apply(o, False, False, True)   # lid: keep the hinge pivot as origin
        o.rotation_euler = (0, 0, 0)   # shut
    elif o.name == 'Cube':
        apply(o, True, True, True)
    else:
        apply(o, False, True, True)    # buttons keep their centre as origin, for pressing


def split_screen(o, new_name):
    index = next(i for i, m in enumerate(o.data.materials) if m and m.name == 'screen')
    select(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    o.active_material_index = index
    bpy.ops.object.material_slot_select()
    bpy.ops.mesh.separate(type='SELECTED')
    bpy.ops.object.mode_set(mode='OBJECT')
    screen = next(x for x in bpy.context.selected_objects if x != o)
    screen.name = new_name


split_screen(bpy.data.objects['Cube'], 'screen_bottom')
split_screen(bpy.data.objects['Sphere.005'], 'screen_top')
for old, new in NAMES.items():
    bpy.data.objects[old].name = new

base, lid = bpy.data.objects['base'], bpy.data.objects['lid']
for o in bpy.data.objects:
    if o is base:
        continue
    parent = lid if o.name == 'screen_top' else base
    mw = o.matrix_world.copy()
    o.parent = parent
    o.matrix_parent_inverse = parent.matrix_world.inverted()
    o.matrix_world = mw

# the lid's hinge barrel is wound inside out in the source: Blender draws both sides, three.js culls back faces and the
# middle of the hinge looked missing. Every face of the lid made to point outwards
bm = bmesh.new()
bm.from_mesh(lid.data)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(lid.data)
bm.free()

# ambient occlusion: a UV set of its own, first; every part unwrapped into one map, islands 16 px apart at the bake's size
AO_SIZE, AO_OUT, OPEN = 1024, 512, -2.78   # baked at 1024, stored at 512; the lid open as Handheld's OPEN
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes:
    uvs = o.data.uv_layers
    if len(uvs):   # the lid (and its screen): its UVs move to second place
        uvs.active = uvs[0]
        uvs.new(name='lid', do_init=True)
        uvs[0].name = 'ao'
    else:
        uvs.new(name='ao')
    uvs.active = uvs['ao']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = base
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.016, area_weight=0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.render.threads_mode = 'AUTO'   # the source file has it fixed at 1
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL' if sys.platform == 'darwin' else 'NONE'
prefs.get_devices()
for d in prefs.devices:
    d.use = True
scene.cycles.device = 'GPU' if sys.platform == 'darwin' else 'CPU'
scene.cycles.samples = 128   # the blur below averages the rest of the noise away
scene.world.light_settings.distance = 0.35   # GTAOPass's radius
scene.render.bake.margin = 6   # each part bakes on its own: its margin must stop short of its neighbours' islands
image = bpy.data.images.new('ao', AO_SIZE, AO_SIZE, alpha=False, float_buffer=True)
materials = {s.material for o in meshes for s in o.material_slots if s.material}
for m in materials:
    node = m.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = image
    m.node_tree.nodes.active = node


def bake(angle):
    lid.rotation_euler.x = angle
    image.pixels.foreach_set(np.full(AO_SIZE * AO_SIZE * 4, -1, dtype=np.float32))   # what stays -1: gaps between islands
    bpy.ops.object.bake(type='AO', target='IMAGE_TEXTURES', use_clear=False)
    px = np.empty(AO_SIZE * AO_SIZE * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    return px[0::4]


poses = np.stack([bake(OPEN), bake(0)])
lid.rotation_euler.x = 0
covered = poses[0] >= 0


def soften(a, r=3):
    """three box blurs (about a gaussian, sigma 3.5 texels) over covered texels only: contact shadows spread a little
    onto the faces around them, as GTAO's soft halos do; the gaps between islands neither give nor take"""
    def box(x, axis):
        x = np.moveaxis(x, axis, -1)
        c = np.cumsum(np.pad(x, [(0, 0)] * (x.ndim - 1) + [(r + 1, r)], mode='edge'), axis=-1)
        return np.moveaxis((c[..., 2 * r + 1:] - c[..., :-2 * r - 1]) / (2 * r + 1), -1, axis)
    num, den = (a * covered).reshape(AO_SIZE, AO_SIZE), covered.reshape(AO_SIZE, AO_SIZE).astype(np.float32)
    for _ in range(3):
        for axis in (0, 1):
            num, den = box(num, axis), box(den, axis)
    return np.where(covered, num.ravel() / np.maximum(den.ravel(), 1e-6), 1)   # gaps white: nothing dark bleeds


open_, shut = (soften(p) for p in poses)
# where the shut lid covers a spot (the base's face, the lid's inside) its shut value is never seen: it takes the open
# one, so nothing goes dark while the lid swings, and the channels only differ near the seam and the hinge
w = np.clip((shut - 0.01) / 0.1, 0, 1)
shut = open_ + (shut - open_) * w * w * (3 - 2 * w)
# the factor Handheld multiplies by: this curve gives the baked occlusion the same spread of darkening GTAO had
# (quantile-matched over the same views; GTAO multiplied by mix(1, ao, 0.8))
CURVE = [0, 0.459, 0.525, 0.588, 0.655, 0.694, 0.722, 0.745, 0.769, 0.831, 0.871, 0.894, 0.922, 0.949, 0.98, 0.992, 1]
f = AO_SIZE // AO_OUT
rgb = [np.interp(c, np.linspace(0, 1, len(CURVE)), CURVE).reshape(AO_OUT, f, AO_OUT, f).mean(axis=(1, 3)).ravel()
       for c in (open_, shut, shut)]
image.scale(AO_OUT, AO_OUT)
image.pixels.foreach_set(np.stack(rgb + [np.ones_like(rgb[0])], axis=1).ravel().astype(np.float32))

# saved as is (Raw: no display transform), then wired in as glTF occlusion: the exporter reads the Occlusion input of
# a 'glTF Material Output' group
ao_file = os.path.join(tempfile.mkdtemp(), 'ao.webp')
scene.view_settings.view_transform = 'Raw'
settings = scene.render.image_settings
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
    split = nodes.new('ShaderNodeSeparateColor')
    gltf_output = nodes.new('ShaderNodeGroup')
    gltf_output.node_tree = group
    links.new(node.outputs['Color'], split.inputs['Color'])
    links.new(split.outputs['Red'], gltf_output.inputs['Occlusion'])

bpy.ops.object.select_all(action='SELECT')
raw = os.path.join(tempfile.mkdtemp(), 'ds.glb')
bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_animations=False, export_cameras=False, export_lights=False, export_normals=False,
                          export_image_format='AUTO')
subprocess.run(['npx', '-y', 'gltfpack@1.3.0', '-i', raw, '-o', out, '-cc', '-vpf', '-vp', '16', '-vtf',
                '-kn', '-km', '-ke', '-kv'], check=True)
