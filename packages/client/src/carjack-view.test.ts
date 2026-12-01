import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CHEETAH, JACK_EJECT, JACK_SPOTS, jackSpot } from '@game/shared';
import { carToWorld, EntryBlend, haulPose, JackClock, JackThrows, lerpAngle, SIT_AT, thiefPose } from './carjack-view';
import { driverFit, STYLES } from './car-styles';
import { doorHinge, doorProfile, doorTriangles, splitAtDoor } from './car-fleet';

const fit = driverFit(STYLES[1]!);

describe('carjack drawing', () => {
  it('the thief starts and ends the pull where the simulation holds them, and moves smoothly between', () => {
    const at0 = thiefPose(0, fit);
    expect(at0.x).toBeCloseTo(JACK_SPOTS.haul.x, 6);
    expect(at0.z).toBeCloseTo(JACK_SPOTS.haul.z, 6);
    let prev = at0;
    for (let u = 0.002; u <= 1; u += 0.002) {
      const p = thiefPose(u, fit);
      // Never more than a brisk 3.5 m/s at 2.8 s a pull (0.0056 s a step), never a snap round.
      expect(Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThan(0.03);
      expect(Math.abs(lerpAngle(prev.yaw, p.yaw, 1) - prev.yaw)).toBeLessThan(0.12);
      prev = p;
    }
    // On the seat at the end, facing the wheel side-on no longer.
    const end = thiefPose(1, fit);
    expect(end.sit).toBe(1);
    expect(end.pull).toBeNull();
  });

  it('pulls with the clip up to the throw, then lets go and sits', () => {
    expect(thiefPose(0.1, fit).pull).toBeGreaterThan(0);
    expect(thiefPose(JACK_EJECT, fit).pull).toBe(1);
    expect(thiefPose(0.6, fit).pull).toBeNull();
    expect(thiefPose(0.6, fit).sit).toBeNull();
    // Weight onto the seat once well into the way in.
    expect(thiefPose(0.6 + 0.26 * SIT_AT + 0.02, fit).sit).not.toBeNull();
  });

  it('keeps the thief out of the car body until they get in', () => {
    for (let u = 0; u < 0.6; u += 0.01) expect(thiefPose(u, fit).x).toBeLessThan(-CHEETAH.halfWidth - 0.2);
  });

  it('hauls the driver from their seat, up over the sill, to standing where the server throws them from', () => {
    const start = haulPose(0.1, fit, 0.94);
    expect(start.hip.toArray()).toEqual(fit.hip.toArray());
    expect(start.flinch).toBeGreaterThan(0);
    const out = haulPose(JACK_EJECT, fit, 0.94);
    expect(out.hip.x).toBeCloseTo(JACK_SPOTS.out.x, 6);
    expect(out.hip.z).toBeCloseTo(JACK_SPOTS.out.z, 6);
    expect(out.hip.y).toBeCloseTo(0.94, 6);
    expect(out.yaw).toBeCloseTo(Math.PI / 2, 6);
    // Over the sill on the way, not through the door's bottom.
    const mid = haulPose(0.4, fit, 0.94);
    expect(mid.hip.y).toBeGreaterThan(fit.hip.y + 0.2);
  });

  it('places car-frame points in the world with the car’s yaw, like the server', () => {
    const car = { x: 5, y: 0, z: -3, yaw: 1.1 };
    const a = carToWorld(car, JACK_SPOTS.out.x, JACK_SPOTS.out.z, new THREE.Vector3());
    const b = jackSpot(car, JACK_SPOTS.out);
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.z).toBeCloseTo(b.z, 6);
  });

  it('runs a carjack on smoothly between ticks, snaps when far out, and lets the door shut when it stops', () => {
    const clock = new JackClock(2.8);
    clock.update(new Map([[9, { thief: 1, u: 0.3 }]]), 1 / 60);
    expect(clock.get(9)?.u).toBeCloseTo(0.3, 6);
    clock.update(new Map([[9, { thief: 1, u: 0.3 }]]), 1 / 60);
    // A frame on, a frame's worth further (the next tick is on its way).
    expect(clock.get(9)!.u).toBeCloseTo(0.3 + 1 / 60 / 2.8, 6);
    clock.update(new Map([[9, { thief: 1, u: 0.6 }]]), 1 / 60);
    expect(clock.get(9)!.u).toBe(0.6);
    expect(clock.door(9)).toBe(1);
    clock.update(new Map(), 0.2);
    expect(clock.get(9)).toBeNull();
    expect(clock.door(9)).toBeGreaterThan(0);
    expect(clock.door(9)).toBeLessThan(1);
    clock.update(new Map(), 1);
    expect(clock.door(9)).toBe(0);
    expect(clock.size).toBe(0);
  });

  it('blends a body from how it stood into the seated pose', () => {
    const avatar = new THREE.Group();
    const bone = new THREE.Bone();
    avatar.add(bone);
    avatar.position.set(1, 0, 0);
    bone.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0);
    const blend = new EntryBlend();
    blend.hold(avatar);
    avatar.position.set(3, 0, 0);
    bone.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1);
    blend.blend(avatar, 0.5);
    expect(avatar.position.x).toBeCloseTo(2, 6);
    expect(2 * Math.acos(bone.quaternion.w)).toBeCloseTo(0.5, 5);
  });
});

describe('thrown drivers', () => {
  it('gives the shove to whoever goes down near the throw, soon after it, and forgets it after', () => {
    const t = new JackThrows();
    t.add(7, 10, 20, -3.9, 1, 5);
    expect(t.taken(7)).toBe(false);
    expect(t.near(10.5, 20.3, 5.2)).toEqual({ vx: -3.9, vz: 1, thrown: true });
    // The thrown person is drawn now: the hauled body at the door can go.
    expect(t.taken(7)).toBe(true);
    expect(t.near(13, 20, 5.2)).toBeNull();
    expect(t.near(10, 20, 7)).toBeNull();
    expect(t.size).toBe(0);
  });
});

describe('driver door cut', () => {
  /** A box car side (two triangles per face) from z = -2 to 2, 0.9 wide, 1.3 high: a door between -0.8 and 0.1. */
  const quad = (pts: number[][]): number[] => [...pts[0]!, ...pts[1]!, ...pts[2]!, ...pts[0]!, ...pts[2]!, ...pts[3]!];
  const strip = (z0: number, z1: number, x: number) => quad([[x, 0.3, z0], [x, 0.3, z1], [x, 1.2, z1], [x, 1.2, z0]]);
  const geometry = (...parts: number[][]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(parts.flat(), 3));
    return g;
  };
  const door = { front: -0.8, rear: 0.1, sill: 0.25, top: 1.25 };

  it('takes the skin and the trim just inside it between the seams, and nothing else', () => {
    const body = geometry(strip(-2, -0.8, -0.9), strip(-0.8, 0.1, -0.9), strip(0.1, 2, -0.9), strip(-0.8, 0.1, -0.8), strip(-0.6, -0.2, -0.4), strip(-0.8, 0.1, 0.9));
    const profile = doorProfile([body], door);
    const tags = doorTriangles(body, door, profile);
    const perQuad = (i: number) => tags[i * 6]!;
    // Front wing, the door skin, the rear quarter, the door card, the seat, the other side's door.
    expect([0, 1, 2, 3, 4, 5].map(perQuad)).toEqual([0, 1, 0, 1, 0, 0]);
    const hinge = doorHinge(profile, door);
    expect(hinge.z).toBe(-0.8);
    expect(hinge.x).toBeCloseTo(-0.87, 5);
  });

  it('cuts a long panel across the seams so only the piece on the door swings (no shards)', () => {
    // One long side panel from the front wing to the rear quarter, taller than the door, as a scan has it.
    const body = geometry(quad([[-0.9, 0.1, -2], [-0.9, 0.1, 2], [-0.9, 1.4, 2], [-0.9, 1.4, -2]]), strip(-2, 2, 0.9));
    body.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(12).fill([-1, 0, 0]).flat(), 3));
    const cut = splitAtDoor(body, door);
    const pos = cut.getAttribute('position');
    const tags = doorTriangles(cut, door, doorProfile([cut], door));
    let doorArea = 0;
    let total = 0;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (let t = 0; t < pos.count; t += 3) {
      a.fromBufferAttribute(pos, t);
      b.fromBufferAttribute(pos, t + 1);
      c.fromBufferAttribute(pos, t + 2);
      const area = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;
      if (a.x > 0) continue;
      total += area;
      if (tags[t]) {
        doorArea += area;
        // Every corner of a swinging triangle is on the door.
        for (const v of [a, b, c]) {
          expect(v.z).toBeGreaterThanOrEqual(door.front - 1e-5);
          expect(v.z).toBeLessThanOrEqual(door.rear + 1e-5);
          expect(v.y).toBeGreaterThanOrEqual(door.sill - 1e-5);
          expect(v.y).toBeLessThanOrEqual(door.top + 1e-5);
        }
      }
    }
    // The panel keeps its whole area, and the door is exactly its own rectangle of it.
    expect(total).toBeCloseTo(4 * 1.3, 5);
    expect(doorArea).toBeCloseTo((door.rear - door.front) * (door.top - door.sill), 5);
    // The right side, which crosses nothing it could swing with, is left alone; normals stay unit length.
    const n = cut.getAttribute('normal');
    for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 5);
  });
});
