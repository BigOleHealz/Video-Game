# Character animations

Raw source clips. Nothing here is retargeted or built yet; the asset pipeline owns that.

## Important: our characters use a 14-bone rig, not the Rocketbox skeleton

`assets/models/civilians/*` and the other kept characters were fitted to the old game's
procedural player rig: `body, spine, upper, head, {Left,Right}{arm,forearm,leg,knee,ankle}`.
There are no hand, foot, clavicle, neck or finger bones, and limbs are two segments of
straight-down bones. So **every clip here must be retargeted**, including the Rocketbox ones
(they are `Bip01` skeletons with 121 bones).

## Sets

| Folder | Source | Skeleton | Use |
| --- | --- | --- | --- |
| `quaternius/` | Quaternius Universal Animation Library, CC0 | 65-bone UE-style, in place | Everything the game needs: idle, walk, jog, sprint, jump, crouch, crawl, roll, driving and seated, pistol aim/shoot/reload, hit reactions, death, swim, climb, punch, kick, interact, turns |
| `rocketbox/` | Microsoft Rocketbox, MIT | `Bip01`, FBX, 0.01 scale, Z up | Natural male and female idle, walk, run and fast run. The walk and run files carry root motion (`motextr_xy`) |

Quaternius clip to need:

| Need | Clips |
| --- | --- |
| Idle | `idle`, `idle-lookaround`, `idle-talking`, `idle-tired` |
| Walk, run, sprint | `walk`, `jog-fwd` (+ `-l`, `-r`, `-bwd`, `jog-left`, `jog-right`), `sprint` |
| Jump | `jump-start`, `jump`, `jump-land`, `roll` |
| Crouch, crawl | `crouch-*`, `crawl-*` |
| Drive, enter or exit a car | `driving` (seated drive pose), `sitting-enter`, `sitting-idle`, `sitting-exit` |
| Aim and shoot | `pistol-idle`, `pistol-aim-neutral/up/down`, `pistol-shoot`, `pistol-reload` |
| Hit and death | `hit-chest/head/stomach/shoulder-l/shoulder-r`, `death01`, `death02` |
| Other | `swim-idle`, `swim-fwd`, `climb-*`, `punch-*`, `kick`, `interact`, `turn90-l/r` |

## Gaps

- **Car enter and exit:** none exists in either library. Use `sitting-enter` / `sitting-exit`
  with a door-side offset, or author two short clips later.
- **Rifle aim and shoot:** the pack only has pistol clips. Use the pistol aim with a two-hand
  grip offset in the pose system, or source Quaternius UAL 2 (rifle clips).

## Retarget check (2026-11-29)

A throwaway test retargeted `walk`, `jog-fwd` and `sprint` onto `civilian-2.glb` by copying
each limb's world direction onto the 14-bone rig (swing only, no twist; foot and head by world
rotation delta). Results:

- The rig carries the motion: ankle height stays at or above rest (no floor penetration) and the
  foot arcs match the source (walk 0.18 to 0.40 m against 0.11 to 0.36 m).
- Stride length comes out about 8 to 9% shorter than the source, because the 14-bone legs have
  a different length ratio. Scale playback speed by about 1.09 so foot speed on the ground
  matches travel speed, or feet slide.
- Twist is lost (forearm and thigh roll), and there are no fingers, so grips need a pose-system
  offset.
- Not tested: the Rocketbox `Bip01` files (same mapping applies, but untested), and any other
  character than `civilian-2`.

Sources, licenses and hashes are in `CREDITS.md`.
