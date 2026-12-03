import * as THREE from 'three/webgpu';
import { GUEST_FLOOR, GUEST_ROOM, LOBBY_CEILING, MAINLAND, TOWERS, towerAction, type RoomKind, type TowerRoom } from '@game/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { disposeObject } from './assets';
import { pressHint } from './input-hints';

/** What Use does here at a hero tower, as a line for the player; null when nothing. Pure, so it is unit-tested. */
export function towerPrompt(x: number, z: number, touch: boolean, y = 0): string | null {
  const action = towerAction(x, z, y);
  if (!action) return null;
  return `${pressHint('use', touch)} to take the lift to ${action.kind === 'down' ? 'the lobby' : action.to.label}`;
}

const std = (color: number, roughness = 0.7, metalness = 0, emissive = 0x000000, emissiveIntensity = 1): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, emissive, emissiveIntensity });

interface Palette {
  floor: THREE.Material;
  wall: THREE.Material;
  ceiling: THREE.Material;
  /** Furniture lower than a metre (desks, sofas, tables). */
  low: THREE.Material;
  /** Counters and anything waist high or more. */
  high: THREE.Material;
  /** Full-height columns. */
  column: THREE.Material;
}

function palette(kind: RoomKind): Palette {
  switch (kind) {
    case 'corridor':
      return { floor: std(0x5a2f34, 0.95), wall: std(0xcbbd9f, 0.85), ceiling: std(0xefe9dc, 0.9), low: std(0x5a3a22, 0.5), high: std(0x5a3a22, 0.5), column: std(0xcbbd9f, 0.85) };
    case 'suite':
      return { floor: std(0x8a6a4a, 0.4), wall: std(0xe8e1d4, 0.85), ceiling: std(0xf4f0e8, 0.9), low: std(0xcfc5b2, 0.95), high: std(0x3b2a1c, 0.4), column: std(0xe8e1d4, 0.85) };
    case 'office':
      return { floor: std(0x5c6066, 0.95), wall: std(0xe4e5e2, 0.85), ceiling: std(0xf0f1ee, 0.9), low: std(0xd8d2c4, 0.5), high: std(0x2b2d30, 0.4, 0.3), column: std(0xc9cbc8, 0.6) };
  }
}

/**
 * One hero-tower room, built when the local player is in it and disposed when they leave (only one room is ever
 * drawn, so a phone pays for one at a time). The rooms are pocket rooms at street level, so a real skyline view
 * isn't possible: the window walls get lit blinds (offices) or sheer curtains (hotel), which read as daylight
 * outside without showing a wrong view.
 */
export class TowerRoomView {
  readonly group = new THREE.Group();
  private readonly textures: THREE.Texture[] = [];

  /** `view`: what the real tower sees out of this floor's windows (captureTowerViews), drawn behind the glass. */
  constructor(readonly room: TowerRoom, lights: boolean, view?: THREE.Texture) {
    const { x: CX, z: CZ, hx: HX, hz: HZ, height: H, kind } = room;
    const tower = TOWERS.find((t) => t.id === room.tower)!;
    const p = palette(kind);
    const g = this.group;
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, shadow = false): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.receiveShadow = shadow;
      m.castShadow = shadow;
      g.add(m);
      return m;
    };
    box(HX * 2, 0.04, HZ * 2, CX, 0.02, CZ, p.floor);
    box(HX * 2 + 0.6, 0.2, HZ * 2 + 0.6, CX, H + 0.1, CZ, p.ceiling);
    box(HX * 2, H, 0.3, CX, H / 2, CZ - HZ - 0.15, p.wall);
    box(0.3, H, HZ * 2, CX - HX - 0.15, H / 2, CZ, p.wall);
    box(0.3, H, HZ * 2, CX + HX + 0.15, H / 2, CZ, p.wall);
    const southWindows = kind === 'suite' || kind === 'office';
    if (!southWindows) box(HX * 2, H, 0.3, CX, H / 2, CZ + HZ + 0.15, p.wall);
    const skirting = std(0x2a2522, 0.6);
    for (const s of [-1, 1]) box(0.04, 0.12, HZ * 2, CX + s * (HX - 0.02), 0.06, CZ, skirting);
    box(HX * 2, 0.12, 0.04, CX, 0.06, CZ - HZ + 0.02, skirting);

    // The south side: a lit window wall behind blinds or curtains.
    if (southWindows) {
      if (view) {
        // The captured view, unlit: it already holds the outside's light.
        // A render target samples upside down on a plane's UVs (three keeps this the same on both backends), so flip V.
        const paneGeometry = new THREE.PlaneGeometry(HX * 2, H);
        const uv = paneGeometry.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
        const pane = new THREE.Mesh(paneGeometry, new THREE.MeshBasicNodeMaterial({ map: view }));
        pane.position.set(CX, H / 2, CZ + HZ + 0.15);
        pane.rotation.y = Math.PI;
        g.add(pane);
      } else box(HX * 2, H, 0.1, CX, H / 2, CZ + HZ + 0.2, std(0xf3f1ea, 0.9, 0, 0xfff6e2, 1.1));
      const mullion = std(0x1c1d1f, 0.4, 0.6);
      const bays = Math.max(2, Math.round((HX * 2) / 2.4));
      for (let i = 0; i <= bays; i++) box(0.08, H, 0.12, CX - HX + (i * HX * 2) / bays, H / 2, CZ + HZ + 0.08, mullion);
      box(HX * 2, 0.1, 0.14, CX, H - 0.05, CZ + HZ + 0.08, mullion);
      if (view) {
        // Blinds pulled right up, or curtains gathered at the ends, so the view shows.
        const cloth = std(kind === 'office' ? 0xe7e4dc : 0xf2ece0, 0.95);
        if (kind === 'office') box(HX * 2 - 0.2, 0.3, 0.06, CX, H - 0.3, CZ + HZ - 0.05, cloth);
        else for (const sx of [-1, 1]) box(0.7, H - 0.2, 0.25, CX + sx * (HX - 0.4), (H - 0.2) / 2 + 0.05, CZ + HZ - 0.15, cloth);
      } else if (kind === 'office') {
        // Venetian blinds, half drawn: slats in one merged mesh per room.
        const slats: THREE.BufferGeometry[] = [];
        for (let y = H - 0.25; y > H * 0.45; y -= 0.09) {
          const s = new THREE.BoxGeometry(HX * 2 - 0.2, 0.05, 0.005);
          s.rotateX(-0.5);
          s.translate(CX, y, CZ + HZ - 0.04);
          slats.push(s);
        }
        const merged = mergeGeometries(slats)!;
        for (const s of slats) s.dispose();
        g.add(new THREE.Mesh(merged, std(0xe7e4dc, 0.6, 0, 0xffffff, 0.12)));
      } else {
        // Sheer curtains, gathered at the ends of each bay.
        const sheer = new THREE.MeshStandardNodeMaterial({ color: 0xf6f1e6, roughness: 1, transparent: true, opacity: 0.55, emissive: 0xfff3dc, emissiveIntensity: 0.35, side: THREE.DoubleSide });
        const w = HX * 2;
        const geo = new THREE.PlaneGeometry(w, H - 0.2, 96, 1);
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin((pos.getX(i) / w) * Math.PI * 48) * 0.05);
        geo.computeVertexNormals();
        const curtain = new THREE.Mesh(geo, sheer);
        curtain.position.set(CX, (H - 0.2) / 2 + 0.05, CZ + HZ - 0.12);
        curtain.rotation.y = Math.PI;
        g.add(curtain);
      }
    }

    // The lift on the north wall: steel doors, a frame and the floor readout.
    const steel = std(0xb8bcc0, 0.25, 0.9);
    box(2.2, 2.5, 0.08, room.lift.x, 1.25, CZ - HZ + 0.04, steel);
    box(0.04, 2.5, 0.1, room.lift.x, 1.25, CZ - HZ + 0.05, std(0x2a2b2d, 0.3, 0.5));
    box(2.6, 0.14, 0.12, room.lift.x, 2.57, CZ - HZ + 0.06, std(0x3a3532, 0.4, 0.4));
    const next = tower.rooms[tower.rooms.indexOf(room) + 1];
    this.sign([String(room.floor), next ? `▲ ${next.floor}` : '▼ L'], '#ffb347', room.lift.x, 2.9, CZ - HZ + 0.02, 0.8, 0.4, 0);

    // Room dressing by kind: corridor doors, office ceiling grid.
    if (kind === 'corridor') {
      const door = std(0x4a2f1c, 0.5);
      const plate = std(0xc8a35a, 0.3, 0.9);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const z = CZ - HZ + 3.2 + i * 3.6;
          box(0.06, 2.2, 1, CX + s * (HX - 0.03), 1.1, z, door);
          box(0.02, 0.12, 0.2, CX + s * (HX - 0.07), 1.5, z, plate);
        }
      }
    }
    const panel = std(0xffffff, 0.9, 0, 0xfff4e0, kind === 'office' ? 1.8 : 1.3);
    const panels = kind === 'corridor' ? 4 : Math.max(2, Math.round(HX / 2.5));
    for (let i = 0; i < panels; i++) {
      if (kind === 'corridor') box(0.6, 0.03, 0.6, CX, H - 0.015, CZ - HZ + 2 + (i * (HZ * 2 - 4)) / (panels - 1), panel);
      else for (const s of [-0.4, 0.4]) box(1.2, 0.03, 0.6, CX - HX + ((i + 0.5) * HX * 2) / panels, H - 0.015, CZ + s * HZ, panel);
    }

    // Furniture: the same boxes the server collides with, dressed by height.
    for (const b of room.props) {
      const mat = b.h >= H - 0.01 ? p.column : b.h >= 1 ? p.high : p.low;
      box(b.hx * 2, b.h, b.hz * 2, CX + b.x, b.h / 2, CZ + b.z, mat, true);
      if (kind === 'office' && b.h < 1 && b.hx > 1) {
        // A monitor on each side of a desk pair.
        const screen = std(0x111214, 0.3, 0.2, 0x223344, 0.6);
        for (const s of [-0.5, 0.5]) box(0.55, 0.35, 0.04, CX + b.x + s * b.hx, b.h + 0.22, CZ + b.z, screen);
      }
    }

    if (lights) {
      const n = Math.max(1, Math.round(HZ * HX / 40));
      for (let i = 0; i < n; i++) {
        const light = new THREE.PointLight(kind === 'office' ? 0xf4f6ff : 0xffe2b8, 35, Math.max(HX, HZ) * 2, 2);
        light.position.set(CX - HX + ((i + 0.5) * HX * 2) / n, H - 0.6, CZ);
        g.add(light);
      }
    } else {
      const light = new THREE.PointLight(0xfff0dc, 40, Math.max(HX, HZ) * 2.5, 2);
      light.position.set(CX, H - 0.6, CZ);
      g.add(light);
    }
  }

  private sign(lines: string[], color: string, x: number, y: number, z: number, w: number, h: number, yaw: number): void {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.round((512 * h) / w);
    const c = canvas.getContext('2d')!;
    c.fillStyle = color;
    c.font = `600 ${Math.round(canvas.height / (lines.length + 0.6))}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    lines.forEach((line, i) => c.fillText(line, 256, ((i + 1) * canvas.height) / (lines.length + 1)));
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicNodeMaterial({ map: tex, transparent: true }));
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    this.group.add(m);
  }

  dispose(): void {
    this.group.traverse(disposeObject);
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}

/**
 * The hero towers' street fronts and lift cores: a canopy with the tower's name over each street doorway (the walk-in
 * lobby's own, open), and in each lobby the lift core players ride up from: clad in stone, brushed-steel doors on its
 * north face and the floors it serves over them. Always loaded (they sit at the spawn block), so every tower's pieces
 * are merged into two draws: the solid parts (vertex-coloured) and the signs (one canvas, two rows per tower).
 */
export function towerDoors(): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const solids: THREE.BufferGeometry[] = [];
  const signs: THREE.BufferGeometry[] = [];
  const rowHeight = 96;
  const rows = TOWERS.length * 2;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = rowHeight * rows;
  const c = canvas.getContext('2d')!;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const place = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  /** Matte stone (the hotel's travertine band and plinth): vertex-coloured like `solid`, in its own non-metal draw. */
  const stones: THREE.BufferGeometry[] = [];
  const solid = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, yaw: number, into = solids): void => {
    turn.setFromAxisAngle(up, yaw);
    place.compose(new THREE.Vector3(x, y, z), turn, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(place);
    tint.setHex(color, THREE.SRGBColorSpace);
    const n = geo.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([tint.r, tint.g, tint.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    into.push(geo);
  };
  /** Row `row` of the shared canvas on a w x h plane (canvas rows run down from the top; uv v runs up). */
  const sign = (row: number, w: number, h: number, x: number, y: number, z: number, yaw: number): void => {
    const geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / rows);
    turn.setFromAxisAngle(up, yaw);
    place.compose(new THREE.Vector3(x, y, z), turn, new THREE.Vector3(1, 1, 1));
    signs.push(geo.applyMatrix4(place));
  };
  /** A lit square facing down (a downlight), from the left end of a canvas row painted warm white. */
  const glow = (row: number, size: number, x: number, y: number, z: number): void => {
    const geo = new THREE.PlaneGeometry(size, size).rotateX(Math.PI / 2);
    const uv = geo.getAttribute('uv');
    for (let k = 0; k < uv.count; k++) uv.setXY(k, 0.02 + uv.getX(k) * 0.06, 1 - (row + 0.3 + uv.getY(k) * 0.4) / rows);
    signs.push(geo.translate(x, y, z));
  };
  TOWERS.forEach((t, i) => {
    const { door, core } = t;
    const gold = t.id === 'maravela';
    // The street front: a canopy over the doorway and the name above it, on the face (a plane facing out of it).
    const face = door.x + door.out * 0.17;
    const outward = door.out > 0 ? Math.PI / 2 : -Math.PI / 2;
    if (gold) {
      // The hotel's porte-cochere: a deep bronze canopy cantilevered from the facade, gold edges, lit underneath,
      // with the name standing on its front edge.
      const depth = 2.7;
      const span = 6.4;
      const y = 3.5;
      const fascia = 0.5;
      solid(new THREE.BoxGeometry(span, 0.2, depth), 0x2a2018, face + door.out * (depth / 2), y + 0.1, door.z, outward);
      solid(new THREE.BoxGeometry(span + 0.06, fascia, 0.08), 0x2a2018, face + door.out * (depth + 0.04), y + fascia / 2 - 0.05, door.z, outward);
      solid(new THREE.BoxGeometry(span + 0.1, 0.04, 0.1), 0xc8a35a, face + door.out * (depth + 0.05), y - 0.05, door.z, outward);
      // Downlights in its soffit (lit: they take the white patch in the sign canvas's spare row).
      for (let k = 0; k < 6; k++) glow(i * 2 + 1, 0.16, face + door.out * (0.6 + (k % 2) * 1.5), y - 0.006, door.z + (Math.floor(k / 2) - 1) * 2);
      c.fillStyle = '#fff3dc';
      c.fillRect(0, (i * 2 + 1) * rowHeight, 64, rowHeight);
      c.font = '600 44px "Didot", "Bodoni 72", Georgia, serif';
      c.fillStyle = '#e8c87e';
      c.fillText(t.name.toUpperCase().split('').join(String.fromCharCode(8202)), 256, i * 2 * rowHeight + 52);
      sign(i * 2, 5.2, 0.4, face + door.out * (depth + 0.085), y + fascia / 2 - 0.05, door.z, outward);
      // The podium: a travertine band at the first floor's slab, round the whole building.
      const hb = MAINLAND.buildings.find((f) => f.id === t.building)!;
      const [bx0, bx1, bz0, bz1] = [hb.x - hb.w / 2, hb.x + hb.w / 2, hb.z - hb.d / 2, hb.z + hb.d / 2];
      const ring = (y0: number, y1: number, proud: number, color: number, into: THREE.BufferGeometry[]): void => {
        const h = y1 - y0;
        const ym = (y0 + y1) / 2;
        solid(new THREE.BoxGeometry(hb.w + 2 * proud, h, proud), color, hb.x, ym, bz0 - proud / 2, 0, into);
        solid(new THREE.BoxGeometry(hb.w + 2 * proud, h, proud), color, hb.x, ym, bz1 + proud / 2, 0, into);
        solid(new THREE.BoxGeometry(proud, h, hb.d), color, bx0 - proud / 2, ym, hb.z, 0, into);
        solid(new THREE.BoxGeometry(proud, h, hb.d), color, bx1 + proud / 2, ym, hb.z, 0, into);
      };
      ring(4.2, 4.75, 0.12, 0xe6d6b8, stones);
    } else {
      solid(new THREE.BoxGeometry(4.2, 0.12, 1.6), 0x1c1d1f, face + door.out * 0.8, 3.35, door.z, outward);
      solid(new THREE.BoxGeometry(4.3, 0.08, 0.06), 0x9aa0a6, face + door.out * 1.6, 3.35, door.z, outward);
      c.font = '600 56px system-ui, sans-serif';
      c.fillStyle = '#e6eaee';
      c.fillText(t.name.toUpperCase(), 256, i * 2 * rowHeight + 50);
      sign(i * 2, 4, 0.75, face + door.out * 0.02, 3.9, door.z, outward);
    }

    // The lift core, floor to ceiling, and on its north face the doors, their surround and the floors over them. The
    // hotel's is clad and fitted out by its lobby (hotel-lobby.ts) when you come near: here it is only the box.
    const w = core.x1 - core.x0;
    const d = core.z1 - core.z0;
    const x = (core.x0 + core.x1) / 2;
    const n = core.z0;
    solid(new THREE.BoxGeometry(w, LOBBY_CEILING, d), gold ? 0xd9cdb6 : 0xb9bcc0, x, LOBBY_CEILING / 2, (core.z0 + core.z1) / 2, 0);
    if (gold) return;
    solid(new THREE.BoxGeometry(1.7, 2.45, 0.1), 0x2a2b2d, x, 1.225, n - 0.04, 0);
    for (const s of [-0.43, 0.43]) solid(new THREE.BoxGeometry(0.84, 2.25, 0.04), 0xb8bcc0, x + s, 1.125, n - 0.1, 0);
    solid(new THREE.BoxGeometry(0.02, 2.25, 0.05), 0x2a2b2d, x, 1.125, n - 0.11, 0);
    // The call button beside the doors.
    solid(new THREE.BoxGeometry(0.12, 0.22, 0.03), 0x2a2b2d, x + 1.1, 1.15, n - 0.02, 0);
    solid(new THREE.BoxGeometry(0.05, 0.05, 0.02), 0xffb347, x + 1.1, 1.18, n - 0.045, 0);
    c.font = '700 84px system-ui, sans-serif';
    c.fillStyle = '#ffb347';
    c.fillText(`▲  ${t.rooms.map((r) => r.floor).join(' · ')}`, 256, (i * 2 + 1) * rowHeight + 50);
    sign(i * 2 + 1, 1.4, 0.26, x, 2.75, n - 0.02, Math.PI);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const parts = [
    ['solid', solids, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.45 })],
    ['sign', signs, new THREE.MeshBasicNodeMaterial({ map: tex, transparent: true })],
    ['stone', stones, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 })],
  ] as const;
  for (const [name, geos, mat] of parts) {
    const merged = mergeGeometries(geos as THREE.BufferGeometry[]);
    for (const g of geos) g.dispose();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = `tower-doors:${name}`;
    group.add(mesh);
  }
  return {
    group,
    dispose() {
      group.traverse(disposeObject);
      tex.dispose();
      group.removeFromParent();
    },
  };
}

/** Rooms whose windows get the real view (the rest keep blinds or curtains): high floors with a window wall. */
export const hasView = (room: TowerRoom): boolean => viewsOf(room).length > 0;

export type ViewFace = 'south' | 'east' | 'west';
export interface WindowView {
  face: ViewFace;
  w: number;
  h: number;
}

/**
 * Which faces of the tower a room's windows look out of, with each window's width and height: the south wall of a
 * high suite or office floor (Hotel Maravela's penthouse also wraps round its west side), and on Maravela's guest
 * floor the open room's east window and the window at the corridor's south end.
 */
export function viewsOf(room: TowerRoom): WindowView[] {
  if (room.tower === 'maravela' && room.kind === 'corridor') return [{ face: 'east', w: GUEST_ROOM.z1 - GUEST_ROOM.z0, h: room.height }, { face: 'south', w: GUEST_FLOOR.corridor, h: room.height }];
  if (room.tower === 'maravela' && room.kind === 'suite') return [{ face: 'south', w: room.hx * 2, h: room.height }, { face: 'west', w: room.hz * 2, h: room.height }];
  if ((room.kind === 'suite' || room.kind === 'office') && room.floor >= 12) return [{ face: 'south', w: room.hx * 2, h: room.height }];
  return [];
}

/** The first (main) window of a room, if it has one. */
export const viewOf = (room: TowerRoom): WindowView | null => viewsOf(room)[0] ?? null;

/** The key a captured view is stored under. */
export const viewKey = (room: TowerRoom, face: ViewFace): string => `${room.key}:${face}`;

/**
 * Renders what each windowed floor of a tower would see out of its windows, once, as the player walks in
 * (the city around the tower is still streamed in then). One render per floor into a small half-float target:
 * a still image, matched to the time of day at entry. The pocket rooms are at street level, so this is the
 * closest honest thing to a real view a phone can afford.
 */
export function captureTowerViews(renderer: THREE.WebGPURenderer, scene: THREE.Scene, towerId: string, size: number): Map<string, THREE.RenderTarget> {
  const out = new Map<string, THREE.RenderTarget>();
  const tower = TOWERS.find((t) => t.id === towerId);
  const building = tower && MAINLAND.buildings.find((b) => b.id === tower.building);
  if (!tower || !building) return out;
  const top = Math.max(...tower.rooms.map((r) => r.floor));
  const previous = renderer.getRenderTarget();
  for (const room of tower.rooms) for (const v of viewsOf(room)) {
    const aspect = v.w / v.h;
    const target = new THREE.RenderTarget(size, Math.round(size / aspect), { type: THREE.HalfFloatType });
    target.texture.colorSpace = THREE.LinearSRGBColorSpace;
    const y = 2 + (room.floor / top) * (building.h - 4);
    // A 90° horizontal field: the window wall is wide and short, so a fixed vertical field would fish-eye it.
    const fov = (2 * Math.atan(1 / aspect) * 180) / Math.PI;
    const camera = new THREE.PerspectiveCamera(fov, aspect, 0.5, 3000);
    if (v.face === 'south') {
      camera.position.set(building.x, y, building.z + building.d / 2 + 0.6);
      camera.lookAt(building.x, y - 2, building.z + 100);
    } else {
      const out = v.face === 'east' ? 1 : -1;
      camera.position.set(building.x + out * (building.w / 2 + 0.6), y, building.z);
      camera.lookAt(building.x + out * 100, y - 2, building.z);
    }
    camera.updateMatrixWorld();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    out.set(viewKey(room, v.face), target);
  }
  renderer.setRenderTarget(previous);
  return out;
}
