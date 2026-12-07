import { describe, expect, it } from 'vitest';
import { AIM_HEIGHT, aimRay } from './combat';
import { DRIVE_BY_THROW_BLIND, driveByClear, DRIVE_BY_EYE_LIFT, DRIVE_BY_ROOF_CLEAR, DRIVE_BY_SHOULDER, driveByExit, driveByShoulder, driveByEye, driveByGlass, driveByRay, driveByThrowFrom, REAR_SEAT_BLIND, vehicleEye } from './drive-by';
import { cabinHead, carCabin, fromCarFrame, Pane, seatWindow } from './car-glass';
import { carClassIndex } from './vehicle';
import { VehicleModel } from './boat';

describe('drive-by', () => {
  it('shoots along any heading, but will not throw into the windscreen pillar cone, across the +-180 seam too', () => {
    expect(driveByRay(0, 0, 0, { yaw: 0 }, 0.1, 0)).toBeTruthy();
    expect(driveByClear(0, 0)).toBe(false);
    expect(driveByClear(0, DRIVE_BY_THROW_BLIND * 0.9)).toBe(false);
    expect(driveByClear(0, Math.PI / 2)).toBe(true);
    expect(driveByClear(0, Math.PI)).toBe(true);
    expect(driveByClear(Math.PI - 0.1, -Math.PI + 0.1)).toBe(false);
    expect(driveByThrowFrom(0, 0, 0, { id: 1, police: false, model: undefined, x: 0, y: 0, z: 0, yaw: 0 } as never, 0.1, 0)).toBeNull();
  });

  it('goes out through the windscreen forward, the rear glass behind, the open side window and the far one', () => {
    const car = { id: 1, police: false, model: undefined, x: 5, y: 0, z: 9, yaw: 0.8 } as never;
    for (const seat of [0, 1]) {
      expect(driveByGlass(car, seat, 0.8, 0.05)).toBe(Pane.Windscreen);
      expect(driveByGlass(car, seat, 0.8 + Math.PI, 0.05)).toBe(Pane.Rear);
      // Their own side window is down; the far one is broken through (#778).
      expect(driveByGlass(car, seat, 0.8 + Math.PI / 2, 0)).toBe(seat === 0 ? null : Pane.FrontLeft);
      expect(driveByGlass(car, seat, 0.8 - Math.PI / 2, 0)).toBe(seat === 0 ? Pane.FrontRight : null);
    }
    // Steeply up, it's the pane the aim's heading points at (the gun is held up to it, not through the roof).
    expect(driveByGlass(car, 0, 0.8, 1.2)).toBe(Pane.Windscreen);
  });

  describe('per-seat arcs (#778)', () => {
    // A sedan (four seats, CABINS[1]) facing yaw 0.3: + turn is to the car's left.
    let id = 100;
    while (carClassIndex(id) !== 1) id++;
    const yaw = 0.3;
    const sedan = { id, police: false, model: undefined, x: 0, y: 0, z: 0, yaw } as never;
    const left = yaw + Math.PI / 2;
    const right = yaw - Math.PI / 2;

    for (const seat of [0, 1, 2, 3]) {
      const own = seat % 2 === 0 ? left : right;
      const far = seat % 2 === 0 ? right : left;
      it(`seat ${seat}: four directions fire, own window open, far window, windscreen or rear glass broken`, () => {
        // Own side: the window is down, the arm out of it. Up or down too.
        for (const pitch of [0, 0.5, -0.5]) expect(driveByExit(sedan, seat, own, pitch)).toEqual({ blocked: false, pane: null });
        // Far side: across the cabin, out of (and through) the far window.
        const across = driveByExit(sedan, seat, far, 0);
        expect(across.blocked).toBe(false);
        expect(across.pane).toBe(seatWindow(seat ^ 1));
        // Back: the rear glass, from every seat.
        expect(driveByExit(sedan, seat, yaw + Math.PI, 0.05)).toEqual({ blocked: false, pane: Pane.Rear });
        if (seat < 2) {
          expect(driveByExit(sedan, seat, yaw, 0.05)).toEqual({ blocked: false, pane: Pane.Windscreen });
        } else {
          // From the back row, forward is into the front seats; diagonally forward out of the front side glass is fine.
          expect(driveByExit(sedan, seat, yaw, 0.05).blocked).toBe(true);
          expect(driveByExit(sedan, seat, yaw + (seat === 2 ? 1 : -1) * (REAR_SEAT_BLIND * 0.9), 0.05).blocked).toBe(true);
          const diag = driveByExit(sedan, seat, own - (seat === 2 ? 0.6 : -0.6), 0.05);
          expect(diag.blocked).toBe(false);
        }
      });
    }

    it('never through a seat-mate: the driver can not shoot across the front passenger, but can with the seat empty', () => {
      expect(driveByExit(sedan, 0, right, 0, [0]).blocked).toBe(false);
      expect(driveByExit(sedan, 0, right, 0, [0, 1]).blocked).toBe(true);
      // Steeply up or down, it's still the pane the aim points at that goes.
      expect(driveByExit(sedan, 0, yaw, -0.6)).toEqual({ blocked: false, pane: Pane.Windscreen });
      expect(driveByExit(sedan, 0, right, 0.8)).toEqual({ blocked: false, pane: Pane.FrontRight });
    });

    it('aims from over the seated shooter\'s shoulder, so the camera can orbit beside them on the round\'s line', () => {
      const car = { id, police: false, model: undefined, x: 4, y: 0.1, z: -7, yaw } as never;
      for (const seat of [0, 1, 2, 3]) {
        const head = fromCarFrame(car, ...cabinHead(carCabin(car), seat));
        const r = driveByRay(4, 0.1, -7, car, 1.1, -0.2, seat);
        // Over the shoulder: driveByShoulder to the side of the aim, level with the lifted eye.
        const sh = driveByShoulder(car, seat, 1.1);
        const rx = head[0] + Math.cos(1.1) * sh;
        const rz = head[2] - Math.sin(1.1) * sh;
        expect(Math.hypot(r.ox - rx, r.oy - head[1] - DRIVE_BY_EYE_LIFT, r.oz - rz)).toBeLessThan(1e-9);
        const eye = driveByEye(car, seat)!;
        expect(Math.hypot(eye[0] - head[0], eye[1] - head[1] - DRIVE_BY_EYE_LIFT, eye[2] - head[2])).toBeLessThan(1e-9);
      }
      // Without a seat, or for a boat, the vehicle's own eye as before.
      const boat = { id: 9, police: false, model: VehicleModel.Speedboat, x: 0, y: 0, z: 0, yaw } as never;
      expect(driveByEye(boat, 0)).toBeNull();
      expect(driveByRay(1, 0, 2, boat, 0.3, 0, 0)).toEqual(driveByRay(1, 0, 2, boat, 0.3, 0));
    });

    it('offsets the aim (and the camera) toward the cabin\'s front and middle, whichever way it points', () => {
      // + is to the right of the aim. The driver (left seat): out of their window the right is the bonnet; ahead it's
      // the middle; across to the right, the left of the aim is the bonnet; back, the left of the aim is the middle.
      expect(driveByShoulder(sedan, 0, left)).toBeCloseTo(DRIVE_BY_SHOULDER, 9);
      expect(driveByShoulder(sedan, 0, yaw)).toBeCloseTo(DRIVE_BY_SHOULDER, 9);
      expect(driveByShoulder(sedan, 0, right)).toBeCloseTo(-DRIVE_BY_SHOULDER, 9);
      expect(driveByShoulder(sedan, 0, yaw + Math.PI)).toBeCloseTo(-DRIVE_BY_SHOULDER, 9);
      // The front passenger mirrors it.
      expect(driveByShoulder(sedan, 1, right)).toBeCloseTo(-DRIVE_BY_SHOULDER, 9);
      expect(driveByShoulder(sedan, 1, yaw)).toBeCloseTo(-DRIVE_BY_SHOULDER, 9);
      expect(driveByShoulder(sedan, 1, left)).toBeCloseTo(DRIVE_BY_SHOULDER, 9);
      // Continuous: no jump anywhere round (the camera never leaps across the cabin).
      for (let a = -Math.PI; a < Math.PI; a += 0.01) expect(Math.abs(driveByShoulder(sedan, 0, a + 0.01) - driveByShoulder(sedan, 0, a))).toBeLessThan(0.03);
    });

    it('keeps the aim\'s point (and the close camera) under every car\'s roof', () => {
      for (let cid = 1; cid < 400; cid++) {
        const car = { id: cid, police: false, model: undefined, x: 0, y: 0, z: 0, yaw: 0 } as never;
        const c = carCabin(car);
        for (const seat of c.rearRow ? [0, 1, 2, 3] : [0, 1]) {
          const eye = driveByEye(car, seat)!;
          expect(eye[1]).toBeLessThanOrEqual(c.roof - DRIVE_BY_ROOF_CLEAR + 1e-9);
          expect(eye[1]).toBeGreaterThan(cabinHead(c, seat)[1]);
        }
      }
    });

    it('a boat has no glass: every way is out', () => {
      const boat = { id: 9, police: false, model: VehicleModel.Speedboat, x: 0, y: 0, z: 0, yaw } as never;
      for (const a of [yaw, left, right, yaw + Math.PI]) expect(driveByExit(boat, 0, a, 0)).toEqual({ blocked: false, pane: null });
    });
  });

  it('starts from the height the camera aims over, so the crosshair is on the shot', () => {
    const r = driveByRay(3, 0.2, -4, { yaw: 0 }, Math.PI / 2, 0.3)!;
    expect(r).toEqual(aimRay(3, 0.2 + vehicleEye({}) - AIM_HEIGHT, -4, Math.PI / 2, 0.3, AIM_HEIGHT, false, 0));
    expect(r.oy).toBeCloseTo(0.2 + 1.2, 6);
    // Regression (#781): the car camera orbits the vehicle's centre, with no shoulder offset, so the ray must pass
    // through any point of the camera's line (here 6 m behind the orbit point), not run 0.55 m beside it.
    for (const yaw of [0.7, 2.2, -1.4]) {
      const q = driveByRay(10, 0, 20, { yaw: 0 }, yaw, -0.2)!;
      const back = -6;
      const cam = [q.ox + q.dx * back, q.oy + q.dy * back, q.oz + q.dz * back];
      const ahead = [cam[0]! + q.dx * 40, cam[1]! + q.dy * 40, cam[2]! + q.dz * 40];
      const hit = [q.ox + q.dx * 34, q.oy + q.dy * 34, q.oz + q.dz * 34];
      expect(Math.hypot(ahead[0]! - hit[0]!, ahead[1]! - hit[1]!, ahead[2]! - hit[2]!)).toBeLessThan(1e-9);
      expect(Math.hypot(q.ox - 10, q.oz - 20)).toBeLessThan(1e-9);
    }
    // A boat's helm stands higher than a car's roofline.
    expect(vehicleEye({ model: VehicleModel.Paloma })).toBeGreaterThan(vehicleEye({}));
  });
});
