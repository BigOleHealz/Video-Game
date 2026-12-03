"""
Builds the Hasidic player body (civilian-33) from Rocketbox Male_Adult_15 (MIT) on its original Bip01 rig and weights:

- the embroidered cap comes off and a scalp closes the head (kippot and hats come from the accessory list);
- the knee-length kurta is repainted as a black coat (rekel) over a white shirt (collar, cuffs and the front between
  the lapels), with black trousers and shoes, keeping the cloth's own folds;
- a full beard (shells over the cheeks and chin, clumps hanging to the top of the chest), curled peyos from the
  temples, all on one alpha-tested strand texture (`m204_opacity`, so the hair colour dyes it like any hair cards);
- tzitzit: a white fringe hanging at each hip, its top wound.

New hair is weighted to the head, the tzitzit to the pelvis and thighs. Faces -Z like every character.

  python -I tools/rig/hasidic.py Male_Adult_15.fbx <materials.glb> <out.glb>

<materials.glb> is the decoded codepawl GLB of male-adult-15 (see README.md). Slim the result afterwards:
  pnpm --filter @game/assets exec tsx src/slim-character.ts slim <out.glb> assets/models/characters/civilian-33.glb
"""
import bpy, sys, math, bmesh
from mathutils import Vector
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import rocketbox as rb

FBX, MATS, OUT = sys.argv[1:4]
bpy.ops.wm.read_factory_settings(use_empty=True)
arm, mesh = rb.load_avatar(FBX)
me = mesh.data
gl = rb.imported(lambda: bpy.ops.import_scene.gltf(filepath=MATS))
by_name = {m.name.split('.')[0]: m for o in gl if o.type == 'MESH' for m in o.data.materials if m}
for slot in mesh.material_slots:
    base = slot.material.name.split('.')[0]
    old, slot.material = slot.material, by_name[base]
    bpy.data.materials.remove(old); slot.material.name = base
for o in gl: bpy.data.objects.remove(o)

W = mesh.matrix_world; Wi = W.inverted()
HEAD = [i for i,m in enumerate(me.materials) if m.name.endswith('_head')][0]
def bone(n): return arm.matrix_world @ arm.data.bones[n].head_local
head_j, leye, reye = bone('Bip01 Head'), bone('Bip01 LEye'), bone('Bip01 REye')
eyeZ = (leye.z + reye.z) / 2

bm = bmesh.new(); bm.from_mesh(me)
uvl = bm.loops.layers.uv[0]
dl = bm.verts.layers.deform.verify()
head_group = mesh.vertex_groups['Bip01 Head'].index

# 1. The kufi (an embroidered cap, separate faces over an open scalp) comes off.
def face_uv(f):
    n = len(f.loops); return sum((l[uvl].uv for l in f.loops), Vector((0, 0))) / n
kill = [f for f in bm.faces if f.material_index == HEAD and ((0.25 < face_uv(f).y < 0.37 and 0.11 < face_uv(f).x < 0.87) or (face_uv(f).x > 0.69 and face_uv(f).y < 0.28))]
bmesh.ops.delete(bm, geom=kill, context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')

# The head's back seam is split (two vertices per point): weld it so the open top has one rim.
headverts = list({v for f in bm.faces if f.material_index == HEAD for v in f.verts})
bmesh.ops.remove_doubles(bm, verts=headverts, dist=0.001)
# 2. A scalp closes the open top of the head: a dome raised off the boundary loop, painted from the hair at the side.
bnd = [e for e in bm.edges if e.is_boundary and all((W @ v.co).z > eyeZ for v in e.verts)]
# Order the loop.
nxt = {}
for e in bnd:
    a, b = e.verts; nxt.setdefault(a, []).append(b); nxt.setdefault(b, []).append(a)
start = bnd[0].verts[0]; loop = [start]; prev = None
while True:
    cur = loop[-1]; cand = [v for v in nxt[cur] if v is not prev]
    if not cand or cand[0] is start: break
    prev = cur; loop.append(cand[0])
P = [W @ v.co for v in loop]
C = Vector(((min(p.x for p in P) + max(p.x for p in P)) / 2, (min(p.y for p in P) + max(p.y for p in P)) / 2, 0))
TOP = eyeZ + 0.128
rings = 7
rimset = set(loop)
def wall_dir(v):
    below = [e.other_vert(v) for e in v.link_edges if e.other_vert(v) not in rimset]
    q = min(below, key=lambda u: (W @ u.co).z)
    return ((W @ v.co) - (W @ q.co)).normalized()
T = [wall_dir(v) for v in loop]
grid = [loop]
def bez(a, b, c, d, t):
    u = 1 - t
    return a * u**3 + b * 3 * u * u * t + c * 3 * u * t * t + d * t**3
for k in range(1, rings):
    t = k / rings
    ring = []
    for p, tan in zip(P, T):
        rise = TOP - p.z
        b0, b1 = p, p + tan * min(rise * 0.45, 0.035)
        b3 = Vector((C.x, C.y, TOP))
        b2 = Vector((C.x + (p.x - C.x) * 0.6, C.y + (p.y - C.y) * 0.6, TOP))
        ring.append(bm.verts.new(Wi @ bez(b0, b1, b2, b3, t)))
    grid.append(ring)
apex = bm.verts.new(Wi @ Vector((C.x, C.y, TOP)))
def uv_of(q):  # planar from above onto the side hair
    return Vector((0.14 + (q.x - C.x) * 0.55, 0.71 + (q.y - C.y) * 0.45))
n = len(loop)
new_faces = []
for k in range(rings - 1):
    for i in range(n):
        a, b, c, d = grid[k][i], grid[k][(i+1) % n], grid[k+1][(i+1) % n], grid[k+1][i]
        new_faces.append(bm.faces.new((a, b, c, d)))
for i in range(n):
    new_faces.append(bm.faces.new((grid[-1][i], grid[-1][(i+1) % n], apex)))
for f in new_faces:
    f.material_index = HEAD; f.smooth = True
    for l in f.loops: l[uvl].uv = uv_of(W @ l.vert.co)
# The dome's normals should face out: compare with the direction from the centre.
f0 = new_faces[0]; f0.normal_update()
if f0.normal.dot((W @ f0.calc_center_median()) - C) * 1 < 0 and (W.to_3x3() @ f0.normal).dot((W @ f0.calc_center_median()) - C) < 0:
    for f in new_faces: f.normal_flip()
for ring in grid[1:] + [[apex]]:
    for v in ring:
        v[dl].clear(); v[dl][head_group] = 1.0


# 3. Repaint the body texture: the kurta becomes a long black coat (rekel) over a white shirt, the trousers and shoes black.
import numpy as np
BODY = [i for i,m in enumerate(me.materials) if m.name.endswith('_body')][0]
def tex_image(mat):
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image and 'color' in n.image.name.lower(): return n.image
    return next(n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'normal' not in n.image.name.lower())
body_img = tex_image(me.materials[BODY])
body_img.scale(1024, 1024)
S = 1024
px = np.array(body_img.pixels[:], dtype=np.float32).reshape(S, S, 4)
src = px.copy()
groups = {g.index: g.name for g in mesh.vertex_groups}
def wsum(v, pat):
    return sum(w for g, w in v[dl].items() if any(p in groups[g] for p in pat))
cls = np.zeros((S, S), np.int8)        # 0 uncovered, 1 coat, 2 shirt, 3 skin, 4 shoe, 5 trousers
pos = np.zeros((S, S, 3), np.float32)
bm.faces.ensure_lookup_table()
tris = bm.calc_loop_triangles()
for tri in tris:
    f = tri[0].face
    if f.material_index != BODY: continue
    vs = [l.vert for l in tri]
    hand = sum(wsum(v, ('Hand', 'Finger')) for v in vs) / 3
    foot = sum(wsum(v, ('Foot', 'Toe')) for v in vs) / 3
    P3 = np.array([tuple(W @ v.co) for v in vs], np.float32)
    zc = P3[:, 2].mean()
    base = 3 if hand > 0.5 else (4 if foot > 0.5 and zc < 0.14 else 1)
    uvs = np.array([tuple(l[uvl].uv) for l in tri], np.float32) * S
    # Blender image rows start at the bottom, like v.
    x0, y0 = np.floor(uvs.min(0)).astype(int); x1, y1 = np.ceil(uvs.max(0)).astype(int)
    x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, S - 1), min(y1, S - 1)
    if x1 < x0 or y1 < y0: continue
    gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
    (ax, ay), (bx, by), (cx_, cy_) = uvs
    den = (by - cy_) * (ax - cx_) + (cx_ - bx) * (ay - cy_)
    if abs(den) < 1e-9: continue
    l0 = ((by - cy_) * (gx - cx_) + (cx_ - bx) * (gy - cy_)) / den
    l1 = ((cy_ - ay) * (gx - cx_) + (ax - cx_) * (gy - cy_)) / den
    l2 = 1 - l0 - l1
    e = -0.6 / max(1.0, (x1 - x0))
    inside = (l0 >= e) & (l1 >= e) & (l2 >= e)
    if not inside.any(): continue
    p = l0[..., None] * P3[0] + l1[..., None] * P3[1] + l2[..., None] * P3[2]
    sub_c = cls[y0:y1 + 1, x0:x1 + 1]; sub_p = pos[y0:y1 + 1, x0:x1 + 1]
    sub_c[inside] = base; sub_p[inside] = p[inside]
# Regions by where a texel sits on the body (m, the model faces -Y).
X, Y, Z = pos[..., 0], pos[..., 1], pos[..., 2]
coat = cls == 1
neck = ((Z > 1.505) & (np.hypot(X, Y - 0.005) < 0.082) & ((Y < 0.02) | (Z > 1.512))) | ((Z > 1.47) & (np.hypot(X, Y - 0.005) < 0.075) & (Y < -0.03))
vee = (Y < -0.04) & (Z > 1.27) & (np.abs(X) < 0.01 + (Z - 1.27) * 0.42)
cls[coat & (neck | vee)] = 2
cls[coat & (Z < 0.62)] = 5           # under the coat's hem
luma = 0.299 * src[..., 0] + 0.587 * src[..., 1] + 0.114 * src[..., 2]
cls[(cls == 4) & (luma > 0.42)] = 5   # the white trouser hems over the shoes
cloth = (cls == 1) | (cls == 2) | (cls == 5)
med = float(np.median(luma[cloth]))
shade = np.clip(luma / max(med, 1e-3), 0.35, 1.6)
def put(mask, rgb, k=1.0):
    px[mask, 0] = np.clip(rgb[0] * (1 + (shade[mask] - 1) * k), 0, 1)
    px[mask, 1] = np.clip(rgb[1] * (1 + (shade[mask] - 1) * k), 0, 1)
    px[mask, 2] = np.clip(rgb[2] * (1 + (shade[mask] - 1) * k), 0, 1)
# Uncovered texels (the atlas's gutters) take the coat, so mips never bleed white round the coat's seams.
put((cls == 1) | (cls == 0) & (luma > 0.3), (0.075, 0.075, 0.085), 1.6)
put(cls == 5, (0.06, 0.06, 0.065), 1.4)
put(cls == 2, (0.92, 0.92, 0.9), 0.9)
shoe = cls == 4
px[shoe, :3] = np.clip(src[shoe, :3].mean(-1, keepdims=True) * 0.28 + 0.01, 0, 1)
# Grow the shirt a couple of texels into the gutter.
sh = cls == 2
for _ in range(2):
    g = sh.copy(); g[1:] |= sh[:-1]; g[:-1] |= sh[1:]; g[:, 1:] |= sh[:, :-1]; g[:, :-1] |= sh[:, 1:]
    grow = g & (cls == 0); px[grow] = px[np.where(sh)][0] if sh.any() else px[grow]; sh = g
body_img.pixels[:] = px.ravel()
body_img.pack()

# 4. Hair: a full beard, peyos and the scalp's hair stay on the head; all of it on one alpha-tested strand texture.
from mathutils.bvhtree import BVHTree
HS = 512
_np_sin = lambda q: float(np.sin(np.pi * min(1.0, max(0.0, q)))) ** 0.7
rng = np.random.default_rng(7)
hair_px = np.zeros((HS, HS, 4), np.float32)
H2 = HS // 2
def strands(n, x_lo, x_hi, y_lo, y_hi, wrap, envelope=None):
    rows = np.arange(y_lo, y_hi)
    for k in range(n):
        x0 = rng.uniform(x_lo, x_hi); amp = rng.uniform(0.5, 2.5); fr = rng.uniform(0.02, 0.07); ph = rng.uniform(0, 6.3)
        drift = rng.uniform(-0.05, 0.05); wid = rng.uniform(0.7, 1.15); shade = rng.uniform(0.55, 1.4)
        e = 1.0
        if envelope is not None:
            e = envelope((x0 - x_lo) / (x_hi - x_lo))
            if rng.uniform() > e ** 0.5: continue
        # Tips (v 0, the bottom rows) end unevenly; a clump's edge strands end sooner, so it comes to a point.
        tip = y_lo + int((rng.uniform(0, 0.25) + (0.45 * (1 - e) if envelope is not None else 0)) * (y_hi - y_lo)) if not wrap else y_lo - 1
        xs = x0 + amp * np.sin(rows * fr + ph) + drift * (rows - y_lo)
        if envelope is not None:   # strands draw together toward the tip
            mid = (x_lo + x_hi) / 2
            pull = np.clip((y_hi - rows) / (y_hi - y_lo), 0, 1) ** 2 * 0.35
            xs = xs + (mid - xs) * pull
        for dx in range(-2, 3):
            cols = np.floor(xs).astype(int) + dx
            a = np.clip(wid + 0.5 - np.abs(cols + 0.5 - xs), 0, 1)
            a[rows < tip] = 0
            if not wrap: a *= np.clip((rows - tip) / 14.0, 0, 1) * np.clip((y_hi - 1 - rows) / 12.0, 0, 1)
            cols = (cols - x_lo) % (x_hi - x_lo) + x_lo
            cur = hair_px[rows, cols, 3]
            hair_px[rows, cols, 3] = np.maximum(cur, a)
            col = np.array([0.075, 0.055, 0.042]) * shade
            hair_px[rows, cols, :3] = np.where((a > cur)[:, None], col, hair_px[rows, cols, :3])
strands(260, 0, HS, H2, HS, True)                                   # v 0.5..1: tileable, for the shells
for c in range(4):                                                  # v 0..0.5: four clumps, roots at v 0.5
    strands(150, c * 128 + 2, c * 128 + 126, 0, H2, False, envelope=lambda q: max(0.0, _np_sin(q)))
hair_px[..., :3] = np.where(hair_px[..., 3:4] > 0, hair_px[..., :3], np.array([0.07, 0.052, 0.04]))
hair_img = bpy.data.images.new('m204_opacity', HS, HS, alpha=True)
hair_img.pixels[:] = hair_px.ravel()
hair_img.pack()
hair_mat = bpy.data.materials.new('m204_opacity')
hair_mat.use_nodes = True
nt = hair_mat.node_tree; bsdf = nt.nodes['Principled BSDF']
tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = hair_img
nt.links.new(tn.outputs['Color'], bsdf.inputs['Base Color']); nt.links.new(tn.outputs['Alpha'], bsdf.inputs['Alpha'])
bsdf.inputs['Roughness'].default_value = 0.62
try: hair_mat.blend_method = 'CLIP'
except Exception: pass
try: hair_mat.surface_render_method = 'DITHERED'
except Exception: pass
hair_mat.use_backface_culling = False
me.materials.append(hair_mat)
HAIR = len(me.materials) - 1
gid = {g.name: g.index for g in mesh.vertex_groups}
def weigh(v, ws):
    v[dl].clear()
    for n, w in ws.items(): v[dl][gid[n]] = w

bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
headfaces = [f for f in bm.faces if f.material_index == HEAD]
def in_beard(c, drop=0.0):
    x, y, z = c; ax = abs(x)
    if y > -0.004: return False                       # behind the front of the ears
    top = 1.676 if y > -0.075 else min(1.66, 1.627 + 0.5 * max(0.0, ax - 0.022))
    if z > top - drop or z < 1.515: return False
    if z < 1.556 and (ax > 0.058 or y > -0.02): return False
    if ax < 0.024 and 1.595 < z < 1.612 and y < -0.11: return False   # the lips stay bare
    return True
beard = [f for f in headfaces if in_beard(W @ f.calc_center_median())]
def thick(p):
    x, y, z = p
    t = 0.004 + 0.021 * min(1.0, max(0.0, (1.625 - z) / 0.075))
    if abs(x) < 0.035 and z > 1.606 and y < -0.1: t = 0.007         # the moustache
    if y > -0.06 and z > 1.63: t = 0.004                           # sideburns, thin up to the peyos
    return t
import math as _m
def wrap_uv(p, off):
    a = _m.atan2(p.x, -p.y)
    return Vector(((a / _m.pi) * 1.6 + off, 0.53 + min(0.45, max(0.0, (p.z - 1.50) * 2.6))))
vnorm = {}
for f in beard:
    for v in f.verts:
        vnorm[v] = v.normal.copy()
src_verts = list(vnorm)
for li, frac in enumerate((0.15, 0.45, 0.75, 1.0)):
    new = {}
    for v in src_verts:
        p = W @ v.co
        n = (W.to_3x3() @ vnorm[v]).normalized()
        q = p + n * thick(p) * frac
        nv = bm.verts.new(Wi @ q)
        nv[dl].clear()
        for g, w in v[dl].items(): nv[dl][g] = w
        new[v] = nv
    # Each layer stops a little lower on the cheeks than the one under it, so the beard thins out at its edge.
    for f in [f for f in beard if in_beard(W @ f.calc_center_median(), li * 0.007)]:
        try:
            nf = bm.faces.new([new[v] for v in f.verts])
        except ValueError:
            continue
        nf.material_index = HAIR; nf.smooth = True
        for l in nf.loops: l[uvl].uv = wrap_uv(W @ l.vert.co, li * 0.37)

# The beard's length: three lofted sheets hanging from the jaw to the top of the chest, in front of the collar.
tree = BVHTree.FromBMesh(bm)
def surface(origin, direction):
    o = Wi @ origin; d = (Wi.to_3x3() @ direction).normalized()
    hit = tree.ray_cast(o, d)
    return (W @ hit[0]) if hit[0] is not None else None
axis = Vector((0.0, -0.02, 0.0))
def jaw_point(theta, z):
    d = Vector((_m.sin(theta), -_m.cos(theta), 0.0))
    far = Vector((axis.x, axis.y, z)) + d * 0.4
    return surface(far, -d)
chest = [surface(Vector((x, -0.5, z)), Vector((0, 1, 0))) for x in (-0.03, 0, 0.03) for z in (1.42, 1.45, 1.48)]
chest_y = min(p.y for p in chest if p is not None)
def clump(root, down, outward, width, length, column, bulge, weights):
    """A hanging card of hair: roots at `root`, falling along `down`, its face toward `outward`; a clump column's uv."""
    segs = 5
    across = down.cross(outward).normalized() * (width / 2)
    verts = []
    for j in range(segs + 1):
        t = j / segs
        p = root + down * (length * t) + outward * (bulge * _m.sin(t * _m.pi * 0.8))
        a_ = bm.verts.new(Wi @ (p - across * (1 - 0.25 * t))); b_ = bm.verts.new(Wi @ (p + across * (1 - 0.25 * t)))
        weigh(a_, weights); weigh(b_, weights)
        verts.append((a_, b_))
    u0, u1 = column * 0.25 + 0.004, column * 0.25 + 0.246
    for j in range(segs):
        f = bm.faces.new((verts[j][0], verts[j][1], verts[j + 1][1], verts[j + 1][0]))
        f.material_index = HAIR; f.smooth = True
        for l, (q, jj) in zip(f.loops, ((0, j), (1, j), (1, j + 1), (0, j + 1))):
            l[uvl].uv = Vector((u0 if q == 0 else u1, 0.495 - jj / segs * 0.49))
# The beard's length: clumps hanging from the jaw and chin in two staggered layers, longest at the front.
n_clumps = 15
for layer, (off, zlift, lenk) in enumerate(((0.006, 0.0, 1.0), (0.018, 0.012, 0.86), (0.026, 0.026, 0.62))):
    for i in range(n_clumps):
        u = -1 + 2 * (i + 0.5 * (layer % 2)) / (n_clumps - 1 + 0.5 * (layer % 2))
        u = max(-1.0, min(1.0, u))
        th = u * _m.radians(76)
        z = 1.578 + 0.04 * u * u + zlift
        hit = jaw_point(th, z)
        if hit is None: continue
        radial = Vector((hit.x - axis.x, hit.y - axis.y, 0)).normalized()
        root = hit + radial * off
        length = (0.035 + 0.135 * (1 - u * u) ** 0.9) * lenk * (0.9 + 0.2 * ((i * 7 + layer * 3) % 5) / 4)
        # Falls straight down at the front, angling in toward the chin at the sides.
        down = (Vector((0, 0, -1)) - radial * 0.12 + Vector((-hit.x * 2.2, 0, 0))).normalized()
        clump(root, down, radial, 0.045 - 0.012 * abs(u), length, (i + layer) % 4, 0.012 * (1 - abs(u)), {'Bip01 Head': 1.0})

# Peyos: a corkscrew lock each side, from the temple in front of the ear to below the jaw, clear of the beard.
def peyah(side):
    segs = 60
    pts, axes = [], []
    for k in range(segs + 1):
        t = k / segs
        c = Vector((side * (0.087 + 0.02 * _m.sin(min(1, t * 1.5) * _m.pi / 2)), -0.05 - 0.008 * t, 1.684 - 0.15 * t))
        curl = min(1.0, max(0.0, (t - 0.15) / 0.15))
        r = 0.007 * curl * (1 - 0.3 * t)
        a = t * 3.0 * 2 * _m.pi
        radial = Vector((side * _m.cos(a), _m.sin(a), 0))
        pts.append(c + radial * r); axes.append(radial if curl > 0.05 else Vector((side, 0, 0)))
    for cross in (0, 1):
        rowsv = []
        for k, p in enumerate(pts):
            t = k / segs
            fwd = (pts[min(k + 1, segs)] - pts[max(k - 1, 0)]).normalized()
            w = axes[k] - fwd * axes[k].dot(fwd)
            if cross: w = fwd.cross(w)
            w = w.normalized() * (0.007 * (1 - 0.35 * t) + 0.002)
            a_ = bm.verts.new(Wi @ (p - w)); b_ = bm.verts.new(Wi @ (p + w))
            weigh(a_, {'Bip01 Head': 1.0}); weigh(b_, {'Bip01 Head': 1.0})
            rowsv.append((a_, b_))
        col = (2 if side > 0 else 0) + cross
        for k in range(segs):
            f = bm.faces.new((rowsv[k][0], rowsv[k][1], rowsv[k + 1][1], rowsv[k + 1][0]))
            f.material_index = HAIR; f.smooth = True
            for l, (kk, q) in zip(f.loops, ((k, 0), (k, 1), (k + 1, 1), (k + 1, 0))):
                l[uvl].uv = Vector((col * 0.25 + (0.03 if q == 0 else 0.22), 0.495 - kk / segs * 0.49))
peyah(1); peyah(-1)

# 5. Tzitzit: a white fringe hanging at each hip over the coat, its top wound and knotted.
# The strings sample the shirt's white (an inner texel, away from its edges).
sh2 = cls == 2
inner = sh2.copy()
for dy in range(-4, 5):
    for dx in range(-4, 5):
        inner &= np.roll(np.roll(sh2, dy, 0), dx, 1)
iy, ix = np.argwhere(inner)[len(np.argwhere(inner)) // 2]
wuv = Vector(((ix + 0.5) / S, (iy + 0.5) / S))
tree = BVHTree.FromBMesh(bm)
def strip(points, width, normal_of, weights_of):
    vs = []
    for k, p in enumerate(points):
        n = normal_of(p)
        nxt = points[min(k + 1, len(points) - 1)] - points[max(k - 1, 0)]
        across = nxt.cross(n).normalized() * (width / 2)
        a = bm.verts.new(Wi @ (p - across)); b = bm.verts.new(Wi @ (p + across))
        weigh(a, weights_of(p)); weigh(b, weights_of(p))
        vs.append((a, b))
    for k in range(len(vs) - 1):
        f = bm.faces.new((vs[k][0], vs[k][1], vs[k + 1][1], vs[k + 1][0]))
        f.material_index = BODY; f.smooth = True
        for l in f.loops: l[uvl].uv = wuv
for side in (1, -1):
    th = _m.radians(62)
    d = Vector((side * _m.sin(th), -_m.cos(th), 0))
    thigh = 'Bip01 L Thigh' if side > 0 else 'Bip01 R Thigh'
    def on_coat(z, sidewise=0.0):
        dd = (d + Vector((-d.y, d.x, 0)) * sidewise).normalized()
        o = Vector((0, 0, z)) + dd * 0.6
        hit = surface(o, -dd)
        return hit + dd * 0.006, dd
    def weights_of(p):
        t = min(1.0, max(0.0, (0.99 - p.z) / 0.32))
        return {'Bip01 Pelvis': 1 - 0.75 * t, thigh: 0.75 * t}
    for s_i in range(8):
        spread = (s_i - 3.5) * 0.028
        pts = []
        length = 0.27 + 0.03 * ((s_i * 37) % 5) / 5
        for k in range(10):
            z = 0.99 - length * k / 9
            p, dd = on_coat(z, spread * (0.5 + 0.5 * k / 9))
            pts.append(p)
        strip(pts, 0.0028, lambda p, dd=d: dd, weights_of)
    # The wound top (the knots and windings), a little wider and standing proud of the strings.
    pts = []
    for k in range(5):
        z = 0.99 - 0.09 * k / 4
        p, dd = on_coat(z, 0.0)
        pts.append(p + dd * 0.002)
    strip(pts, 0.011, lambda p, dd=d: dd, weights_of)
bm.to_mesh(me); bm.free()
bpy.context.view_layer.objects.active = mesh
try:
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
except RuntimeError:
    pass
for im in list(bpy.data.images):
    if not im.packed_file: bpy.data.images.remove(im)
root = bpy.data.objects.new('character', None)
bpy.context.scene.collection.objects.link(root)
root.rotation_euler = (0, 0, math.pi)
arm.parent = root
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=False, export_skins=True, export_yup=True)
