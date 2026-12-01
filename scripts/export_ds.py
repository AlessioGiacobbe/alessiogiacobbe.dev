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

bpy.ops.object.select_all(action='SELECT')
raw = os.path.join(tempfile.mkdtemp(), 'ds.glb')
bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                          export_animations=False, export_cameras=False, export_lights=False, export_normals=False)
subprocess.run(['npx', '-y', 'gltfpack@1.3.0', '-i', raw, '-o', out, '-cc', '-vpf', '-vp', '16', '-vtf',
                '-kn', '-km', '-ke', '-kv'], check=True)
