"""Decimate a dense scanned model (a photogrammetry fish with a million triangles) to a triangle budget with
Blender's collapse decimator, which keeps UVs where gltf-transform's simplifier stalls on a scan's thousands of UV
islands. Meshes keep their materials and textures; skins and animations are not touched (there are none on scans).

  .venv/bin/python -I tools/rig/decimate.py in.glb out.glb 12000
"""
import sys

import bpy

src, dst, budget = sys.argv[-3], sys.argv[-2], int(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
# A scan arrives cut into 65k-vertex chunks. Join them so the chunk borders are interior edges the decimator may collapse.
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
total = len(body.data.polygons)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=1e-4)
bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.object.mode_set(mode='OBJECT')
mod = body.modifiers.new('decimate', 'DECIMATE')
mod.decimate_type = 'COLLAPSE'
mod.ratio = min(1.0, budget / max(1, len(body.data.polygons)))
bpy.ops.object.modifier_apply(modifier=mod.name)
meshes = [body]
print('triangles', total, '->', sum(len(o.data.polygons) for o in meshes))
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_image_format='AUTO')
