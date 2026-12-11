# Terra handoff: visual and feel polish

## Assignment

Play the public build at [goytheftauto.live](https://goytheftauto.live/?play&stats) and identify **small changes that make existing play look and feel smoother**. Prioritize the character's run while holding a gun: Matt says it looks awkward. Visual improvements are in scope. Keep the existing controls, activities, map, and game systems; this is a polish pass, not a feature pitch.

Use Terra's visual and browser strengths. Watch the character while walking, sprinting, strafing, backing up, aiming, firing, stopping, and turning. Check both the local avatar and another player's animation if a second client is practical. Describe what looks wrong in observable terms: foot sliding, stride cadence, torso twist, stiff arms, weapon alignment, transition timing, or camera motion. Capture short clips or paired screenshots when they make the issue clear.

## Evidence from the December 1 live pass

On one desktop browser at the default Medium/WebGPU tier, walking through several downtown blocks held roughly 60 fps with a 17–19 ms p95 frame interval. One denser block showed a roughly 50 ms worst frame and about 469 draws / 2.4 million triangles. A palm trunk briefly occupied much of the camera view. The first load spent roughly 22 seconds on “Preparing shaders.” These are single-session observations, not established regressions. Driving, combat, touch, and a second-player view were not tested in that pass.

## Where to inspect

- `packages/client/src/locomotion.ts`: gait timing, directional jog blending, upper-body overlays, and transition weights. `packages/client/src/locomotion.test.ts` covers the math.
- `packages/client/src/main.ts`: player facing, animation update, camera target, and lazy loading of `rocketbox/female-strafe` clips.
- `packages/client/src/weapons.ts` and `packages/client/src/weapon-models.ts`: held-weapon pose and attachment. Check whether the gun remains stable relative to hands while the torso moves.
- `assets/animations/rocketbox/` and `assets/animations/quaternius/`: source clips. Compare retargeted strafe and forward-run motion before replacing or retiming anything.
- `packages/client/src/orbit-camera.ts` and `packages/client/src/streaming.ts`: camera clearance and cell loading, if the live pass reproduces those concerns.
- `docs/PLAN.md`: Medium p95 target under 20 ms, phone Low target at least 30 fps, and load target under 10 seconds on 25 Mbit/s. Verify the deployed build and current branch before attributing a live observation to local code.

## Suggested review order

1. Reproduce the gun-run problem on the live build. Compare forward run with the gun lowered, raised, and firing; then repeat while changing direction. Identify the smallest cause that explains the visual difference.
2. Check whether a clip, retarget, blend weight, phase, upper-body mask, or weapon attachment causes it. Recommend a focused correction and show before/after motion locally if you implement one.
3. Recheck camera obstruction near palms and storefronts. Suggest a small camera or near-object visibility adjustment if it consistently blocks the player or crosshair.
4. Measure any repeatable frame hitch and cold-load delay with `?stats`. Separate download, shader preparation, rendering, and streaming costs before recommending optimization.
5. Test the same changes on Low and Medium. Preserve the game's grounded visual direction and existing third-person controls.

## Deliverable and workspace

Return a ranked list of observed issues, reproduction steps, visual evidence, likely owning code, a proposed fix, and how to verify it. Clearly label ideas that are only hypotheses. Favor fixes to animation, camera, frame pacing, loading, lighting, materials, and visual consistency. Avoid proposals for new modes, weapons, locations, or activities.

The current checkout is on `stats-overlay-bottom-right` with unrelated untracked `AGENTS.md` and `tmp-shadow-check/`; preserve them. `/private/tmp/gore-reimagining` contains separate, unmerged gore work. For any code change, use a fresh worktree and feature branch, keep the diff small, and run the relevant tests, typecheck, lint, and visual check before presenting it.
