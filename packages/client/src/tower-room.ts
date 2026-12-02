import * as THREE from 'three/webgpu';
import { MAINLAND, TOWERS, towerAction, type RoomKind, type TowerRoom } from '@game/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { disposeObject } from './assets';

/** What Use does here at a hero tower, as a line for the player; null when nothing. Pure, so it is unit-tested. */
export function towerPrompt(x: number, z: number, touch: boolean): string | null {
  const action = towerAction(x, z);
  if (!action) return null;
  const key = touch ? 'Tap ENTER' : 'Press E';
  if (action.kind === 'enter') return `${key} to enter ${action.tower.name}`;
  if (action.kind === 'leave') return `${key} to go out to the street`;
  return `${key} to take the lift to ${action.to.floor === 0 ? 'the lobby' : action.to.label}`;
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

function palette(kind: RoomKind, tower: string): Palette {
  const hotel = tower === 'maravela';
  switch (kind) {
    case 'lobby':
      return hotel
        ? { floor: std(0xe9e2d3, 0.18), wall: std(0xd9cdb6, 0.8), ceiling: std(0xf2ede4, 0.9), low: std(0x3d5a57, 0.95), high: std(0x6b4a2e, 0.45), column: std(0xf0ebe0, 0.25) }
        : { floor: std(0x4a4d52, 0.2), wall: std(0xb9bcc0, 0.6, 0.1), ceiling: std(0xdfe2e5, 0.9), low: std(0x2f4a33, 0.9), high: std(0x1d1f22, 0.3, 0.5), column: std(0x9aa0a6, 0.3, 0.6) };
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
    const p = palette(kind, room.tower);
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
    const southGlass = kind === 'lobby';
    if (!southWindows && !southGlass) box(HX * 2, H, 0.3, CX, H / 2, CZ + HZ + 0.15, p.wall);
    const skirting = std(0x2a2522, 0.6);
    for (const s of [-1, 1]) box(0.04, 0.12, HZ * 2, CX + s * (HX - 0.02), 0.06, CZ, skirting);
    box(HX * 2, 0.12, 0.04, CX, 0.06, CZ - HZ + 0.02, skirting);

    // The south side: a lit window wall behind blinds or curtains, or the lobby's glass front with its doors.
    if (southWindows || southGlass) {
      if (view && southWindows) {
        // The captured view, unlit: it already holds the outside's light.
        // A render target samples upside down on a plane's UVs (three keeps this the same on both backends), so flip V.
        const paneGeometry = new THREE.PlaneGeometry(HX * 2, H);
        const uv = paneGeometry.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
        const pane = new THREE.Mesh(paneGeometry, new THREE.MeshBasicNodeMaterial({ map: view }));
        pane.position.set(CX, H / 2, CZ + HZ + 0.15);
        pane.rotation.y = Math.PI;
        g.add(pane);
      } else box(HX * 2, H, 0.1, CX, H / 2, CZ + HZ + 0.2, std(0xf3f1ea, 0.9, 0, 0xfff6e2, southGlass ? 1.6 : 1.1));
      const mullion = std(0x1c1d1f, 0.4, 0.6);
      const bays = Math.max(2, Math.round((HX * 2) / 2.4));
      for (let i = 0; i <= bays; i++) box(0.08, H, 0.12, CX - HX + (i * HX * 2) / bays, H / 2, CZ + HZ + 0.08, mullion);
      box(HX * 2, 0.1, 0.14, CX, H - 0.05, CZ + HZ + 0.08, mullion);
      if (view && southWindows) {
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
      } else if (kind === 'suite') {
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
      } else {
        // Lobby: brass-framed double doors in the middle of the glass, under an EXIT sign.
        const exit = room.exit!;
        const brass = std(0xc8a35a, 0.3, 0.9);
        box(3.2, 2.8, 0.14, exit.x, 1.4, CZ + HZ + 0.05, std(0x2a2b2d, 0.2, 0.2));
        box(3.4, 0.12, 0.16, exit.x, 2.86, CZ + HZ + 0.03, brass);
        box(0.06, 2.8, 0.16, exit.x, 1.4, CZ + HZ + 0.02, brass);
        this.sign(['EXIT'], '#9fe6a0', exit.x, 3.25, CZ + HZ - 0.06, 1.4, 0.35, Math.PI);
      }
    }

    // The lift on the north wall: steel doors, a frame and the floor readout.
    const steel = std(0xb8bcc0, 0.25, 0.9);
    box(2.2, 2.5, 0.08, room.lift.x, 1.25, CZ - HZ + 0.04, steel);
    box(0.04, 2.5, 0.1, room.lift.x, 1.25, CZ - HZ + 0.05, std(0x2a2b2d, 0.3, 0.5));
    box(2.6, 0.14, 0.12, room.lift.x, 2.57, CZ - HZ + 0.06, std(0x3a3532, 0.4, 0.4));
    const next = tower.rooms[(tower.rooms.indexOf(room) + 1) % tower.rooms.length]!;
    this.sign([room.floor === 0 ? 'L' : String(room.floor), `▲ ${next.floor === 0 ? 'L' : next.floor}`], '#ffb347', room.lift.x, 2.9, CZ - HZ + 0.02, 0.8, 0.4, 0);

    // Room dressing by kind: the room name on the wall, corridor doors, office ceiling grid.
    if (kind === 'lobby') this.sign([tower.name.toUpperCase()], room.tower === 'maravela' ? '#b48a4a' : '#d0d4d8', CX - HX + 0.02, H * 0.62, CZ, Math.min(HZ * 1.6, 9), 1, Math.PI / 2);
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
        const light = new THREE.PointLight(kind === 'office' ? 0xf4f6ff : 0xffe2b8, kind === 'lobby' ? 70 : 35, Math.max(HX, HZ) * 2, 2);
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
 * The street doors on the hero towers' sidewalk faces: a lit glass doorway with the tower's name over it, so
 * players can see where to press Use. Always loaded (they sit at the spawn block), so every tower's doors are merged
 * into three draws: the glass, the frames and canopies, and the name signs (one canvas, a row per tower).
 */
export function towerDoors(): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const glass = std(0x9fb4bf, 0.1, 0.2, 0xffe9c4, 0.9);
  const frame = std(0x1c1d1f, 0.4, 0.7);
  const parts: Record<'glass' | 'frame' | 'sign', THREE.BufferGeometry[]> = { glass: [], frame: [], sign: [] };
  const rowHeight = 96;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = rowHeight * TOWERS.length;
  const c = canvas.getContext('2d')!;
  c.font = '600 56px system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const place = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  TOWERS.forEach((t, row) => {
    // The face is 2 m behind the door spot, on the side away from the sidewalk.
    const out = Math.sign(t.doorExit.x - t.door.x) || 1;
    const fx = t.door.x - out * 2 + out * 0.04;
    turn.setFromAxisAngle(up, out > 0 ? Math.PI / 2 : -Math.PI / 2);
    const add = (part: keyof typeof parts, geo: THREE.BufferGeometry, y: number, d = 0): void => {
      place.compose(new THREE.Vector3(fx + out * d, y, t.door.z), turn, new THREE.Vector3(1, 1, 1));
      parts[part].push(geo.applyMatrix4(place));
    };
    add('glass', new THREE.BoxGeometry(3, 2.8, 0.06), 1.4);
    add('frame', new THREE.BoxGeometry(3.3, 0.16, 0.12), 2.88, 0.03);
    add('frame', new THREE.BoxGeometry(0.06, 2.8, 0.1), 1.4, 0.03);
    // A canopy over the door.
    add('frame', new THREE.BoxGeometry(4.2, 0.12, 1.6), 3.3, 0.8);
    c.fillStyle = t.id === 'maravela' ? '#e2c27a' : '#e6eaee';
    c.fillText(t.name.toUpperCase(), 256, row * rowHeight + 50);
    // This tower's row of the shared canvas (canvas rows run down from the top; uv v runs up).
    const sign = new THREE.PlaneGeometry(4, 0.75);
    const uv = sign.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / TOWERS.length);
    add('sign', sign, 3.85, 0.02);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const signs = new THREE.MeshBasicNodeMaterial({ map: tex, transparent: true });
  for (const [name, mat] of [['glass', glass], ['frame', frame], ['sign', signs]] as const) {
    const merged = mergeGeometries(parts[name]);
    for (const g of parts[name]) g.dispose();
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
export const hasView = (room: TowerRoom): boolean => (room.kind === 'suite' || room.kind === 'office') && room.floor >= 12;

/**
 * Renders what each windowed floor of a tower would see out of its south face, once, as the player walks in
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
  for (const room of tower.rooms) {
    if (!hasView(room)) continue;
    const aspect = (room.hx * 2) / room.height;
    const target = new THREE.RenderTarget(size, Math.round(size / aspect), { type: THREE.HalfFloatType });
    target.texture.colorSpace = THREE.LinearSRGBColorSpace;
    const y = 2 + (room.floor / top) * (building.h - 4);
    // A 90° horizontal field: the window wall is wide and short, so a fixed vertical field would fish-eye it.
    const fov = (2 * Math.atan(1 / aspect) * 180) / Math.PI;
    const camera = new THREE.PerspectiveCamera(fov, aspect, 0.5, 3000);
    camera.position.set(building.x, y, building.z + building.d / 2 + 0.6);
    camera.lookAt(building.x, y - 2, building.z + 100);
    camera.updateMatrixWorld();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    out.set(room.key, target);
  }
  renderer.setRenderTarget(previous);
  return out;
}
