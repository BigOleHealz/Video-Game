# Character rigging

Our characters are Microsoft Rocketbox avatars (MIT). `rocketbox.py` rebuilds them with
their original 80-bone Bip01 rig and weights, and builds in-place mocap clip sets for that rig.
These are authoring steps: outputs are committed to `assets/`, and `pnpm assets` builds them
for the game.

```
python3 -m venv .venv && .venv/bin/pip install bpy        # Blender as a Python module (~430 MB)
curl -LO https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets/Avatars/Adults/Female_Adult_03/Export/Female_Adult_03.fbx
.venv/bin/python -I tools/rig/rocketbox.py avatar Female_Adult_03.fbx assets/models/characters/civilian-1.glb assets/models/characters/civilian-1.glb
R=assets/animations/rocketbox
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female.glb \
  idle=$R/f_idle_neutral_01.max.fbx walk=$R/f_walk_neutral.max.fbx jog=$R/f_run_neutral.max.fbx sprint=$R/f_run_fast_01.max.fbx \
  crouchIn=$R/f_crouch_in.max.fbx crouchIdle=$R/f_crouch_idle.max.fbx crouchOut=$R/f_crouch_out.max.fbx \
  doorPull=$R/f_try_door_outwards.max.fbx \
  swim=assets/animations/quaternius/swim-fwd.glb tread=assets/animations/quaternius/swim-idle.glb \
  punchJab=assets/animations/quaternius/punch-jab.glb punchCross=assets/animations/quaternius/punch-cross.glb \
  hitHead=assets/animations/quaternius/hit-head.glb hitChest=assets/animations/quaternius/hit-chest.glb hitStomach=assets/animations/quaternius/hit-stomach.glb
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-dive.glb \
  climb=assets/animations/quaternius/climb-up.glb jumpStart=assets/animations/quaternius/jump-start.glb jump=assets/animations/quaternius/jump.glb
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-jump.glb \
  jumpStart=assets/animations/quaternius/jump-start.glb jump=assets/animations/quaternius/jump.glb land=assets/animations/quaternius/jump-land.glb
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-seat.glb \
  drive=assets/animations/quaternius/driving.glb sit=assets/animations/quaternius/sitting-idle.glb
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-strafe.glb \
  jogFwdLeft=assets/animations/quaternius/jog-fwd-l.glb jogFwdRight=assets/animations/quaternius/jog-fwd-r.glb \
  jogLeft=assets/animations/quaternius/jog-left.glb jogRight=assets/animations/quaternius/jog-right.glb jogBack=assets/animations/quaternius/jog-bwd.glb
Q=assets/animations/quaternius
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-stance.glb \
  crouchWalk=$Q/crouch-fwd.glb crouchBack=$Q/crouch-bwd.glb crouchLeft=$Q/crouch-left.glb crouchRight=$Q/crouch-right.glb \
  crawl=$Q/crawl-fwd.glb crawlIdle=$Q/crawl-idle.glb
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-ledge.glb \
  climbEnter=$Q/climb-enter.glb climbExit=$Q/climb-exit.glb
```

The stance set (players crouching and prone, `stance.ts`) is fetched with the jump set. Its crawl idle comes out with no track for the root's position, so the client gives it the crawl's average (`groundIdleClip`, locomotion.ts). The ledge set (grabbing a ledge and pulling up over it, `ledge.ts`) is fetched with the jump set too: Quaternius's wall-climb start and top-out, played to the move's ticks, with the hands drawn onto the ledge's top by IK (`ledge-pose.ts`).

The seat set (fetched with the jump set, or the first time anyone drives) is what players play at the controls of a vehicle; `vehicle-seat.ts` puts the hands on the wheel or bars over it. The strafe set (fetched with the jump set) is what a player aiming on the move runs with. Quaternius clips are in place, so the
script measures their ground speed from how fast each planted foot slides back (`stance_speed`).

The male set is the same with `m_` files on `Male_Adult_09.fbx`. Rocketbox has no kneel, hands-up or
get-up clips; the crouch clips are the closest for getting up after a ragdoll (the bank's people use the CMU hold-up set below), and `doorPull` stands in for opening a car door.
It has no swimming, fighting, climbing or jumping either: `swim`, `tread`, the punches, the `hit*` flinches, the high-dive's `climb`, `jumpStart` and `jump` (a separate `female-dive` set, fetched only near the tower), and the player jump's `jumpStart`, `jump` and `land` (a separate `female-jump` set, fetched on the first jump or 8 s into play), both kept out of the first download to stay in budget, are Quaternius's (CC0) clips, retargeted from their
T-posed UE rig onto the A-posed Bip01 rig. Their root sits at the waterline, so the client lifts a swimmer by `SWIM_DRAFT`.

The second argument supplies materials by name; the committed character itself works.
Use `-I` so the script's folder can't shadow Python's standard library. Every female avatar
shares the female Bip01 proportions, and every male avatar shares the male ones, so one clip set
per gender serves all characters of that gender. Record each new character in `CREDITS.md`.

Basketball (`female-hoops.glb` and `male-hoops.glb`, fetched near the court) come from CMU motion capture (see
CREDITS.md). A source written `take.bvh@from-to` is a span of a CMU BVH take in seconds, retargeted and made in place:

```
for t in 086/86_14 015/15_12 124/124_06; do curl -LO https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/$t.bvh; done
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-hoops.glb dribble=86_14.bvh@17.20-20.75 shot=86_14.bvh@5.5-7.1 pass=15_12.bvh@16.8-18.0 dunk=124_06.bvh@2.4-4.4
```

Beach volleyball (`female-volley.glb` and `male-volley.glb`, fetched once anyone near the court is in a game) likewise,
the closest CMU motions to each move (CMU has no volleyball takes; see CREDITS.md). There is no bump or set clip: those
stay the arm pose in `volley.ts`. The dig is only the launch onto the hands, since 127_23 rolls over after it:

```
for t in 013/13_10 127/127_23 124/124_06 124/124_01; do curl -LO https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/$t.bvh; done
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-volley.glb block=13_10.bvh@9.75-10.9 dig=127_23.bvh@0.2-0.55 spike=124_06.bvh@2.4-4.4 serve=124_01.bvh@2.6-4.4
```

Each clip's contact (where the hands meet the ball) is `VOLLEY_CONTACT` in `client/src/volley.ts`.

The dribble's beats and the shot's set point and release (`hoops.ts`) are read off the right hand's height in that take.
A CMU subject faces wherever the take began, so each span is turned about the vertical to face the way its rest pose does
(measured on the hip joints at the span's first frame); without that, 86_14's clips played a quarter turn to the side.

Club Lucero's dancers (`female-club.glb`, fetched with the club's interior) are CMU dance spans, and its seated patrons
(`male-club.glb`) the Quaternius sit on the male rig. The dancer `pole` clip has the left hand raised; the client stands
each pole dancer so that hand's average position is on her pole (club-interior.ts).

```
for t in 055/55_02 142/142_18 137/137_37; do curl -LO https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/$t.bvh; done
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-club.glb pole=55_02.bvh@3.50-10.43 sway=142_18.bvh@13.67-18.77 pose=137_37.bvh@7.77-11.93
.venv/bin/python -I tools/rig/rocketbox.py clips Male_Adult_09.fbx $R/male-club.glb sit=$Q/sitting-idle.glb
```

The Beach Club party set (`female-party.glb` and `male-party.glb`, fetched the first time a partier is drawn) is CMU mocap too, each span picked to loop:

```
for t in 141/141_12 061/61_01 093/93_03 079/79_69 079/79_39 018/18_08; do curl -LO https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/$t.bvh; done
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-party.glb twist=141_12.bvh@0.80-3.43 salsa=61_01.bvh@4.37-8.77 charleston=93_03.bvh@1.00-2.33 cheer=79_69.bvh@0.07-6.77 drink=79_39.bvh@0.07-6.70 chat=18_08.bvh@8.43-16.23 sit=$Q/sitting-idle.glb
```

The bank hold-up set (`female-hostage.glb` and `male-hostage.glb`, fetched the first time a bank's people are drawn) is CMU mocap too: hands up standing (a way in, a hold and a way out), cowering with the hands over the head (the same three), and the manager handing the vault keycard over (see `Locomotion.addHostageClips`). The hold clips are played forwards then back, so they need no seam.

```
for t in 013/13_10 077/77_09 080/80_06; do curl -LO https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/$t.bvh; done
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-hostage.glb handsUpIn=13_10.bvh@0.3-1.3 handsUpHold=13_10.bvh@1.3-2.9 handsUpOut=13_10.bvh@3.0-4.2 \
  cowerIn=77_09.bvh@1.4-2.6 cowerHold=77_09.bvh@5.7-6.9 cowerOut=77_09.bvh@6.9-8.0 handOver=80_06.bvh@4.0-6.0
```

The male set is the same on `Male_Adult_09.fbx`.

Since 2026-12-06 the hold-up sets also carry a kneel (`kneelIn`, `kneelHold`, `kneelOut`, from 23_03, subject B going down on their knees). The client grafts the cowering clips' arms and head onto it (`kneelWithArms`, locomotion.ts), so a hostage kneels with their hands raised before their face (CMU has no surrender take; the kneel's own arms reach out to comfort someone). `rocketbox.py` now takes standing height from the take's first frame, not the span's: before, a span that started crouched (the cower hold) was taken for standing and hovered off the floor. Build both sets with every clip:

```
curl -LO https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/023/23_03.bvh
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-hostage.glb handsUpIn=13_10.bvh@0.3-1.3 handsUpHold=13_10.bvh@1.3-2.9 handsUpOut=13_10.bvh@3.0-4.2 \
  cowerIn=77_09.bvh@1.4-2.6 cowerHold=77_09.bvh@5.7-6.9 cowerOut=77_09.bvh@6.9-8.0 handOver=80_06.bvh@4.0-6.0 \
  kneelIn=23_03.bvh@0.5-2.0 kneelHold=23_03.bvh@2.0-3.5 kneelOut=23_03.bvh@4.3-5.6
```

The street idles (`female-idles.glb` and `male-idles.glb`, fetched the first time a person is drawn) are CMU takes of people standing about: waiting for a bus (40_11), "Idle" (140_07), shifting weight (139_02) and standing still (113_21). Each person plays one of them, or their clip set's own idle, from their id (`IDLE_CLIPS`, pedestrians-view.ts). The spans were picked where the first and last poses match, so they loop:

```
for t in 040/40_11 140/140_07 139/139_02 113/113_21; do curl -LO https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/$t.bvh; done
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-idles.glb idleBus=40_11.bvh@22.6-32.6 idleRest=140_07.bvh@1.9-5.9 idleShift=139_02.bvh@2.9-6.9 idleStill=113_21.bvh@0.5-10.5
```

The player's kick (`female-kick.glb`, fetched the first time a dog is drawn) is a CMU soccer kick: the low right-footed kick that boots a dog.

```
curl -LO https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/010/10_02.bvh
.venv/bin/python -I tools/rig/rocketbox.py clips Female_Adult_03.fbx $R/female-kick.glb kick=10_02.bvh@2.5-3.75
```

The Hasidic body (`civilian-33`) is Male_Adult_15 rebuilt by `hasidic.py`: its cap comes off and a scalp closes the head, the kurta is repainted as a black coat over a white shirt, and a full beard, curled peyos (on an alpha-tested strand texture, so the hair colour dyes them) and tzitzit are added in code:

```
pnpm --filter @game/assets exec tsx src/slim-character.ts decode male-adult-15.glb ma15-dec.glb   # the codepawl GLB
.venv/bin/python -I tools/rig/hasidic.py Male_Adult_15.fbx ma15-dec.glb hasidic-raw.glb
pnpm --filter @game/assets exec tsx src/slim-character.ts slim hasidic-raw.glb assets/models/characters/civilian-33.glb
pnpm --filter @game/assets exec tsx src/body-tones.ts
```
