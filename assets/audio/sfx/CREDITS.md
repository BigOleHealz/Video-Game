# Recorded sound effects

Every recording in this folder comes from [Freesound](https://freesound.org) and carries the [CC0 1.0 public domain dedication](https://creativecommons.org/publicdomain/zero/1.0/), so attribution is not required. We credit the recordists anyway. The exception is the mortar's firing (`weapons/mortar-1`), recorded by Nanashi under CC BY 4.0: it needs visible attribution and is credited in the root `CREDITS.md` with the tank's sounds. Files were fetched through the LAION Freesound mirror, then trimmed, mixed to mono, high-passed, level-matched, looped with crossfades where they repeat, and encoded as Opus. The `*-far` gunshot and explosion takes are derived from the close takes listed here (air-absorption filtering plus a long outdoor tail); they add no new source material.

`public/sound-manifest.js` maps each game sound to its files. Categories load lazily the first time a sound in them plays, and the synthesized sound plays until then or if a file fails to load.

## Weapons and explosions (`weapons/`)

| Recording | Recordist |
| --- | --- |
| (now `shotgun-boom-*`) [Sniper Rifle Firing Shot (1)](https://freesound.org/people/FilmmakersManual/sounds/522429/) | FilmmakersManual |
| [Sniper Rifle Firing (3)](https://freesound.org/people/FilmmakersManual/sounds/522259/) | FilmmakersManual |
| [Sniper Rifle Firing (2)](https://freesound.org/people/FilmmakersManual/sounds/522260/) | FilmmakersManual |
| [Sniper Rifle Firing Shot (4)](https://freesound.org/people/FilmmakersManual/sounds/522359/) | FilmmakersManual |
| [Heavy Machine Gun (](https://freesound.org/people/FilmmakersManual/sounds/522464/) | FilmmakersManual |
| [Heavy Machine Gun (](https://freesound.org/people/FilmmakersManual/sounds/522465/) | FilmmakersManual |
| [Heavy Machine Gun (](https://freesound.org/people/FilmmakersManual/sounds/522441/) | FilmmakersManual |
| [MiniGun Shooting (Awesome Sound)](https://freesound.org/people/Steelskull/sounds/153492/) | Steelskull |
| [rpg launcher  three shots](https://freesound.org/people/klangfabrik/sounds/249298/) | klangfabrik |

The rocket motor's flight loop (`weapons/rocket-1`) is not a recording: it is synthesized by `tools/audio/rocket-loop.py` (filtered noise, motor crackle and flutter) and released under CC0 like the rest.

The aircraft guns (the Apache's 30 mm chain gun, `weapons/chain-*`, and the F-35B's cannon, `weapons/cannon-*`) are real recordings, all CC0 by qubodup or Seidhepriest and fetched through the LAION Freesound mirror: [m230 chain gun burst 1 to 4](https://freesound.org/people/qubodup/sounds/67560/) (ids 67560 to 67563, the M230 at about 600 rounds a minute, cut into one clip per round), [Mk 46 30mm gun - single shot](https://freesound.org/people/qubodup/sounds/162258/) and [Firing 25mm from LAVS during training](https://freesound.org/people/qubodup/sounds/162262/) (the far-field takes, low-passed at 2.2 kHz), and [M61A2 Minigun by Seidhepriest](https://freesound.org/people/Seidhepriest/sounds/611449/) (steady-burst slices for the cannon, as the F-35's GAU-22 fires too fast to play round by round). Built by `reference/tools/sfx-build/build_aircraft_guns.py`. Where their rounds land they use the bullet-hit recordings below.

## Bullet impacts, ricochets and metal hits (`impacts/`, explosions in `weapons/`)

| Recording | Recordist |
| --- | --- |
| [Grenade Explosion SFX (medium-sized, meaty, realistic)](https://freesound.org/people/unfa/sounds/609587/) | unfa |
| [Cannon explosion sound 2](https://freesound.org/people/SamsterBirdies/sounds/621001/) | SamsterBirdies |
| [large explosion 2](https://freesound.org/people/V-ktor/sounds/482992/) | V-ktor |
| [explosion07](https://freesound.org/people/V-ktor/sounds/434428/) | V-ktor |
| [m67 fragmentation grenade explosion 4](https://freesound.org/people/qubodup/sounds/67474/) | qubodup |
| [Explosion gMPnaYlErS0](https://freesound.org/people/qubodup/sounds/174281/) | qubodup |
| [Huge explosion](https://freesound.org/people/SamsterBirdies/sounds/591998/) | SamsterBirdies |
| [Explosion&Debris Short Stereo](https://freesound.org/people/Nox_Sound/sounds/560510/) | Nox_Sound |
| [R30-01-Large Explosions with Debris](https://freesound.org/people/craigsmith/sounds/483292/) | craigsmith |
| [Bullet - Concrete Hit (3)](https://freesound.org/people/FilmmakersManual/sounds/522402/) | FilmmakersManual |
| [Bullet - Concrete Hit (4)](https://freesound.org/people/FilmmakersManual/sounds/522401/) | FilmmakersManual |
| [Bullet - Concrete Hit (1)](https://freesound.org/people/FilmmakersManual/sounds/522400/) | FilmmakersManual |
| [Bullet - Dirt Hit (6)](https://freesound.org/people/FilmmakersManual/sounds/522389/) | FilmmakersManual |
| [Bullet - Dirt Hit (5)](https://freesound.org/people/FilmmakersManual/sounds/522390/) | FilmmakersManual |
| [Bullet Hit - Dirt (8)](https://freesound.org/people/FilmmakersManual/sounds/522277/) | FilmmakersManual |
| [Bullet - Metal Hit (1)](https://freesound.org/people/FilmmakersManual/sounds/522510/) | FilmmakersManual |
| [Bullet - Metal Hit (3)](https://freesound.org/people/FilmmakersManual/sounds/522507/) | FilmmakersManual |
| [Bullet - Metal Hit (2)](https://freesound.org/people/FilmmakersManual/sounds/522506/) | FilmmakersManual |
| [Bullet - Metal Hit (4)](https://freesound.org/people/FilmmakersManual/sounds/522509/) | FilmmakersManual |
| [Bullet Hit - Body (2)](https://freesound.org/people/FilmmakersManual/sounds/522316/) | FilmmakersManual |
| [Bullet Hit - Body - 4](https://freesound.org/people/FilmmakersManual/sounds/522308/) | FilmmakersManual |
| [Bullet - Hit Body  (1)](https://freesound.org/people/FilmmakersManual/sounds/522505/) | FilmmakersManual |
| [Bullet - Hit Body (7)](https://freesound.org/people/FilmmakersManual/sounds/522502/) | FilmmakersManual |
| [Bullet Hit - Glass (4)](https://freesound.org/people/FilmmakersManual/sounds/522310/) | FilmmakersManual |
| [Bullet Hit - Glass (2)](https://freesound.org/people/FilmmakersManual/sounds/522268/) | FilmmakersManual |
| [Bullet Hit - Glass (3)](https://freesound.org/people/FilmmakersManual/sounds/522269/) | FilmmakersManual |
| [Bullet - Ricochet (2)](https://freesound.org/people/FilmmakersManual/sounds/522553/) | FilmmakersManual |
| [Bullet - Ricochet (1)](https://freesound.org/people/FilmmakersManual/sounds/522551/) | FilmmakersManual |
| [Bullet - Ricochet (3)](https://freesound.org/people/FilmmakersManual/sounds/522552/) | FilmmakersManual |
| [Bullet Ricochet 1 2](https://freesound.org/people/Joao_Janz/sounds/478340/) | Joao_Janz |
| [Bullet Ricochet 1 4](https://freesound.org/people/Joao_Janz/sounds/478344/) | Joao_Janz |
| [Metal Pipe Hit 1 2](https://freesound.org/people/Joao_Janz/sounds/478676/) | Joao_Janz |
| [Metal Pipe Hit 1 3](https://freesound.org/people/Joao_Janz/sounds/478675/) | Joao_Janz |
| [Metal Pipe Hit 1 1](https://freesound.org/people/Joao_Janz/sounds/478677/) | Joao_Janz |
| [Metal Pipe Hit 1 4](https://freesound.org/people/Joao_Janz/sounds/478680/) | Joao_Janz |
| [Metal Pipe Hit 1 5](https://freesound.org/people/Joao_Janz/sounds/478679/) | Joao_Janz |
| [006](https://freesound.org/people/gevaroy/sounds/173576/) | gevaroy |
| [027](https://freesound.org/people/gevaroy/sounds/173618/) | gevaroy |
| [030-01](https://freesound.org/people/gevaroy/sounds/173623/) | gevaroy |
| [020](https://freesound.org/people/gevaroy/sounds/173592/) | gevaroy |

## Footsteps (`footsteps/`)

| Recording | Recordist |
| --- | --- |
| [ESE - Foot Step - Concrete 8](https://freesound.org/people/EpicSoundEffects/sounds/475864/) | EpicSoundEffects |
| [ESE - Foot Step - Concrete 2](https://freesound.org/people/EpicSoundEffects/sounds/475859/) | EpicSoundEffects |
| [ESE - Foot Step - Concrete 17](https://freesound.org/people/EpicSoundEffects/sounds/475860/) | EpicSoundEffects |
| [ESE - Foot Step - Concrete 16](https://freesound.org/people/EpicSoundEffects/sounds/475855/) | EpicSoundEffects |
| [ESE - Foot Step - Concrete 7](https://freesound.org/people/EpicSoundEffects/sounds/475866/) | EpicSoundEffects |
| [ESE - Foot Step - Concrete 11](https://freesound.org/people/EpicSoundEffects/sounds/475852/) | EpicSoundEffects |
| [ESE - Foot Step - Concrete 1](https://freesound.org/people/EpicSoundEffects/sounds/475854/) | EpicSoundEffects |
| [ESE - Foot Step - Concrete 14](https://freesound.org/people/EpicSoundEffects/sounds/475857/) | EpicSoundEffects |
| [ESE - Foot Step - Concrete 15](https://freesound.org/people/EpicSoundEffects/sounds/475856/) | EpicSoundEffects |
| [ESE - Foot Step - Concrete 12](https://freesound.org/people/EpicSoundEffects/sounds/475851/) | EpicSoundEffects |
| [Footsteps Sand 1](https://freesound.org/people/Joao_Janz/sounds/571945/) | Joao_Janz |
| [Footsteps Sand 2](https://freesound.org/people/Joao_Janz/sounds/571950/) | Joao_Janz |
| [Footsteps Sand 3](https://freesound.org/people/Joao_Janz/sounds/571951/) | Joao_Janz |
| [Footsteps Sand 4](https://freesound.org/people/Joao_Janz/sounds/571948/) | Joao_Janz |
| [Footsteps Grass 2](https://freesound.org/people/Joao_Janz/sounds/571936/) | Joao_Janz |
| [Footsteps Grass 3](https://freesound.org/people/Joao_Janz/sounds/571941/) | Joao_Janz |
| [Footsteps Grass+Dirt 2](https://freesound.org/people/Joao_Janz/sounds/571932/) | Joao_Janz |
| [Footsteps Grass+Dirt 3](https://freesound.org/people/Joao_Janz/sounds/571939/) | Joao_Janz |
| [Boots Gravel Footstep 1 25](https://freesound.org/people/Joao_Janz/sounds/504332/) | Joao_Janz |
| [Boots Gravel Footstep 1 13](https://freesound.org/people/Joao_Janz/sounds/504374/) | Joao_Janz |
| [Boots Gravel Footstep 1 20](https://freesound.org/people/Joao_Janz/sounds/504305/) | Joao_Janz |
| [Boots Gravel Footstep 1 1](https://freesound.org/people/Joao_Janz/sounds/504378/) | Joao_Janz |
| [Boots Gravel Footstep 1 7](https://freesound.org/people/Joao_Janz/sounds/504327/) | Joao_Janz |
| [Boots Gravel Footstep 1 24](https://freesound.org/people/Joao_Janz/sounds/504329/) | Joao_Janz |
| [Boots Gravel Footstep 1 17](https://freesound.org/people/Joao_Janz/sounds/504309/) | Joao_Janz |
| [Wood Floor Classic Shoe Footstep 1 11](https://freesound.org/people/Joao_Janz/sounds/504019/) | Joao_Janz |
| [Wood Floor Classic Shoe Footstep 1 1](https://freesound.org/people/Joao_Janz/sounds/503999/) | Joao_Janz |
| [Wood Floor Classic Shoe Footstep 1 2](https://freesound.org/people/Joao_Janz/sounds/504015/) | Joao_Janz |
| [Wood Floor Classic Shoe Footstep 1 5](https://freesound.org/people/Joao_Janz/sounds/504012/) | Joao_Janz |
| [Wood Floor Classic Shoe Footstep 1 14](https://freesound.org/people/Joao_Janz/sounds/504016/) | Joao_Janz |
| [Wood Floor Classic Shoe Footstep 1 4](https://freesound.org/people/Joao_Janz/sounds/504013/) | Joao_Janz |
| [Wood Floor Classic Shoe Footstep 1 6](https://freesound.org/people/Joao_Janz/sounds/504011/) | Joao_Janz |
| [Wood Floor Classic Shoe Footstep 1 12](https://freesound.org/people/Joao_Janz/sounds/504018/) | Joao_Janz |
| [Ceramic Floor Rubber Shoe Footstep 1 2](https://freesound.org/people/Joao_Janz/sounds/483935/) | Joao_Janz |
| [Ceramic Floor Rubber Shoe Footstep 1 4](https://freesound.org/people/Joao_Janz/sounds/483933/) | Joao_Janz |
| [Ceramic Floor Rubber Shoe Footstep 1 3](https://freesound.org/people/Joao_Janz/sounds/483934/) | Joao_Janz |
| [Ceramic Floor Rubber Shoe Footstep 1 5](https://freesound.org/people/Joao_Janz/sounds/483940/) | Joao_Janz |
| [Ceramic Floor Rubber Shoe Footstep 1 1](https://freesound.org/people/Joao_Janz/sounds/483936/) | Joao_Janz |
| [footsteps in the water](https://freesound.org/people/waweee/sounds/370968/) | waweee |
| [Footstep Metal 1](https://freesound.org/people/GiocoSound/sounds/421134/) | GiocoSound |
| [Footstep Metal 2](https://freesound.org/people/GiocoSound/sounds/421133/) | GiocoSound |
| [Footstep Metal 3](https://freesound.org/people/GiocoSound/sounds/421132/) | GiocoSound |
| [Footstep Metal 4](https://freesound.org/people/GiocoSound/sounds/421137/) | GiocoSound |
| [Footstep Metal 5](https://freesound.org/people/GiocoSound/sounds/421136/) | GiocoSound |

## Vehicles and ambience (`vehicles/`, `ambience/`)

| Recording | Recordist |
| --- | --- |
| [SFX Car Engine Outside Idle](https://freesound.org/people/GiocoSound/sounds/401552/) | GiocoSound |
| [SFX Car Engine Outside RPMHigh](https://freesound.org/people/GiocoSound/sounds/401551/) | GiocoSound |
| [Muscle Idle](https://freesound.org/people/FreeCarSoundsGaming/sounds/535038/) | FreeCarSoundsGaming |
| [SFX Car Engine Outside RPMMed](https://freesound.org/people/GiocoSound/sounds/401555/) | GiocoSound |
| [Car Idle Exterior Loop 02](https://freesound.org/people/Nox_Sound/sounds/522225/) | Nox_Sound |
| [Truck Idle](https://freesound.org/people/FreeCarSoundsGaming/sounds/535044/) | FreeCarSoundsGaming |
| [Helicopter Loop](https://freesound.org/people/qubodup/sounds/187678/) | qubodup |
| [Blue Angels 1](https://freesound.org/people/Stereo Surgeon/sounds/412541/) | Stereo Surgeon |
| [Jet Plane Wind Noise Loop of a KC-135 Stratotanker 3](https://freesound.org/people/qubodup/sounds/162415/) | qubodup |
| (now `jet-f35`) [F-35B Jet Vertical Landing](https://freesound.org/people/qubodup/sounds/162439/) | qubodup |
| (now `military-rotor`) [MH-60S Sea Hawk Test Flight Rotor Loop](https://freesound.org/people/qubodup/sounds/162437/) | qubodup |
| (now `heli-turbine`) [Helicopter interior, no rotor](https://freesound.org/people/schots/sounds/265568/) | schots |
| [210314 0042 outboard](https://freesound.org/people/titi2/sounds/564422/) | titi2 |
| [Ambiance River Flow Medium Loop](https://freesound.org/people/Nox_Sound/sounds/479322/) | Nox_Sound |
| [MISC Police Siren Various Stationary 001](https://freesound.org/people/conleec/sounds/159754/) | conleec |
| [2013 Dodge Charger Car Horn ](https://freesound.org/people/jmpeeples/sounds/331542/) | jmpeeples |
| [Car Door Open](https://freesound.org/people/Nox_Sound/sounds/522219/) | Nox_Sound |
| [Car Door Close](https://freesound.org/people/Nox_Sound/sounds/522220/) | Nox_Sound |
| [Ambiance Traffic Distance100M WetRoad Loop Stereo](https://freesound.org/people/Nox_Sound/sounds/537775/) | Nox_Sound |
| [Ambiance Wind Forest Moderate Loop](https://freesound.org/people/Nox_Sound/sounds/506911/) | Nox_Sound |
| [Ambience Night Loop](https://freesound.org/people/Nox_Sound/sounds/482118/) | Nox_Sound |
| [Ambiance Stream Calm Short Loop DR05 01](https://freesound.org/people/Nox_Sound/sounds/548373/) | Nox_Sound |
| [Waves on a sand bar](https://freesound.org/people/plantmonkey/sounds/459813/) | plantmonkey |
| [Ambiance Fire Loop](https://freesound.org/people/Nox_Sound/sounds/472591/) | Nox_Sound |
| [Foley Object FlameThrower Loop Stereo](https://freesound.org/people/Nox_Sound/sounds/563138/) | Nox_Sound |

## Round 2 additions

The jetpack's burn (`client/src/audio/jetpack-roar.ts`) is layered live from recordings already credited here: the flamethrower loop above for the body of the flame, the afterburner pass in `vehicles/jet-roar` pitched down for its rumble, the flamethrower's ignition and tail for lighting and cutting out, and a synthesized hiss over them.

The molotov takes layer a bottle smash with a slice of the flamethrower loop credited above. Every file also has an AAC (`.m4a`) copy for browsers that cannot decode Opus.

### Melee (`melee/`)

| Recording | Recordist |
| --- | --- |
| [Wooden Stick Swing 1 1](https://freesound.org/people/Joao_Janz/sounds/485274/) | Joao_Janz |
| [Swing 1 9](https://freesound.org/people/Joao_Janz/sounds/485275/) | Joao_Janz |
| [Wooden Stick Swing 1 7](https://freesound.org/people/Joao_Janz/sounds/485270/) | Joao_Janz |
| [Swing 1 2](https://freesound.org/people/Joao_Janz/sounds/485259/) | Joao_Janz |
| [Punch 1 5](https://freesound.org/people/Joao_Janz/sounds/483985/) | Joao_Janz |
| [Punch 1 4](https://freesound.org/people/Joao_Janz/sounds/483978/) | Joao_Janz |
| [Punch 1 6](https://freesound.org/people/Joao_Janz/sounds/483984/) | Joao_Janz |
| [Punch 1 2](https://freesound.org/people/Joao_Janz/sounds/483980/) | Joao_Janz |
| [Bat Hit 7 FF097](https://freesound.org/people/martinimeniscus/sounds/162883/) | martinimeniscus |
| [Bat Hit 9 FF095](https://freesound.org/people/martinimeniscus/sounds/162886/) | martinimeniscus |
| [Bat Hit 18 FF086](https://freesound.org/people/martinimeniscus/sounds/162885/) | martinimeniscus |
| [Bat Hit 4 FF100](https://freesound.org/people/martinimeniscus/sounds/162867/) | martinimeniscus |
| [Bullet Hit - Body (3)](https://freesound.org/people/FilmmakersManual/sounds/522315/) | FilmmakersManual |
| [Bullet Hit - Body (10)](https://freesound.org/people/FilmmakersManual/sounds/522313/) | FilmmakersManual |
| [Bullet - Hit Body (6)](https://freesound.org/people/FilmmakersManual/sounds/522501/) | FilmmakersManual |
| [Bullet - Hit Body (8)](https://freesound.org/people/FilmmakersManual/sounds/522503/) | FilmmakersManual |

### Molotov, splashes and bullet whiz-bys (`impacts/`)

| Recording | Recordist |
| --- | --- |
| [Bottle Smash FF165](https://freesound.org/people/martinimeniscus/sounds/163051/) | martinimeniscus |
| [Bottle Smash FF184](https://freesound.org/people/martinimeniscus/sounds/163137/) | martinimeniscus |
| [Bottle Smash FF168](https://freesound.org/people/martinimeniscus/sounds/163056/) | martinimeniscus |
| [Water Splash 01](https://freesound.org/people/aglinder/sounds/264483/) | aglinder |
| [Water 1](https://freesound.org/people/timgormly/sounds/151278/) | timgormly |
| [Big Water Splash](https://freesound.org/people/qubodup/sounds/442773/) | qubodup |
| [Large Splash](https://freesound.org/people/roboroo/sounds/436792/) | roboroo |
| [Bullet Flyby (2)](https://freesound.org/people/FilmmakersManual/sounds/522275/) | FilmmakersManual |
| [Bullet Flyby (5)](https://freesound.org/people/FilmmakersManual/sounds/522278/) | FilmmakersManual |
| [Bullet Flyby (1)](https://freesound.org/people/FilmmakersManual/sounds/522279/) | FilmmakersManual |
| [Bullet Flyby (3)](https://freesound.org/people/FilmmakersManual/sounds/522280/) | FilmmakersManual |
| [Bullet Flyby (4)](https://freesound.org/people/FilmmakersManual/sounds/522281/) | FilmmakersManual |
| [Whizzby](https://freesound.org/people/Daleonfire/sounds/505238/) | Daleonfire |

### Vehicle crashes (`vehicles/`)

| Recording | Recordist |
| --- | --- |
| [Clank Car Crash Collision](https://freesound.org/people/qubodup/sounds/151624/) | qubodup |
| [Fast Collision Reverb](https://freesound.org/people/qubodup/sounds/332057/) | qubodup |
| [Collision](https://freesound.org/people/qubodup/sounds/332058/) | qubodup |

## Apache chain gun (`weapons/chain-1`, `weapons/chain-tail-1`)

**"apache_m230.mp3", supplied by the project owner, source unknown** (the owner chose to use it). A 9.1 s recording of an M230 30 mm burst at about 10 rounds a second. Its first 3 s is an unstructured wash with no round-by-round gunfire and is skipped; the rounds run from 3.08 s to 7.8 s. `chain-1` is the burst's start plus a steady 20-round stretch that loops while the gun fires (the seam is a whole number of rounds long and crossfaded); `chain-tail-1` is the ring-out after the last round. High-passed at 60 Hz and encoded as Opus and AAC. The spectrogram shows no voice or music over the gun (not auditioned by ear). If the file's source turns out not to allow reuse, rebuild the per-round clips with `reference/tools/sfx-build/build_aircraft_guns.py`. Built by `reference/tools/sfx-build/build_apache_m230.py`.

## Carbine and sidearm gunshots (`weapons/carbine-*`, `sidearm-*`)

All CC0 1.0 (attribution not required, credited anyway), read from the LAION Freesound mirror on Hugging Face. Built by `reference/tools/sfx-build/build_military_small_arms.py`.

| Game sound | Source recordings | Take |
| --- | --- | --- |
| `carbine` (near) | [Rifle Bullet Shots in Afghanistan by qubodup](https://freesound.org/people/qubodup/sounds/172397/) (id 172397, five single M4 shots, from US military footage) and [M16 Rifle Shots by qubodup](https://freesound.org/people/qubodup/sounds/187677/) (id 187677, live-fire training, three shots with their field tails) | close |
| `carbine-own` | **"AR_15 sound effects.mp3", supplied by the project owner, source and licence unknown** (the owner chose to use it). It holds only bursts, so each take is the last loud round of a burst with its natural tail (eight takes). If its source turns out not to allow reuse, rebuild without `raw/user_ar15.wav` and the CC0 shots above get close reflections instead | your own gun |
| `carbine-far` | two of the 187677 shots low-passed with their field tails; two of the 172397 shots air-absorbed with a long diffuse outdoor tail | distance |
| `carbine-room` | the reverberant tail (after the first 18 ms) of real indoor-range gunfire: [INT by Triad330670](https://freesound.org/people/Triad330670/sounds/505357/) and [indoor range 02 excerpt by radiovespa](https://freesound.org/people/radiovespa/sounds/91734/) | added when the listener is indoors |
| `sidearm` (near) | [gun 9mm 5m left side by johanwestling](https://freesound.org/people/johanwestling/sounds/377787/) (five shots at 5 m on a range) and [Beretta M9 Shot](https://freesound.org/people/vabadus/sounds/151065/) / [last round shot](https://freesound.org/people/vabadus/sounds/151066/) by vabadus (the US Army's M9) | close, stopped before the range's baffle echoes |
| `sidearm-own` | the same with close reflections | your own gun |
| `sidearm-far` | [gun 9mm 15m in front by johanwestling](https://freesound.org/people/johanwestling/sounds/377789/) (two shots) and [gun 9mm 25m 180 off axis](https://freesound.org/people/johanwestling/sounds/377788/) (two shots), with the range's own echoes left on | distance |
| `sidearm-room` | the indoor-range tails above (ids 91734 and 505357) | added when the listener is indoors |

Edit: each shot cut at its onset, high-passed at 40 Hz, given a low body (a slowed, low-passed copy underneath, then soft saturation), level-matched and encoded as Opus and AAC. The M16 and M4 recordings are of real US military training; DVIDS and Wikimedia were not reachable from the build environment. The rifle (`rifle-*`) is still the Tikka T3 from the [Free Firearms SFX Library](https://www.kickstarter.com/projects/bjjaszcz/the-firearm-sound-library/description) by Ben Jaszczak (CC0), read from the [GitHub mirror](https://github.com/buddingmonkey/FreeFirearmsSFXLibrary). The shotgun is unchanged.

## Tank turbine, tracks and squeal (`vehicles/tank-turbine`, `tank-tracks`, `tank-squeal`)

All CC0 1.0, read from the LAION Freesound mirror. Built by `reference/tools/sfx-build/build_tank.py`. They play over the Leopard 2A4 diesel (`engine-tank`, credited in the main CREDITS.md): the tank layers follow the hull's speed and turn rate (`tankLayers` in `vehicle-sound.ts`).

| Game sound | Source | Edit |
| --- | --- | --- |
| `tank-turbine` | [Start-up Sound - U.S. Army M1A1 Tank - Gas Turbine Engine by adr1911](https://freesound.org/people/adr1911/sounds/542582/) | the steady stretch after the spool-up (16 to 22.4 s), high-passed at 40 Hz, crossfaded into a 6.4-second loop; pitched with the load |
| `tank-tracks` | [tank ride mono by monosfera](https://freesound.org/people/monosfera/sounds/572294/) (the id 572294 "tank engine" ride) | the dense track clatter (44 to 52.8 s), high-passed at 110 Hz, an 8.8-second loop; its rate follows the track speed and it stops when the hull does |
| `tank-squeal` | [G15-24-M-4 Squeaky Pass By by craigsmith](https://freesound.org/people/craigsmith/sounds/438120/) (a pass-by of tanks) | the tonal squeal only (narrow-band peaks between 1.2 and 6 kHz kept, engine rumble and broadband noise removed), a 5.6-second loop; plays under a hard turn |

## Tank coax machine gun (`weapons/coax-*`)

The tank's coax keeps the AR-15 takes the carbine used before its real-recording rework: the same Free Firearms SFX Library recordings (CC0 1.0, Ben Jaszczak) and edit described under "Rifle, carbine and sidearm gunshots" in the earlier revision of this file (`D_31`, `D_32` near; `D_25`, `D_26` far; `D_27`, `D_29` behind the shooter). `coax`, `coax-far` and `coax-own` are copies of those files.

The flamethrower's ignition and tail (`weapons/flame-ignite-1`, `weapons/flame-tail-1`) are built by `tools/audio/flame-edges.py` from a slice of the CC0 flamethrower loop credited above plus synthesized thump, swell and pops, and are released under CC0 like the rest.

## Gun handling (`weapons/reload-*`, `dry-*`, `draw-*`, `casing-*`, `impacts/bullet-wood-*`)

All CC0 1.0 Freesound recordings, fetched through the LAION Freesound mirror and cut, mixed to mono, high-passed, level-matched and encoded by `reference/tools/sfx-build/build_gun_handling.py`. Fetched the first time a gun is heard or handled (about 300 KB), never at start-up.

| Game sound | Recording and artist | Edit |
| --- | --- | --- |
| Carbine reload | [Mag reload by SamsterBirdies](https://freesound.org/people/SamsterBirdies/sounds/363167/), [m4 rifle reload by Freeman213SG](https://freesound.org/people/Freeman213SG/sounds/326042/) | Whole reload sequence; the second is the first of several reloads in the file. |
| Sidearm reload | [pistol reload sound by GFL7](https://freesound.org/people/GFL7/sounds/276959/), [Pistol - Reload, cock, shoot sound effects by Stepper321](https://freesound.org/people/Stepper321/sounds/317659/) | Reload stretch of each. |
| Shotgun reload | [Loading Shell - Shotgun (1) and (2) by FilmmakersManual](https://freesound.org/people/FilmmakersManual/sounds/522286/) (522283 and 522286) | Trimmed. |
| Rifle reload | [Bolt Action Rifle Reload by AugustSandberg](https://freesound.org/people/AugustSandberg/sounds/508747/), [Mosin Nagant Bolt by rammbostein](https://freesound.org/people/rammbostein/sounds/263459/) | First load-and-bolt stretch of each. |
| Dry-fire clicks | [Beretta M9 hammer click by vabadus](https://freesound.org/people/vabadus/sounds/151068/), [Empty Ruger Rifle by Rolly-SFX](https://freesound.org/people/Rolly-SFX/sounds/528708/), [Shotgun Dryfire by Bratish](https://freesound.org/people/Bratish/sounds/500295/), [GUNRif M1 GARAND DRY FIRE MP by MPierluissi](https://freesound.org/people/MPierluissi/sounds/460852/) | One click each. |
| Weapon draw | [Pistol Draw Unholster by nioczkus](https://freesound.org/people/nioczkus/sounds/377145/), [Draw 2 by Pjkasinski3](https://freesound.org/people/Pjkasinski3/sounds/171617/), [Gun draw holster by huddwink](https://freesound.org/people/huddwink/sounds/239959/), [Police 357 Pistol Unholster by nioczkus](https://freesound.org/people/nioczkus/sounds/415304/) | Trimmed. |
| Casings (paving, metal, grass and sand, timber) | [casings2 by pepingrillin](https://freesound.org/people/pepingrillin/sounds/252137/), [Gun Shells Hitting Ground by FilmmakersManual](https://freesound.org/people/FilmmakersManual/sounds/516549/), [.30 Shell Bouncing by Danwardvs](https://freesound.org/people/Danwardvs/sounds/205126/), [Ammunition Shell / Casing Hitting the Ground (29) by FilmmakersManual](https://freesound.org/people/FilmmakersManual/sounds/522265/), [Shell Casing 3 by NicJonesAudio](https://freesound.org/people/NicJonesAudio/sounds/347599/), [GUN 9MM SHELL BULLET FLOOR TILES by kaniaplania](https://freesound.org/people/kaniaplania/sounds/507049/), [Brasshit by Meutecee](https://freesound.org/people/Meutecee/sounds/69830/) (69828, 69830, 69851), [hit - wooden 08 by Anthousai](https://freesound.org/people/Anthousai/sounds/406274/) | Single clinks cut from each; the grass and sand set is the paving takes low-passed and quieted; the timber set is the brass hits low-passed. |
| Round into wood | [Wood impact 4](https://freesound.org/people/deleted_user_2104797/sounds/325272/), [Impact: Wood 11 (1) by Sheyvan](https://freesound.org/people/Sheyvan/sounds/568426/), [Wood impact Single Plank 3 by Sheyvan](https://freesound.org/people/Sheyvan/sounds/569723/) | Trimmed. |

Rounds into paving and dirt reuse the existing FilmmakersManual bullet-hit takes (the first three and the last three of `bullet-ground`), and the ricochet and water-pop takes already in `impacts/`.

## Crushed under rubble (`impacts/body-crush-*`)

Three takes mixed from six CC0 recordings: a flesh thud ([bone flesh crush/ punch](https://freesound.org/people/satanicupsman/sounds/144015/) by satanicupsman, slowed to 0.8x and low-passed) under a wet bone crunch ([bonebreaker](https://freesound.org/people/morgothFLOW/sounds/124971/) by morgothFLOW, [Bones Breaking 2](https://freesound.org/people/Gammelsmurfen778/sounds/474002/) and [3](https://freesound.org/people/Gammelsmurfen778/sounds/474003/) by Gammelsmurfen778, [Bones crunch human bone](https://freesound.org/people/Bonniefan2004/sounds/573051/) by Bonniefan2004) and a splat ([goreSplat](https://freesound.org/people/ThefitzyG/sounds/414296/) by ThefitzyG). Built by `reference/tools/sfx-build/build_body_crush.py`.

## Destroyer, Phalanx, airboat and alligator sounds (`weapons/naval-gun-*`, `phalanx*`, `vls-launch`, `vehicles/ship-*`, `airboat-run`, `animals/gator-*`)

All CC0 1.0 Freesound recordings, fetched through the LAION Freesound mirror and cut, filtered, looped, level-matched and encoded by `reference/tools/sfx-build/build_ship_airboat_gator.py`. Each is fetched the first time it is needed, never at start-up.

| Game sound | Recording and artist | Edit |
| --- | --- | --- |
| `naval-gun-1..3` (the destroyer's 5-inch) | [howitzer gun shots 3 by qubodup](https://freesound.org/people/qubodup/sounds/67518/), [Howitzer Artillery Gun Shot Sound Effect by qubodup](https://freesound.org/people/qubodup/sounds/161341/), [howitzer gun shot 2 by qubodup](https://freesound.org/people/qubodup/sounds/67506/) | High-passed at 30 Hz, with a copy slowed to 0.75 to 0.8x and low-passed under it for the weight of a 5-inch round. |
| `naval-gun-far-1` | [Gun big reverb 1](https://freesound.org/people/deleted_user_2104797/sounds/164666/) | First 5 s, the report and its distant reverb; played beyond a few hundred metres. |
| `phalanx`, `phalanx-tail` (the Phalanx's burst) | [Gatling Gun Close by mikewest](https://freesound.org/people/mikewest/sounds/239596/) | The spin-up and a steady stretch (2.0 to 4.0 s loops while it fires), and the last of the burst as the tail. |
| `vls-launch` (missile out of its launch cell) | [Tomahawk Missile Rocket Launch 2 by qubodup](https://freesound.org/people/qubodup/sounds/162379/) | First 5.5 s, the ignition and climb-out, faded out over 1.6 s. |
| `ship-horn` | [ship horn very close by tierrafilm@gmail.com](https://freesound.org/people/tierrafilm%40gmail.com/sounds/420716/) | First 5.6 s; the steady note (1.2 to 4.2 s) loops while the key is held. |
| `ship-engine` | [Slowboat Engine Reving by FillSoko](https://freesound.org/people/FillSoko/sounds/456083/) | A 32 s stretch slowed to 0.8x and low-passed at 700 Hz, an 8-second seamless loop. |
| `airboat-run` | [Airplane Engine Sound 1 by 77Pacer](https://freesound.org/people/77Pacer/sounds/425269/), [Prop Plane by Mozfoo](https://freesound.org/people/Mozfoo/sounds/440163/) | Both high-passed at 80 Hz and mixed, a 7.5-second seamless loop: a propeller's drone over a big engine. |
| `gator-growl-1..3`, `gator-hiss-1` | [G12-01-Alligator Growl by craigsmith](https://freesound.org/people/craigsmith/sounds/437933/) | Three bellows cut from the recording; the hiss is one of them high-passed at 1.4 kHz and mixed over the original. |

## Whales (`animals/whale-song-*`, `whale-blow-*`, `whale-breach-1`, `sperm-clicks-1`)

CC0 1.0 Freesound recordings, fetched through the LAION Freesound mirror and cut, filtered, level-matched and encoded by `reference/tools/sfx-build/build_whales.py`. Each is fetched the first time a whale is heard, never at start-up.

| Game sound | Recording and artist | Edit |
| --- | --- | --- |
| `whale-song-1..3` (humpback song, heard underwater) | [only whales wav by memnosis](https://freesound.org/people/memnosis/sounds/504772/) | Three phrases (2.0 to 7.5 s, 9.6 to 16.4 s, 21.5 to 29.0 s), band-passed 90 Hz to 4.5 kHz, faded in and out. |
| `whale-song-4` | [Whalesong by taure](https://freesound.org/people/taure/sounds/361423/) | One phrase (11.8 to 18.0 s), band-passed 60 Hz to 4.5 kHz. |
| `whale-blow-1..2` (a whale breathing out at the surface) | [R23-13-Whales in Water by craigsmith](https://freesound.org/people/craigsmith/sounds/482850/) | Two bursts (0.4 to 2.3 s, 5.4 to 7.2 s), each with a copy slowed to 0.7x and low-passed at 900 Hz under it. |
| `whale-breach-1` (a humpback crashing back after a breach) | [POOL CANONBALL DIVE 4 by tbsounddesigns](https://freesound.org/people/tbsounddesigns/sounds/530152/), [Large Splash by roboroo](https://freesound.org/people/roboroo/sounds/436792/) | The first 3.2 s and 1.7 s, slowed to 0.62x and 0.75x and mixed. |
| `sperm-clicks-1` (a sperm whale echolocating) | Synthesised in the build script (no CC0 recording exists) | Slow trains of four-pulse broadband clicks, ending in a creak. |

## Daytime marsh (`ambience/marsh-day`)

| Game sound | Recording and artist | Edit |
| --- | --- | --- |
| `ambience/marsh-day` (Sawgrass Island's daytime insects, frogs and birds) | [SummerMorningSwampSoundscapeJune2016 by kvgarlic](https://freesound.org/people/kvgarlic/sounds/348570/) (CC0 1.0) | A 16-second seamless loop from the steady stretch (30 to 49 s), high-passed at 60 Hz and level-matched to the night loop it replaces. Built by `reference/tools/sfx-build/build_marsh_day.py`. |

## A tower giving way (`impacts/topple-creak-*`)

Two 5.4-second takes mixed from four CC0 recordings: the steel frame's groan ([Bending Metal](https://freesound.org/people/NachtmahrTV/sounds/556714/) by NachtmahrTV, pitched down to 0.68x and low-passed), the structure cracking apart ([RockCrack01](https://freesound.org/people/falcospizaetus/sounds/489903/) or [RockCrack03](https://freesound.org/people/falcospizaetus/sounds/489905/) by falcospizaetus, pitched down) and the ground rumbling under it ([Cracking Earthquake](https://freesound.org/people/uagadugu/sounds/222521/) by uagadugu, low-passed). Built by `reference/tools/sfx-build/build_topple.py`.

## Car engines, horns, crashes and tyres (issue 1075)

All CC0 1.0, read from the LAION Freesound mirror. Built by `reference/tools/sfx-build/build_cars.py`. Each engine model plays an idle and an on-load run (`client/src/audio/car-voices.ts`), pitched by its gear and revs.

| Game sound | Recording and artist | Edit |
| --- | --- | --- |
| `vehicles/engine-idle-four` (sedan and SUV idle) | [engine idle loop 1 by RichieMcMullen](https://freesound.org/people/RichieMcMullen/sounds/386793/) (CC0 1.0) | 7 s from 0.3 s, high-passed at 22 Hz, a seamless loop |
| `vehicles/engine-idle-v8` (police, taxi and supercar idle) | [Jaguar XK idle 2 by victormalloy](https://freesound.org/people/victormalloy/sounds/113201/) (CC0 1.0) | 2 to 9 s, a seamless loop |
| `vehicles/engine-idle-muscle` (pickup idle) | [Ford Mustang Engine (1985) by lmbubec](https://freesound.org/people/lmbubec/sounds/119449/) (CC0 1.0) | 2 to 9 s, a seamless loop |
| `vehicles/engine-idle-sport` (sport coupe idle) | [Lotus Elise start rev idle by victormalloy](https://freesound.org/people/victormalloy/sounds/113205/) (CC0 1.0) | the settled idle, 32 to 39 s, a seamless loop |
| `vehicles/engine-run-six` (sedan and SUV under load) | [19 2500 D6 by Chippy569](https://freesound.org/people/Chippy569/sounds/162509/) (CC0 1.0) | a Mercedes-Benz on a chassis dyno, 0.2 to 4.6 s, a seamless loop |
| `vehicles/engine-run-v8` (police and pickup under load) | [R20-37-Constant Fast Car Engine by craigsmith](https://freesound.org/people/craigsmith/sounds/481726/) (CC0 1.0) | 10.5 to 17.5 s, the top lifted a little, a seamless loop |
| `vehicles/horn-car` | [2013 Dodge Charger Car Horn by jmpeeples](https://freesound.org/people/jmpeeples/sounds/331542/) (CC0 1.0) | the steady note of the long honk, looped while held |
| `vehicles/horn-truck` (pickup, cash truck, military) | [truck pickup horn honk aggressive annoyed various1 by kyles](https://freesound.org/people/kyles/sounds/450821/) (CC0 1.0) | the steady note, looped |
| `vehicles/horn-compact` (sport coupe) | [car horn-2x-mutetd by zerolagtime](https://freesound.org/people/zerolagtime/sounds/66585/) (CC0 1.0) | the steady note, looped |
| `vehicles/tyre-gravel` (tyres on sand, grass and dirt) | [Tires on Gravel Road 2 by OBXJohn](https://freesound.org/people/OBXJohn/sounds/251662/) (CC0 1.0) | 4 to 12 s, a seamless loop |
| `impacts/car-scrape-1`, `-2` (side-swipes) | [Steel Disk Scraping Concrete 1](https://freesound.org/people/mickyman5000/sounds/340607/) and [Steel Disk Scraping Concrete Fast 3](https://freesound.org/people/mickyman5000/sounds/340499/) by mickyman5000 (CC0 1.0) | one-shots, high-passed at 150 Hz |
| `impacts/car-glass-1` to `-3` (windows going in a hard crash) | [various window breaks smashes by TRP](https://freesound.org/people/TRP/sounds/575283/) (CC0 1.0) | three breaks cut out |
| `impacts/car-glass-4` | [006 by gevaroy](https://freesound.org/people/gevaroy/sounds/173576/) (CC0 1.0) | the first 1.4 s |
| `vehicles/crash-4` | [Car Crash M-S by PauliusI](https://freesound.org/people/PauliusI/sounds/346301/) (CC0 1.0) | the impact and its tail, 3.55 to 6 s |
| `vehicles/crash-5` | [G26-16-Truck Crash into Car by craigsmith](https://freesound.org/people/craigsmith/sounds/438335/) (CC0 1.0) | the impact, 1.08 to 2.9 s |

The car doors (`vehicles/door-open-*`, `door-close-*`, Nox_Sound) and the Dodge Charger's two short honks (`vehicles/horn-1`, `-2`) were already here, listed under Vehicles and ambience.
