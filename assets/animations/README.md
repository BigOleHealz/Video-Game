# Character animations

Source clips, plus the built Rocketbox clip sets (`rocketbox/female.glb`, `rocketbox/male.glb`
with `.json` ground speeds) that `tools/rig/rocketbox.py clips` writes.

## Our characters use the Rocketbox `Bip01` rig

`assets/models/characters/*` are Rocketbox avatars on their original 80-bone `Bip01` rig
(rebuilt 2026-11-29; the earlier 14-bone fitted copies looked wrong in motion and were removed).
All female avatars share one skeleton and all males another, so one clip set per gender fits
every character exactly. Rocketbox clips play natively. Quaternius clips (65-bone UE skeleton)
still need retargeting onto `Bip01` before use. Other kept characters such as `army-man-fitted`
are still on the 14-bone rig.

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

Sources, licenses and hashes are in `CREDITS.md`.
