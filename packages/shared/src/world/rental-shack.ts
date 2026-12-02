import type { StaticBox } from '../casino/geometry';

/**
 * The East Quay rental shack: a little teal beach-shack kiosk on the jetty head's east end (the head runs x 85..97.5),
 * where the scuba set is sold and the jet skis are hired. Plan (metres, x east, z south): the box is x 92..96,
 * z -427.6..-424.6. Its front is the west wall, which looks straight down the jetty: a service window over a counter
 * ledge, a big painted sign above it and an awning. Whoever walks out the jetty sees it from the ramp. Everything solid
 * is a collider (rentalShackStatics), so the server, prediction and bullets agree on it; the client draws the same
 * parts (client rental-shack-view.ts).
 */
export const SHACK = { west: 92, east: 96, north: -427.6, south: -424.6, wall: 0.15, height: 2.7 } as const;
/** The service window in the west wall: z span, sill and head. */
export const SHACK_WINDOW = { z0: -426.9, z1: -425.3, sill: 1.0, head: 2.1 } as const;
/** The counter ledge outside the window: x from the wall out, z span, top. */
export const SHACK_COUNTER = { x0: 91.45, z0: -427.1, z1: -425.1, top: 1.07 } as const;
/** The tank rack against the south wall, and the wetsuit rail beside it. */
export const SHACK_TANK_RACK = { x0: 92.4, x1: 93.8, z0: -424.6, z1: -424.15, top: 1.0 } as const;

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): StaticBox => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });

/** The shack's walls (the window and a roof clear of the head's collision), the counter and the tank rack. */
export function rentalShackStatics(): StaticBox[] {
  const { west: w, east: e, north: n, south: s, wall: t, height: h } = SHACK;
  const win = SHACK_WINDOW;
  return [
    box(e - t, e, 0, h, n, s),
    box(w, e, 0, h, n, n + t),
    box(w, e, 0, h, s - t, s),
    // West wall: under and over the window, and a pier either side of it.
    box(w, w + t, 0, win.sill, n, s),
    box(w, w + t, win.head, h, n, s),
    box(w, w + t, win.sill, win.head, n, win.z0),
    box(w, w + t, win.sill, win.head, win.z1, s),
    box(SHACK_COUNTER.x0, w, 0, SHACK_COUNTER.top, SHACK_COUNTER.z0, SHACK_COUNTER.z1),
    box(SHACK_TANK_RACK.x0, SHACK_TANK_RACK.x1, 0, SHACK_TANK_RACK.top, SHACK_TANK_RACK.z0, SHACK_TANK_RACK.z1),
  ];
}
