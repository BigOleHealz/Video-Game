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

A clip given as `take.bvh@from-to` (seconds) is a CMU motion capture take (cgspeed's BVH conversion), retargeted the
same way and made in place.

A clip given as a .glb is a Quaternius Universal Animation Library clip (UE-style 65-bone rig,
T-pose, in place). It is retargeted onto Bip01 (see retarget()); fingers keep their rest pose.
"""
import bpy, json, math, sys
from mathutils import Quaternion, Vector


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


# CMU motion capture (the cgspeed BVH conversion) bone -> Bip01 bone.
CMU_TO_BIP = {
    'Hips': 'Bip01 Pelvis', 'LowerBack': 'Bip01 Spine', 'Spine': 'Bip01 Spine1', 'Spine1': 'Bip01 Spine2',
    'Neck': 'Bip01 Neck', 'Head': 'Bip01 Head',
    **{f'{cmu_side}{cmu}': f'Bip01 {s} {bip}' for cmu_side, s in [('Left', 'L'), ('Right', 'R')] for cmu, bip in [
        ('Shoulder', 'Clavicle'), ('Arm', 'UpperArm'), ('ForeArm', 'Forearm'), ('Hand', 'Hand'),
        ('UpLeg', 'Thigh'), ('Leg', 'Calf'), ('Foot', 'Foot'), ('ToeBase', 'Toe0')]},
}


def import_bvh(path, fps):
    """A CMU take: `file.bvh@from-to` (seconds), resampled to the scene's rate. Returns the armature and its frame range."""
    file, _, span = path.partition('@')
    co = imported(lambda: bpy.ops.import_anim.bvh(filepath=file, global_scale=1.0, frame_start=1, use_fps_scale=True,
                                                  update_scene_fps=False, rotate_mode='NATIVE', axis_forward='-Z', axis_up='Y'))
    a, b = (float(v) for v in span.split('-')) if span else (0.0, None)
    act = co[0].animation_data.action
    last = int(act.frame_range[1])
    return co, (1 + int(round(a * fps)), last if b is None else min(last, 1 + int(round(b * fps))))


# Quaternius (UE-style) bone -> Bip01 bone.
UE_TO_BIP = {
    'pelvis': 'Bip01 Pelvis', 'spine_01': 'Bip01 Spine', 'spine_02': 'Bip01 Spine1', 'spine_03': 'Bip01 Spine2',
    'neck_01': 'Bip01 Neck', 'Head': 'Bip01 Head',
    **{f'{ue}_{s}': f'Bip01 {s.upper()} {bip}' for s in 'lr' for ue, bip in [
        ('clavicle', 'Clavicle'), ('upperarm', 'UpperArm'), ('lowerarm', 'Forearm'), ('hand', 'Hand'),
        ('thigh', 'Thigh'), ('calf', 'Calf'), ('foot', 'Foot'), ('ball', 'Toe0')]},
}


def bone_direction(arm, bone, mapped):
    """
    A bone's rest direction in world space: toward its mapped child where it has one. An end bone (the
    head, the hands, the toes) carries on its parent's line, from the parent's joint to its own: the two
    rigs' end-bone tails point different ways (a Bip01 head's tail lies along the face, a UE head's runs up
    the skull), and aligning those turned every retargeted head about 90 degrees, to stare at the sky.
    """
    rot = arm.matrix_world.to_quaternion()
    child = next((c for c in bone.children if c.name in mapped), None)
    if child is not None:
        d = child.head_local - bone.head_local
        if d.length > 1e-6:
            return (rot @ d).normalized()
    if bone.parent is not None:
        d = bone.head_local - bone.parent.head_local
        if d.length > 1e-6:
            return (rot @ d).normalized()
    return (rot @ (bone.tail_local - bone.head_local)).normalized()


def retarget(clip, avatar, name, bone_map=None, pelvis='pelvis', frames=None, in_place=False):
    """
    Bakes a Quaternius clip onto the Bip01 avatar. Rocketbox rests in an A-pose and Quaternius in a
    T-pose, so each mapped bone's world rotation is the clip's change from its own rest, applied to
    the avatar's rest turned to lie along the clip's rest direction:
        W_avatar = (W_clip R_clip^-1) A R_avatar
    where A swings the avatar bone's rest direction onto the clip bone's. Bones off the map (fingers,
    face) keep their rest pose relative to their parent. The pelvis follows the clip's pelvis offset,
    scaled by hip height.
    """
    act = clip.animation_data.action
    start, end = frames or (int(round(v)) for v in act.frame_range)
    # A sub-range (a BVH take) is keyed from frame 1, like every other clip.
    shift = 1 - start if frames else 0
    target = bpy.data.actions.new(name)
    avatar.animation_data_create()
    avatar.animation_data.action = target
    for pb in avatar.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    clip_rot = clip.matrix_world.to_quaternion()
    av_rot = avatar.matrix_world.to_quaternion()
    bip_to_ue = {v: k for k, v in (bone_map or UE_TO_BIP).items() if k in clip.data.bones}
    mapped_ue = set(bip_to_ue.values())
    mapped_bip = set(bip_to_ue)
    align = {}
    for bip, ue in bip_to_ue.items():
        ds = bone_direction(clip, clip.data.bones[ue], mapped_ue)
        dt = bone_direction(avatar, avatar.data.bones[bip], mapped_bip)
        align[bip] = dt.rotation_difference(ds)
    order = sorted(avatar.data.bones, key=lambda b: len(b.parent_recursive))
    pelvis_ue = clip.data.bones[pelvis]
    pelvis_bip = avatar.data.bones['Bip01 Pelvis']
    scene = bpy.context.scene
    # A BVH's rest pelvis sits at its origin, so scale by where the pelvis stands on the take's first frame: the whole
    # take's (frame 1, where CMU subjects stand), not the span's, or a span that starts crouched or kneeling would be
    # taken for standing height and hover a body's height off the floor.
    scene.frame_set(1 if frames else start)
    stand = clip.matrix_world @ (clip.pose.bones[pelvis].head if frames else pelvis_ue.head_local)
    scale = (avatar.matrix_world @ pelvis_bip.head_local).z / stand.z
    face = take_facing(clip) if frames else Quaternion()
    rest_loc = avatar.location.copy()
    previous = {}
    first = None
    feet = []
    for f in range(start, end + 1):
        scene.frame_set(f)
        offset = clip.matrix_world @ clip.pose.bones[pelvis].head - (stand if frames else clip.matrix_world @ pelvis_ue.head_local)
        offset = face @ offset
        if first is None:
            first = offset.copy()
        last = offset.copy()
        if in_place:
            offset.x = offset.y = 0  # keep the bob and the jump, drop the travel
        avatar.location = rest_loc + offset * scale
        avatar.keyframe_insert('location', frame=f + shift)
        posed = {}
        for b in order:
            rest = b.matrix_local if b.parent is None else b.parent.matrix_local.inverted() @ b.matrix_local
            parent = posed[b.parent.name] if b.parent and b.parent.name in posed else (None if b.parent is None else b.parent.matrix_local.to_quaternion())
            frame = rest.to_quaternion() if parent is None else parent @ rest.to_quaternion()
            if b.name in bip_to_ue:
                ue = bip_to_ue[b.name]
                w_clip = face @ clip_rot @ clip.pose.bones[ue].matrix.to_quaternion()
                r_clip = clip_rot @ clip.data.bones[ue].matrix_local.to_quaternion()
                r_av = av_rot @ b.matrix_local.to_quaternion()
                want = av_rot.inverted() @ (w_clip @ r_clip.inverted() @ align[b.name] @ r_av)
                q = frame.inverted() @ want
            else:
                q = Quaternion()
            if b.name in previous and previous[b.name].dot(q) < 0:
                q.negate()
            previous[b.name] = q
            posed[b.name] = frame @ q
            pb = avatar.pose.bones[b.name]
            pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=f + shift)
        bpy.context.view_layer.update()
        feet.append([avatar.matrix_world @ avatar.pose.bones[n].head for n in FEET])
    avatar.location = rest_loc
    target.use_fake_user = True
    avatar.animation_data.action = None
    # A BVH take had real travel (taken out above); a Quaternius clip is timed by its planted feet.
    travel = (last.xy - first.xy).length * scale if in_place else stance_speed(feet, scene.render.fps) * (end - start) / scene.render.fps
    return target, start + shift, end + shift, travel


FEET = ('Bip01 L Foot', 'Bip01 R Foot')


def take_facing(clip):
    """
    The turn about the vertical that faces a BVH take's current frame (its start) the way its rest pose faces. A CMU
    subject walks into the capture volume facing wherever the take began, so without this a clip plays turned on the
    avatar (86_14's shot came out a quarter turn to the right). Measured on the line through the hip joints.
    """
    m = clip.matrix_world
    def line(head):
        v = head('RightUpLeg') - head('LeftUpLeg')
        return math.atan2(v.y, v.x)
    rest = line(lambda n: m @ clip.data.bones[n].head_local)
    now = line(lambda n: m @ clip.pose.bones[n].head)
    angle = rest - now
    print(f'  facing turned {math.degrees(angle):.0f} deg')
    return Quaternion((0, 0, 1), angle)


def stance_speed(feet, fps):
    """
    How fast the ground would pass under an in-place clip: the distance each foot slides back while planted (within
    3 cm of the lowest it gets), over the time it is planted. Quaternius clips have no root motion, so this is the pace
    their feet are planted at (0 for clips that stand still). Used to time the strafing clips to the player's speed.
    """
    distance = 0.0
    frames = 0
    for i in range(2):
        floor = min(f[i].z for f in feet)
        for a, b in zip(feet, feet[1:]):
            if a[i].z < floor + 0.03 and b[i].z < floor + 0.03:
                d = b[i] - a[i]
                distance += (d.x * d.x + d.y * d.y) ** 0.5
                frames += 1
    speed = distance * fps / frames if frames else 0.0
    return speed if speed > 0.05 else 0.0


def clips(fbx, out, sources):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    arm, mesh = load_avatar(fbx)
    bpy.data.objects.remove(mesh)
    scene = bpy.context.scene
    fps = scene.render.fps
    info = {}
    baked = []
    for name, path in sources.items():
        quaternius = path.lower().endswith('.glb')
        if '.bvh' in path.lower():
            co, frames = import_bvh(path, fps)
            clip = co[0]
            scene.frame_start, scene.frame_end = frames
            target, start, end, travel = retarget(clip, arm, name, CMU_TO_BIP, 'Hips', frames, in_place=True)
        else:
            co = imported(lambda: bpy.ops.import_scene.gltf(filepath=path) if quaternius else bpy.ops.import_scene.fbx(filepath=path))
            clip = next(o for o in co if o.type == 'ARMATURE')
            act = clip.animation_data.action
            scene.frame_start, scene.frame_end = (int(round(v)) for v in act.frame_range)
            target, start, end, travel = (retarget if quaternius else transfer)(clip, arm, name)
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
