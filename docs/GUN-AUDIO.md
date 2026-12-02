# Gun audio: hooks for new weapons

Everything below is client-side (`packages/client/src/audio/`). No protocol change.

## What plays on its own

| Sound | Trigger | Where |
| --- | --- | --- |
| Reload | a player's `reloading` flag turns on in a snapshot, fitted to `reloadTicks` | `HandlingTracker` and `GameAudio.reload` |
| Draw | a player's `weapon` changes | same |
| Dry click | our own Fire press while reloading or out of rounds (`main.ts`) | `GameAudio.dryFire` |
| Casing | each shot ejects one (a pump or bolt gun drops it ~0.6 s later, at the rack), at most one per 80 ms | `GameAudio.casing` |
| Round landing | every landed `ShotEvent` from a gun: concrete, dirt, wood, metal, water, flesh. Hard surfaces throw a ricochet now and then. At most 6 a snapshot and 3 pellets of one shotgun volley | `GameAudio.impact` |
| Indoor reverb | listener inside a house, bank or club: gunshots and blasts also feed a short room reverb, and lose their outdoor tail | `Bus.room`, `roomImpulse` |

Surfaces come from one probe, `audio.setGround(...)` in `main.ts`: sea, timber pier or house floor (wood), lawn or beach (dirt), else paving.

## Adding a weapon

1. Add it to `WEAPONS` as usual.
2. Add a line to `WEAPON_HANDLING` in `gun-handling.ts` (reload sound, dry click, draw weight, casing). A weapon with no line falls back to its kind (a gun sounds like the carbine, a shotgun like the shotgun, a melee weapon only draws), so it is never silent.
3. New recordings go in `tools/assets/src/audio.ts` and, if a weapon plays them, in `HANDLING_SOUNDS` in `game-audio.ts` (fetched the first time a gun is heard, not at start-up).

## Hooks for other systems

All public on `GameAudio`, all positional and safe to call before the sounds have loaded (they are skipped):

- `audio.impact(surface, at, level?)` for anything that lands: a grenade's bounce, a mortar fragment, a C4 pack dropped. Pass `'concrete' | 'dirt' | 'wood' | 'metal' | 'water' | 'flesh' | 'glass'`. To find the surface at a point, `shotSurface` and the ground probe live in `main.ts`/`gun-handling.ts`.
- `audio.casing(at, own, delay?)` for brass that is not a normal shot (a sniper's bolt, a minigun spilling).
- `audio.reload(weaponIndexOrName, at, own)`, `audio.draw(...)` and `audio.dryFire(...)` for weapons whose state isn't in the snapshot's `reloading` and `weapon` fields.
- `Bus.room` (chain.ts): construct a `Chain(bus, echo, room)` with `room > 0` to send any sound through the indoor reverb.
