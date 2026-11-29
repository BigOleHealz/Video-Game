"""
Builds game-ready Rocketbox characters and clip sets with their original 80-bone Bip01 rig.

Needs Blender's Python module (pip install bpy). Run with python -I so the script's folder
doesn't shadow the standard library:

  python -I tools/rig/rocketbox.py avatar <avatar.fbx> <materials.glb> <out.glb>
  python -I tools/rig/rocketbox.py clips <avatar.fbx> <out.glb> name=clip.fbx ...

avatar: the Rocketbox FBX (mesh, rig, original skin weights) with the materials of our
existing build of the same character, turned to face -Z like every character in the game.

clips: Rocketbox mocap clips on the same rig, made in place. Forward travel is removed from
the root and recorded as the clip's ground speed in <out>.json, so the client can match
playback rate to movement speed. Hip sway and bob are kept.
"""
import bpy, json, math, sys


def imported(fn):
    before = set(bpy.data.objects)
    fn()
    return [o for o in bpy.data.objects if o not in before]


def load_avatar(path):
    objs = imported(lambda: bpy.ops.import_scene.fbx(filepath=path))
    arm = next(o for o in objs if o.type == 'ARMATURE')
    mesh = next(o for o in objs if o.type == 'MESH')
    for o in objs:
        if o.type == 'EMPTY':
            bpy.data.objects.remove(o)
    arm.name = 'Bip01'
    return arm, mesh


def avatar(fbx, material_glb, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    arm, mesh = load_avatar(fbx)
    gl = imported(lambda: bpy.ops.import_scene.gltf(filepath=material_glb))
    by_name = {m.name.split('.')[0]: m for o in gl if o.type == 'MESH' for m in o.data.materials if m}
    for slot in mesh.material_slots:
        base = slot.material.name.split('.')[0]
        if base not in by_name:
            sys.exit(f'{material_glb} has no material {base}')
        old, slot.material = slot.material, by_name[base]
        bpy.data.materials.remove(old)
        slot.material.name = base
    for o in gl:
        bpy.data.objects.remove(o)
    # Rocketbox faces -Y in Blender (+Z in glTF); the game's characters face -Z.
    root = bpy.data.objects.new('character', None)
    bpy.context.scene.collection.objects.link(root)
    root.rotation_euler = (0, 0, math.pi)
    arm.parent = root
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=False, export_skins=True, export_yup=True)


def transfer(clip, avatar, name):
    """
    Bakes the clip armature's motion onto the avatar armature. Each clip FBX has its own rest
    pose, so pose channels can't be copied as-is: every bone is keyed so its armature-space
    rotation matches the clip, while keeping the avatar's own bone lengths.
    """
    act = clip.animation_data.action
    start, end = (int(round(v)) for v in act.frame_range)
    target = bpy.data.actions.new(name)
    avatar.animation_data_create()
    avatar.animation_data.action = target
    bones = [b for b in avatar.data.bones if b.name in clip.pose.bones]
    order = sorted(bones, key=lambda b: len(b.parent_recursive))
    for pb in avatar.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    origin = None
    previous = {}
    scene = bpy.context.scene
    for f in range(start, end + 1):
        scene.frame_set(f)
        loc = clip.location.copy()
        if origin is None:
            origin = loc.copy()
        avatar.location = (origin.x, origin.y, loc.z)  # in place: drop forward travel, keep the bob
        avatar.rotation_mode = clip.rotation_mode
        avatar.rotation_euler = clip.rotation_euler
        avatar.keyframe_insert('location', frame=f)
        avatar.keyframe_insert('rotation_euler', frame=f)
        posed = {}
        for b in order:
            want = clip.pose.bones[b.name].matrix.to_quaternion()
            rest = b.matrix_local if b.parent is None else b.parent.matrix_local.inverted() @ b.matrix_local
            parent = posed[b.parent.name] if b.parent and b.parent.name in posed else (None if b.parent is None else b.parent.matrix_local.to_quaternion())
            frame = rest.to_quaternion() if parent is None else parent @ rest.to_quaternion()
            q = frame.inverted() @ want
            if b.name in previous and previous[b.name].dot(q) < 0:
                q.negate()
            previous[b.name] = q
            posed[b.name] = frame @ q
            pb = avatar.pose.bones[b.name]
            pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=f)
    scene.frame_set(end)
    travel = (clip.location.xy - origin.xy).length
    target.use_fake_user = True
    avatar.animation_data.action = None
    return target, start, end, travel


def clips(fbx, out, sources):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    arm, mesh = load_avatar(fbx)
    bpy.data.objects.remove(mesh)
    scene = bpy.context.scene
    fps = scene.render.fps
    info = {}
    baked = []
    for name, path in sources.items():
        co = imported(lambda: bpy.ops.import_scene.fbx(filepath=path))
        clip = next(o for o in co if o.type == 'ARMATURE')
        act = clip.animation_data.action
        scene.frame_start, scene.frame_end = (int(round(v)) for v in act.frame_range)
        target, start, end, travel = transfer(clip, arm, name)
        duration = (end - start) / fps
        info[name] = {'duration': round(duration, 4), 'groundSpeed': round(travel / duration, 3)}
        baked.append((target, start))
        for o in co:
            bpy.data.objects.remove(o)
    for act in list(bpy.data.actions):
        if act not in [b[0] for b in baked]:
            bpy.data.actions.remove(act)
    for act, start in baked:
        track = arm.animation_data.nla_tracks.new()
        track.name = act.name
        track.strips.new(act.name, start, act)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=True, export_animation_mode='NLA_TRACKS',
                              export_force_sampling=True, export_skins=False, export_yup=True)
    with open(out.rsplit('.', 1)[0] + '.json', 'w') as f:
        json.dump(info, f, indent=2)
    print('clips', json.dumps(info))


if __name__ == '__main__':
    args = sys.argv[1:]
    if args[0] == 'avatar':
        avatar(*args[1:4])
    elif args[0] == 'clips':
        clips(args[1], args[2], dict(a.split('=', 1) for a in args[3:]))
    else:
        sys.exit(__doc__)
