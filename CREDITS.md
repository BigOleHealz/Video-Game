# Credits

CC BY 4.0 and CC BY 3.0 assets need visible attribution in the game.

## barracuda-fish

"Barracuda Fish" by BlueMesh (VapTor)
https://sketchfab.com/3d-models/d67b17fefee840a7a120058e1181bcab
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from the Objaverse mirror of Sketchfab CC models:
https://huggingface.co/datasets/allenai/objaverse (uid d67b17fefee840a7a120058e1181bcab)

The great barracuda on the East Quay reef. Its rig and animation are baked to the rest pose and removed,
it is oriented and scaled to 1 m, and its textures are re-encoded (tools/assets/src/import-model.ts).
Swimming is applied in game.

## bream-fish

"Bream Fish" by BlueMesh (VapTor)
https://sketchfab.com/3d-models/38b40ba469be42dfb319e01ce94df27f
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from the Objaverse mirror of Sketchfab CC models:
https://huggingface.co/datasets/allenai/objaverse (uid 38b40ba469be42dfb319e01ce94df27f)

A sea bream, used as the Atlantic spadefish on the East Quay reef: the nearest realistic deep-bodied silver
reef fish under a free licence. Rig and animation baked to the rest pose and removed, reduced to 3,500
triangles, oriented and scaled to 1 m (tools/assets/src/import-model.ts). Its two materials (body and head) are packed into one atlas and one mesh so the instanced school draws the whole fish (tools/assets/src/make-fish.ts).

## boat-jetski

"2012 Sea-Doo GTI SE 130" by BoatUS Foundation (boatusfoundation)
https://sketchfab.com/3d-models/d7b3e903d7dc43a694720bd347f4fadf
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from the Objaverse mirror of Sketchfab CC models:
https://huggingface.co/datasets/allenai/objaverse (uid d7b3e903d7dc43a694720bd347f4fadf)

A Sea-Doo-style jet ski (3.3 m, nose to -Z). Converted by tools/assets/src/import-model.ts: rig and animation baked to the rest pose and removed, oriented,
scaled to its real length with the lowest point at y = 0, reduced to about 9,000 triangles, textures re-encoded as 1024 px WebP.

## diver-scooter

"Sea Scooter yellow" by ivomiguelratinho
https://sketchfab.com/3d-models/sea-scooter-yellow-5211b09ea3c54fdeb94e65499b423e24
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The diver scooter sold at the East Quay dive desk (0.75 m, nose to -Z). Converted by tools/assets/src/import-model.ts: oriented,
scaled to its length and centred, reduced from 9,500 to about 4,100 triangles, textures re-encoded as 512 px WebP.

## boat-speedboat

"ZEFIRO" by angelo raffaele catalano (angeloraffaelecatalano)
https://sketchfab.com/3d-models/5c29921a556346f09684eadfbc51a91d
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from the Objaverse mirror of Sketchfab CC models:
https://huggingface.co/datasets/allenai/objaverse (uid 5c29921a556346f09684eadfbc51a91d)

A sport motor yacht used as the speedboat (8.5 m, nose to -Z). Converted by tools/assets/src/import-model.ts: rig and animation baked to the rest pose and removed, oriented,
scaled to its real length with the lowest point at y = 0, reduced to about 9,000 triangles, textures re-encoded as 1024 px WebP.

## boat-freighter

"Small Cargo Ship" by Styx (588276)
https://sketchfab.com/3d-models/6362d3e9b11e4396aaafa854c3aa6f06
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

A small coastal freighter with deck containers, moored along the Miami River's quays (45 m, nose to -Z). Converted by tools/assets/src/import-model.ts: oriented,
scaled to 45 m with the lowest point at y = 0, parts merged into one material, textures re-encoded as 1024 px WebP; then reduced from 48,000 to 14,000 triangles with
Blender's collapse decimator (tools/rig/decimate.py), which keeps the UVs where gltf-transform's simplifier stalls.

## boat-rib

"Patrol Speed Boat" by bartolt (bartolt)
https://sketchfab.com/3d-models/0177025d02f44def9b252a36d5fd70f8
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from the Objaverse mirror of Sketchfab CC models:
https://huggingface.co/datasets/allenai/objaverse (uid 0177025d02f44def9b252a36d5fd70f8)

A rigid inflatable patrol boat, white and untextured so it can be tinted (8 m, nose to -Z). Converted by tools/assets/src/import-model.ts: rig and animation baked to the rest pose and removed, oriented,
scaled to its real length with the lowest point at y = 0, reduced to about 9,000 triangles, textures re-encoded as 1024 px WebP.

## boat-police

"Zodiac" by DenisGLabrecque
https://sketchfab.com/3d-models/c95fc3bf29e947bfb9f12a8d68066ccc
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from Sketchfab with its download API.

A rigid-hull inflatable patrol boat (RHIB) with a collar, centre console, twin outboards and a stern A-frame, drawn for the marine unit's patrol boats (10.2 m, nose to -Z). Two stray nodes (Object_44, Object_49) were removed with gltf-transform, then converted by tools/assets/src/import-model.ts:
scaled with the lowest point at y = 0, simplified to about 15,000 triangles at --error 0.005 (a looser bound flattened the inflatable collar). Untextured (flat-colour materials).

## chainlink-fence

chainlink fence (tileable) by ChoboiAssets
https://sketchfab.com/3d-models/chainlink-fence-tileable-397735ac4f5b4ac9a4b582576315d065
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
Used as instanced perimeter fence sections, scaled to the military island layout.

## cheetah

"Generic Supercar \"Cheetah\"" by mk2design
https://sketchfab.com/3d-models/generic-supercar-cheetah-f5420af7b30c4e8c874be33cc58724f2
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The model was scaled, its wheels animated, and its paint colors changed for Goy Theft Auto.

## colt-m4a1

Low Poly Colt M4A1 by puresaltt
https://sketchfab.com/3d-models/low-poly-colt-m4a1-de142447b4d047bbb0311c2974520f1e
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The model is used as the Field carbine in Goy Theft Auto. Its in-game orientation and size are adjusted at load time.

## holo-sight

"Holographic Sight (Game Model)" by Michael Makivic
https://sketchfab.com/3d-models/holographic-sight-game-model-cc0295f767894ac8a12e443ac59836f5
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The model was scaled and re-oriented, and mounted on the carbine in Goy Theft Auto. The reticle is drawn in code.

## shotgun-870

"Remington 870 (PBR|GR)" by tris09 (tris.blend)
https://sketchfab.com/3d-models/remington-870-pbrgr-26e37df4c38c4e8a9da8adeb4b66bff6
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Used as the 12-gauge pump shotgun. Converted with `tools/assets/src/import-model.ts` (turned barrel-forward, sized to 0.97 m, textures downscaled to 512 px, parts kept separate so the pump can slide). Nothing was remodelled or repainted.

## sniper-rifle

"Accuracy International Arctic Warfare (Low-Poly)" by GoldbergR
https://sketchfab.com/3d-models/accuracy-international-arctic-warfare-low-poly-e375b08500bb4f8786753c200b323b7c
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. Used as the bolt-action sniper rifle (1.17 m, its own size). Converted with `tools/assets/src/import-model.ts --no-join --ry 180` (turned muzzle-forward, parts kept separate). At load time the client merges the parts into one mesh with the model's flat material colours as vertex colours, leaves out the scope's clear lenses, and keeps the bolt and firing pin as a second mesh so the bolt can be worked. Nothing was remodelled or repainted.

## rpg-launcher

"Low-Poly RPG-7" by TastyTony
https://sketchfab.com/3d-models/low-poly-rpg-7-5243ac034391491f9a47f797ea212afe
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Used as the rocket launcher, and its warhead as the rocket in flight. Converted with `tools/assets/src/import-model.ts` (specular-glossiness materials to metal-roughness, turned warhead-forward, sized to 1.33 m with the rocket loaded, textures downscaled to 512 px). The warhead's nose fuse is cut from the part it shares at load time so the rocket can leave the tube. Nothing was remodelled or repainted.

## flamethrower

"Flame Thrower" by Pieter Ferreira (Badboy17Aiden)
https://sketchfab.com/3d-models/flame-thrower-78ee33188c7040808d142725f05bb738
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Used as the flamethrower. Converted with `tools/assets/src/import-model.ts` (turned nozzle-forward, sized to 1 m, textures downscaled to 512 px). Nothing was remodelled or repainted. Its roar is the CC0 flamethrower loop by Nox_Sound already in `assets/audio/sfx`.

## coral-fish

"coral fish" by polyplant3d
https://sketchfab.com/3d-models/coral-fish-ea8d002da75a4dd09658b962722279c5
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Goy Theft Auto scales and rotates the model, uses it for reef schools and catches,
and animates swimming in the game shader.

## dog

"Animated Dog, Shiba Inu" by quander
https://sketchfab.com/3d-models/animated-dog-shiba-inu-9abfce885a834399b2c3ccaed51cd474

Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from the Objaverse mirror of Sketchfab CC models:
https://huggingface.co/datasets/allenai/objaverse (uid 9abfce885a834399b2c3ccaed51cd474)

For Goy Theft Auto (public/dog-scan.glb, built by tools/bake-dog-scan.mjs) the model is
reduced to 8,000 triangles and 43 body joints, its animation clips and roughness map are
removed, its colour map is re-encoded as WebP, and it is scaled, oriented and posed
procedurally in game. The spaniel and shepherd coats recolour the original red and cream
fur in a shader.

## dog/pitbull

"PitBull" by Joseph.AD
https://sketchfab.com/3d-models/pitbull-2be37d5b9f754ed4bcc2d8f41b23a1d7
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The dogs walked on leashes by pedestrians. Meshes joined and clips renamed (tools/assets/src/make-dog.ts); scaled,
recoloured into several coats in a shader and ragdolled in game.

## dolphin

"Common Dolphin" animation by kenchoo
https://sketchfab.com/3d-models/common-dolphin-12c27d41204f4b92895e36072b0ba8a6

Based on the "Common Dolphin" mesh by CGreature (Modbuff)
https://sketchfab.com/3d-models/common-dolphin-26f38bee544346918d432cc54fe9678d

Both are licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

For Goy Theft Auto the model is scaled, oriented, and displayed with a gray coastal
dolphin material in place of the original cream and white side markings.

## eisenhower-carrier

"USS DWIGHT D.EISENHOWER CVN-69 AIRCRAFT CARRIER" by Muhamad Mirza Arrafi
https://sketchfab.com/3d-models/uss-dwight-deisenhower-cvn-69-aircraft-carrier-f22c344e834f4c3781f676b372a94b2d
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The downloaded GLB is unchanged. The game rotates and scales it at runtime and places it as stationary offshore scenery.

## hangar

"j type hanger" by ElectricLeo
https://sketchfab.com/3d-models/j-type-hanger-d86713d61b4941378a6ad21569e0cbac
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The model is scaled and oriented to replace the military island aircraft hangar in Goy Theft Auto.

## humvee

"Low poly Humvee" by SIpriv (S1Priv)
https://sketchfab.com/3d-models/low-poly-humvee-1183335985d34497a5b4be723758c0ba
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The model was scaled and positioned for Goy Theft Auto. Its wheel groups are animated by the game.

## jet

"Low poly 1:1 USAF F35A" by Yi Tsung Lee (WTigerTw)
https://sketchfab.com/3d-models/low-poly-11-usaf-f35a-dc727cb5c1404f26b3a29a7e2d50bb2b
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The model is scaled and oriented for Goy Theft Auto. Its fixed landing gear and open weapon bay are hidden. The game supplies retracting gear, flight controls, weapons, and effects.

## smuggler-plane

"Cessna 421 Golden Eagle" by helijah
https://sketchfab.com/3d-models/cessna-421-golden-eagle-3d933b6fd5b447dfbc65d05228bbe902
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The smuggling run's drop plane. Its cockpit instruments, seats and interior were removed, then it was reduced, rotated and scaled.

## little-bird

"MH-6 Little Bird [Low Poly]" by Muhamad Mirza Arrafi
https://sketchfab.com/3d-models/mh-6-little-bird-low-poly-d7068144bfeb4d91bde5d30755657d97
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The model was scaled and rotated for Goy Theft Auto. The game adds animated rotor and gameplay effects.

## manatee

"Carribean Manatee" by yoshi2024-2025
https://sketchfab.com/3d-models/carribean-manatee-abb1313eccc749a0a9721fab559a3cda

Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The author notes the source was generated with Meshy's AI toolkit. For Goy Theft Auto
(assets/models/manatee.glb, built by tools/assets/src/make-manatee.ts) the body is levelled,
turned nose forward and scaled; the tail paddle is widened and the barrel filled out a little;
the mesh is reduced from 138,580 to 6,000 triangles; and the texture is removed. The skin
(wrinkles, algae, boat scars) is shaded procedurally in game.

## marina-lifebuoy

East Quay Marina lifebuoys

Lifebuoy by Hank Kaamura for Poly Haven
https://polyhaven.com/a/lifebuoy

CC0 1.0 Universal Public Domain Dedication
https://polyhaven.com/license
https://creativecommons.org/publicdomain/zero/1.0/

Source package: Poly Haven Lifebuoy, 1K glTF.
The game adaptation simplifies the model, bakes ambient occlusion into its
reduced color texture, and shares one model between the three dock brackets.

## player

Rigged T-Pose Human Male w 50 Face Blendshapes by Mike Alger
Scan by Doob. Original optimization and rig by High Fidelity.
https://sketchfab.com/3d-models/rigged-t-pose-human-male-w-50-face-blendshapes-cc7e4596bcd145208a6992c757854c07
Creative Commons Attribution 4.0 International
https://creativecommons.org/licenses/by/4.0/

Source conversion: Taz33m/FlyFireFighter, public/actors/occupant.glb
https://github.com/Taz33m/FlyFireFighter/blob/e440c9f384cb97f30b1d7196dceb504aeb0a0dbd/public/actors/occupant.provenance.json
Goy Theft Auto modifications: removed animation clips, fitted the scanned mesh to the
existing player skeleton and repacked the skin weights. Original color texture retained.

Pink Girl by samsikua
https://sketchfab.com/3d-models/pink-girl-8580d3949b374493b6f34416f315efca
Creative Commons Attribution 4.0 International
https://creativecommons.org/licenses/by/4.0/
Goy Theft Auto modifications: fitted all seven skinned meshes to the existing player
skeleton, repacked skin weights, scaled to player height, and converted the
source specular/glossiness material to a glTF metallic/roughness material.

Nathan Animated 003 - Walking 3D Man by Renderpeople
https://sketchfab.com/3d-models/nathan-animated-003-walking-3d-man-143a2b1ea5eb4385ae90a73657aca3bc
Creative Commons Attribution 4.0 International
https://creativecommons.org/licenses/by/4.0/

Goy Theft Auto adaptation: the original skinned mesh and texture are kept; the game
drives its skeleton from the existing player pose system. The supplied walking
animation remains in the source GLB but is not used at runtime.

Army Man by Darksider Crood
https://sketchfab.com/3d-models/army-man-01600c5a02ce4b13a7e2f02bfa70ef6a
Creative Commons Attribution 4.0 International
https://creativecommons.org/licenses/by/4.0/
Goy Theft Auto adaptation: the source mesh and textures were fitted to the existing
character skeleton so military island guards can patrol and react to damage.

Coconut Palm by vinish.dev
https://vinish.dev/free-3d-models/jungle
Creative Commons Attribution 4.0 International
https://creativecommons.org/licenses/by/4.0/
Pinewatch modifications: adapted the model to the existing marina plantings,
simplified the trunk, fronds and fruit, packed the materials into one texture,
and added two levels of detail with wind animation.

Street pedestrians: Microsoft Rocketbox Avatar Library (MIT).
See /characters/SOURCES.txt and /characters/LICENSE.txt for credits and license.

## scuba-diver

Scuba Diver by turelljc
https://sketchfab.com/3d-models/scuba-diver-3cffae9b572d4506b3025e29d6ff068c
Creative Commons Attribution 4.0 International
https://creativecommons.org/licenses/by/4.0/

Goy Theft Auto modifications: attached the unrigged T-pose mesh to the existing
player skeleton with generated skin weights for swimming and movement poses.

## shark

"Great White Shark" by Sealife Fan 3 (Sketchfab display name)
https://sketchfab.com/3d-models/great-white-shark-bf81b64f0121443da38112f706b7356f
The downloaded GLB's embedded author metadata names charliegodofsharks:
https://sketchfab.com/charliegodofsharks
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Goy Theft Auto rotates and scales the model and uses its Swim and Bite animations.

## hammerhead-shark

"Hammerhead Shark" by kenchoo
https://sketchfab.com/3d-models/hammerhead-shark-1bb18da3050843f687de6753fb31b7c5
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Based on "Realistic Shark Hammer 3D Model" by WildMesh 3D Free (https://skfb.ly/pvrpU),
also CC BY 4.0. Goy Theft Auto drops the unused extra UV sets, names the swim clip,
and rotates and scales the model.

## whale-shark

"Whale Shark 3D Model.zip" by CanYuTsai
https://sketchfab.com/3d-models/whale-shark-3d-modelzip-f9a2d0397d79403b82c57a2df59732d5

Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

For Goy Theft Auto (assets/models/whale-shark.glb, built by tools/assets/src/make-whale-shark.ts) the model is
turned nose forward and scaled, its front half widened and its head flattened, reduced from 40,128 to 9,000 triangles,
and its textures are removed. The skin is shaded procedurally in game.

## humpback

"High-Poly Humbpack Whale" by K9239
https://sketchfab.com/3d-models/high-poly-humbpack-whale-5a6a09f1c27e4d0f890f2a30c10d7a81
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

For Goy Theft Auto (assets/models/humpback.glb, built by tools/assets/src/make-whale.ts) its parts are merged into one mesh on its own colour and normal maps (its metal/roughness map is dropped), the body behind the flippers (sculpted mid-stroke) is straightened along a fitted curve, it is turned nose forward, scaled and reduced to about 22,800 triangles; ambient occlusion and body coordinates are baked into its vertex colours. The game shades its painted skin with its own roughness, mottling and water light.

## sperm-whale

"Sperm Whale" by Bluh (amongusgamer)
https://sketchfab.com/3d-models/sperm-whale-bcbd2c06fd5149e0b767dcc7f070919f
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

For Goy Theft Auto (assets/models/sperm-whale.glb, built by tools/assets/src/make-whale.ts) it is turned nose forward, scaled and reduced from 257,792 to 9,000 triangles; ambient occlusion and body coordinates are baked into its vertex colours. The skin is shaded procedurally in game.

## ss-minnow

SS Minnow III by gogiart
https://sketchfab.com/3d-models/ss-minnow-iii-a2aa3f9dc66446a4b2c275b9380fc41e
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The model is displayed as Paloma at Lantern Point Marina. Its scale, placement,
and collision and helm integration were adapted for Goy Theft Auto Brickell.

## destroyer

"USS Jack H. Lucas DDG-125" by hrd4588
https://sketchfab.com/3d-models/uss-jack-h-lucas-ddg-125-1c9229b49915454c8ff22605f8cc7b66
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The destroyer at her anchorage east of the cruise channel (154 m, bow to -Z). Converted by tools/assets/src/import-model.ts:
the helicopter parked on its flight deck dropped, turned bow to -Z, scaled to 154 m and sat on its keel, textures
re-encoded as 1024 px WebP. Her 5-inch Mk 45 is also cut out into destroyer-mk45.glb (tools/assets/src/destroyer-mk45.ts)
so every LOD of her hull carries the full-detail gun.

## submarine

"Atlantic Explorer Submarine(glb)" by JosephWPugsley
https://sketchfab.com/3d-models/atlantic-explorer-submarineglb-f1645a6ec3b54e81aed7b2c105cdd6e2
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The submarine for hire at the East Quay jetty head (6.4 m as imported and drawn 1.5x in game, nose to -Z). Converted by tools/assets/src/import-model.ts: its
interior seating dropped, scaled and sat on its keel, reduced from about 90,000 outside triangles to 45,000, textures re-encoded as
1024 px WebP.

## statue

Palma de Sal fountain sculpture

Young Centaur (Smiling Centaur), inventory ZKWawel 1770
Collection of Wawel Royal Castle, Poland
3D model by Virtual Museums of Małopolska. Digitisation by the Regional
Digitalisation Lab, Małopolska Institute of Culture (RDW MIC), for the Virtual
Museums of Małopolska Plus project.

Museum release under the CC0 1.0 Universal Public Domain Dedication
https://sketchfab.com/3d-models/sculpture-young-centaur-smiling-centaur-fd4e493639f84a6db992ed56d0be5ef4
https://creativecommons.org/publicdomain/zero/1.0/

Source file fd4e493639f84a6db992ed56d0be5ef4.glb from the public Zenodo archive
https://doi.org/10.5281/zenodo.21370453

The game adaptation removes the museum display base, fits the figure to the
fountain plinth, and adds the Tide Bearer’s gilded palmetto. The close model
uses reduced bronze color and normal maps. The distant model uses vertex colors.

## Lounge chair

The penthouse lounge chair uses Kuutti Siitonen’s [Mid Century Lounge Chair](https://polyhaven.com/a/mid_century_lounge_chair) under [CC0](https://polyhaven.com/license). This local preview uses 512 px textures from the 1K glTF. The footstool reuses the original seat cushion and metal pedestal. The chair and footstool share one mesh primitive and one material.

## Pedestrians (Microsoft Rocketbox, MIT)

Pinewatch street pedestrians

These rigged characters are from the Microsoft Rocketbox Avatar Library.
Copyright (c) 2020 Microsoft. The original MIT license is included in LICENSE.txt.
Original library: https://github.com/microsoft/Microsoft-Rocketbox
GLB conversion: https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb/tree/0df5f539f8a243eca03e3eff5ef0e0297059e381

Game file        Source model
civilian-1.glb   female-adult-03
civilian-2.glb   male-adult-09
civilian-3.glb   business-female-04
civilian-4.glb   male-adult-05
civilian-5.glb   female-adult-11
civilian-6.glb   police-male-03      (city patrol officers)
civilian-7.glb   security-female-01  (city and county officers)
civilian-8.glb   business-female-01  (bank teller, casino dealer)
civilian-9.glb   business-male-01    (bank customer)
civilian-10.glb  female-adult-05     (bank customer)
civilian-11.glb  female-adult-07     (Marisol)
civilian-12.glb  female-adult-13     (Della)
civilian-13.glb  male-adult-02       (resort guest Mateus)
civilian-14.glb  business-female-02  (resort guest Simone)
civilian-15.glb  female-adult-02     (resort guest Lucia)
civilian-16.glb  female-adult-09     (resort guest Adele)
civilian-17.glb  business-male-03    (resort guest Kenji)
civilian-18.glb  male-adult-12       (resort guest Victor)
civilian-19.glb  sports-male-01      (beach volleyball)
civilian-20.glb  sports-female-01    (beach volleyball, Luz at Club Lucero)
civilian-21.glb  sports-female-02    (basketball, Maya)
civilian-22.glb  sports-male-03      (basketball, Nico)
civilian-23.glb  female-adult-15     (beach club bartender)
civilian-24.glb  female-party-01     (Vera, Club Lucero VIP)
civilian-25.glb  security-male-01    (rural county deputies)
civilian-26.glb  female-party-02     (Club Lucero dancers)
civilian-27.glb  business-female-03  (player body)
civilian-28.glb  female-adult-08     (player body)
civilian-29.glb  female-adult-12     (player body)
civilian-30.glb  business-male-05    (player body)
civilian-31.glb  male-adult-04       (player body)
civilian-32.glb  male-adult-10       (player body)
civilian-33.glb  male-adult-15       (player body: Hasidic, rebuilt by tools/rig/hasidic.py with a new coat, beard, peyos and tzitzit)
civilian-34.glb  security-male-01    (cash truck guards: repainted in the fictional Bayvault uniform, navy BV shoulder patches, chest tab and back print)
civilian-35.glb  security-female-01  (cash truck guards: vest recoloured grey, navy cap, Bayvault prints in place of SECURITY)
civilian-36.glb  female-adult-10     (street cast)
civilian-37.glb  male-adult-18       (street cast)
civilian-38.glb  male-adult-17       (street cast)
civilian-39.glb  business-male-02    (street cast)

Pinewatch fitted these assets to its pedestrian animation rig for real-time rendering.

# Recorded sound credits

The tank's engine is [WAR-TANK-ENGINE AND CRAWLERS-Crawlers rattling and engine sounds-0004 by JoniHeinonen](https://freesound.org/people/JoniHeinonen/sounds/161894/) (a Leopard 2A4 recorded in Tampere, Finland), licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Edit: an 8-second steady stretch (24.4 to 33.0 s), its ends crossfaded into a seamless loop, high-passed at 30 Hz and level-matched, as `assets/audio/sfx/vehicles/tank-engine.ogg` (Opus) and `.m4a` (AAC). The game changes its playback speed and volume as the tank idles, drives and turns.

A car crushed under the tank plays [chieftanRunCrush1 by nicStage](https://freesound.org/people/nicStage/sounds/368667/) (a Chieftain Mk10 crushing a car), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Edit: the 2.5 seconds from 65.9 s (the loudest crunch), faded in and out and normalized, as `assets/audio/sfx/vehicles/tank-crush.ogg` and `.m4a`. Over it plays steel folding and scraping, mixed in-house (slowed, low-passed and layered) as `assets/audio/sfx/vehicles/car-crush-metal.ogg` and `.m4a` from [big metal side impact 3 scraping by Halleck](https://freesound.org/people/Halleck/sounds/121623/) and [Metal Creaks Groans by Cell31_Sound_Productions](https://freesound.org/people/Cell31_Sound_Productions/sounds/380403/), both licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and [Long Metal Creak by LoafDV](https://freesound.org/people/LoafDV/sounds/238289/) (CC0). The Leopard and Chieftain recordings were fetched through the LAION Freesound mirror.

The mortar's firing is [M224 Mortar Firing Close 03 by Nanashi](https://freesound.org/people/Nanashi/sounds/426161/) (a 60 mm M224 recorded close by), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Edit: trimmed to the shot and its tail, mixed to mono, high-passed and normalized, as `assets/audio/sfx/weapons/mortar-1.ogg` and `.m4a` (`tools/audio/mortar-sounds.py`). The incoming whistle, `weapons/mortar-incoming-1`, layers the first shell of [R18-04-Artillery Shells Fly Overhead by craigsmith](https://freesound.org/people/craigsmith/sounds/486035/) (CC0), reversed so it closes in, over a descending whistle synthesized by the same script. Both recordings were fetched through the LAION Freesound mirror.

Club Lucero and the Harbor Key beach DJ play these artist-supplied tracks on shuffle:

- Big Ole Healz Greatest Rhymes Ever
- Crawdaddy Healz Alligator Chedda
- Leaky Garbage Drip — TrashThug Healz x Yung Katsu
- Country Healy Trap
- Scoopin Dung (Poppin) — Trash Thug Healz
- Trojan Magnum Opus — Big Ole Healz

The home screen plays **Final Stand**, the owner's menu theme made with Suno and supplied by them, re-encoded to 128 kbps MP3 as `assets/audio/menu-final-stand.mp3`. Behind the menu loops one slow turn round all the islands, rendered from the game itself (`assets/video/menu-flight.mp4`, made by `tools/menu/`), and its type is [Saira Semi Condensed](https://fonts.google.com/specimen/Saira+Semi+Condensed) by the Saira Project Authors, licensed under the [SIL Open Font License 1.1](https://openfontlicense.org) (the 600 and 800 Latin weights from Fontsource, in `packages/client/src/fonts/`).

The sound effects listed below use edited mono recordings. Their source recordings carry the [CC0 1.0 public domain dedication](https://creativecommons.org/publicdomain/zero/1.0/).

| Game sound | Recording and artist | Edit |
| --- | --- | --- |
| Volleyball touches (`volley/bump-*`, `set-*`, `serve-*`, `spike-*`, `block-*`) | [08 Volleyball ball-3](https://freesound.org/people/16HPanskaResatko_Matej/sounds/497963/) and [09 Volleyball outdoor hit-2](https://freesound.org/people/16HPanskaResatko_Matej/sounds/497968/) by 16HPanskaResatko_Matej, [Volleyball by 13FPanska_Marval_Lukas](https://freesound.org/people/13FPanska_Marval_Lukas/sounds/379337/), fetched through the LAION Freesound mirror | Cut nine single hits (0.32 s each from just before the onset), sorted soft and dark to bright and hard by their spectra, high-passed at 80 Hz and normalized. Built by `reference/tools/sfx-build/build_volley.py`. |
| Volleyball into the sand (`volley/sand-*`) | [Heavy sand impacts by 200221-WeanBekker](https://freesound.org/people/200221-WeanBekker/sounds/543699/), fetched through the LAION Freesound mirror | Three thuds, 0.45 s each, high-passed at 40 Hz. |
| Volleyball referee (`volley/whistle-1`, `whistle-long-1`) | [Referee whistle sound by Rosa-Orenes256](https://freesound.org/people/Rosa-Orenes256/sounds/538422/) and [Referee whistle blow, gymnasium by SpliceSound](https://freesound.org/people/SpliceSound/sounds/218318/), fetched through the LAION Freesound mirror | The short blast whole for each point; the long gymnasium blast for the end of a game; high-passed at 300 Hz, tails faded. |
| Volleyball crowd (`volley/cheer-1`, `clap-1`) | [Small crowd cheering by misjoc](https://freesound.org/people/misjoc/sounds/400590/) and [small group applauding (48/24) by neilraouf](https://freesound.org/people/neilraouf/sounds/484513/), fetched through the LAION Freesound mirror | 3.6 s of the cheer and 4 s of the applause, faded in and out. |
| Basketball net | [Outdoor Basketball Shot.wav by fattirewhitey](https://freesound.org/people/fattirewhitey/sounds/381410/) | Isolated the opening nylon-net swish before the first bounce, rolled off road rumble, and faded the tail. |
| Plate glass | [Glass.ogg by egomassive](https://freesound.org/people/egomassive/sounds/536763/), based on Craig Smith’s CC0 recording “G26-07 Windows Breaking” | Trimmed the onset, retained the falling shards, and normalized the level. |
| Helicopter rotor (current) | [Helicopter Sounds by aquinn](https://lpc.opengameart.org/content/helicopter-sounds), CC0, from the user-supplied `helicopter.mp3` | Selected the third audible clip, 11.55–14.05 seconds; mixed to mono and crossfaded the final 0.32 seconds into the start to make a 2.18-second loop. The synthesized rotor remains the fallback if the file cannot load. |
| Falling and settling masonry | [Concrete Breaks Several Denoised by loganzsound](https://freesound.org/people/loganzsound/sounds/843339/) | Selected two separate impacts, removed the quiet lead-ins, and trimmed their tails. |
| Masonry break (walls, pillars, chunks) | Same recordings as the two rows above | Played from the shared break events (`GameAudio.masonryBreak`), with MP3 copies of the two `.ogg` impacts for Safari; the collapse recording plays when several panels go together. |
| Building collapse | [Bricks/Stones/Rocks/Gravel Falling by iwanPlays](https://freesound.org/people/iwanPlays/sounds/567249/) ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)) | Public high-quality MP3 preview of the creator's 4.2-second CC0 mix, saved as `building-collapse-567249.mp3`. The creator mixed three CC0 rock and masonry recordings. No samples edited; game gain balances it below nearby impacts. Attribution is not required. |
| Tank through wood | [35 wooden cracks/hits/destructions by Independent.nu](https://opengameart.org/content/35-wooden-crackshitsdestructions) (CC0) | `crack04.mp3.flac` from the pack, renamed `wood-crack.flac`; no audio samples edited. |
| Vehicle through house walls | [35 wooden cracks/hits/destructions by Independent.nu](https://opengameart.org/content/35-wooden-crackshitsdestructions) ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)) | `crack02.mp3.flac`, `crack03.mp3.flac`, and `crack06.mp3.flac` from the same pack, renamed `wood-crack-02.flac`, `wood-crack-03.flac`, and `wood-crack-06.flac`; no samples edited. Attribution is not required. |
| Breaking trees | [35 wooden cracks/hits/destructions by Independent.nu](https://opengameart.org/content/35-wooden-crackshitsdestructions) ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)) | `crack09.mp3.flac` from the pack, renamed `tree-crack-09.flac`; no samples edited. Attribution is not required. |
| Fatal shark bite | [Screaming “Help” by Fabrizio84](https://freesound.org/people/Fabrizio84/sounds/457961/) (CC0 1.0). | Mixed the call and intake of breath with the [Male_Scream_6.wav by tonsil5](https://freesound.org/people/tonsil5/sounds/416540/), then filtered the cry into submerged bubbles. |
| F-35B engine (`vehicles/jet-f35`) | [F-35B Jet Vertical Landing by qubodup](https://freesound.org/people/qubodup/sounds/162439/) (CC0 1.0), fetched through the LAION Freesound mirror | Took the steady full-power hover roar (2 to 14 s), high-passed at 25 Hz, levelled to -16 dB RMS and crossfaded the last 0.6 s into the start to make an 11.4-second loop. The game layers it with the existing `jet-whine` and `jet-roar` loops and changes pitch and tone with the throttle. |
| A tower giving way (`impacts/topple-creak-*`) | [Bending Metal](https://freesound.org/people/NachtmahrTV/sounds/556714/) by NachtmahrTV, [RockCrack01](https://freesound.org/people/falcospizaetus/sounds/489903/) and [RockCrack03](https://freesound.org/people/falcospizaetus/sounds/489905/) by falcospizaetus, and [Cracking Earthquake (cracking soil, cracking stone)](https://freesound.org/people/uagadugu/sounds/222521/) by uagadugu (all CC0 1.0), fetched through the LAION Freesound mirror | Two 5.4-second takes: the metal groan pitched down to 0.68x and low-passed, the rock cracks pitched down to about 0.7x with a deeper snap at the start, and the earthquake's rumble low-passed under them, soft-clipped and normalized, encoded as Opus and AAC. Built by `reference/tools/sfx-build/build_topple.py`. Attribution is not required. |
| Crushed under rubble (`impacts/body-crush-*`) | [bone flesh crush/ punch by satanicupsman](https://freesound.org/people/satanicupsman/sounds/144015/), [bonebreaker by morgothFLOW](https://freesound.org/people/morgothFLOW/sounds/124971/), [Bones Breaking 2](https://freesound.org/people/Gammelsmurfen778/sounds/474002/) and [Bones Breaking 3 by Gammelsmurfen778](https://freesound.org/people/Gammelsmurfen778/sounds/474003/), [Bones crunch human bone by Bonniefan2004](https://freesound.org/people/Bonniefan2004/sounds/573051/) and [goreSplat by ThefitzyG](https://freesound.org/people/ThefitzyG/sounds/414296/) (all CC0 1.0), fetched through the LAION Freesound mirror | Three 1.3-second takes, each a flesh thud (the punch, slowed to 0.8x and low-passed) under a different wet bone crunch and a splat, high-passed at 60 Hz, soft-clipped and normalized, encoded as Opus and AAC. Built by `reference/tools/sfx-build/build_body_crush.py`. Attribution is not required. |
| Jet ski engine (`vehicles/jetski-idle`, `jetski-run`, `jetski-hard`) | [jetski by sagetyrtle](https://freesound.org/people/sagetyrtle/sounds/36169/) (CC0 1.0), fetched through the LAION Freesound mirror | A real two-stroke personal watercraft on a lake. The steady stretch (13.5 to 29 s) high-passed at 30 Hz, levelled and crossfaded into a 14.5-second loop (`jetski-run`); the brighter, harder-revved stretch (77.4 to 89.6 s) as an 11.2-second loop (`jetski-hard`); and the run loop slowed to half speed and rolled off above 1.4 kHz as the idle (`jetski-idle`). The game crossfades the three by the throttle and pitches them with the revs. Built by `reference/tools/sfx-build/build_jetski.py`. Attribution is not required. |
| Military helicopter rotor (`vehicles/military-rotor`) | [MH-60S Sea Hawk Test Flight Rotor Loop by qubodup](https://freesound.org/people/qubodup/sounds/162437/) (CC0 1.0), fetched through the LAION Freesound mirror | Took 8 s of steady flight (62 to 70 s), high-passed at 25 Hz, levelled to -17.5 dB RMS and crossfaded 0.5 s into the start to make a 7.5-second loop for the Apache and the Black Hawk. |
| Military helicopter turbine (`vehicles/heli-turbine`) | [Helicopter interior, no rotor by schots](https://freesound.org/people/schots/sounds/265568/) (CC0 1.0), fetched through the LAION Freesound mirror | Took 8.5 s of the steady turbine whine (10 to 18.5 s), high-passed twice at 150 Hz, levelled to -20 dB RMS and crossfaded the last 0.5 s into the start to make an 8-second loop. Layered under the Apache's and the Black Hawk's rotor; its pitch rises as the rotor spools up. |
| F-35B gun (`weapons/cannon-*`) and the Apache's earlier chain gun (`weapons/chain-*`, since replaced) | [m230 chain gun burst 1 to 4 by qubodup](https://freesound.org/people/qubodup/sounds/67560/) (ids 67560 to 67563), [Mk 46 30mm gun - single shot](https://freesound.org/people/qubodup/sounds/162258/), [Firing 25mm from LAVS during training](https://freesound.org/people/qubodup/sounds/162262/) and [M61A2 Minigun by Seidhepriest](https://freesound.org/people/Seidhepriest/sounds/611449/) (all CC0 1.0), fetched through the LAION Freesound mirror | The Apache's chain gun is now the owner-supplied "apache_m230.mp3", **supplied by owner, source unknown** (see assets/audio/sfx/CREDITS.md). Earlier: cut each recorded M230 round (about 100 ms at 600 rpm) into its own clip and kept eight; the far-field takes are the 30 mm and 25 mm shots with their outdoor tails, low-passed at 2.2 kHz; the cannon clips are 100 ms slices of the steady M61A2 burst. High-passed, faded and encoded as Opus and AAC. Replaces the pitched-down machine-gun take. Built by `reference/tools/sfx-build/build_aircraft_guns.py`. Attribution is not required. |
| Crowd warnings | [Kenney’s Voiceover Pack](https://kenney.nl/assets/voiceover-pack), [My Voice Overs by pyro13djt](https://freesound.org/people/pyro13djt/packs/18677/), and [Screaming “Help” by Fabrizio84](https://freesound.org/people/Fabrizio84/sounds/457961/) | Selected male and female warnings and separate spoken takes of six street reactions. |
| Crowd cries | [Screaming, Shouting, Yelling by tonsil5](https://freesound.org/people/tonsil5/packs/23509/), [Woman Screaming by DanJFilms](https://freesound.org/people/DanJFilms/sounds/845164/), [Female RPG Voice Starter Pack by cicifyre](https://opengameart.org/content/female-rpg-voice-starter-pack), and [Male Adventurer by Brandon Song](https://opengameart.org/content/voice-clip-pack-male-adventurer-rpg) | Trimmed individual performances, level-matched and faded them, then packed the cries and warnings into one mono Opus track. |

# Recorded sound effects

Every recording in this folder comes from [Freesound](https://freesound.org) and carries the [CC0 1.0 public domain dedication](https://creativecommons.org/publicdomain/zero/1.0/), so attribution is not required. We credit the recordists anyway. Files were fetched through the LAION Freesound mirror, then trimmed, mixed to mono, high-passed, level-matched, looped with crossfades where they repeat, and encoded as Opus. The `*-far` gunshot and explosion takes are derived from the close takes listed here (air-absorption filtering plus a long outdoor tail); they add no new source material.

`public/sound-manifest.js` maps each game sound to its files. Categories load lazily the first time a sound in them plays, and the synthesized sound plays until then or if a file fails to load.

## Weapons and explosions (`weapons/`)

| Recording | Recordist |
| --- | --- |
| [ZM 014A S01](https://freesound.org/people/_Linus_Sebastian/sounds/493628/) | _Linus_Sebastian |
| [ZM 014A S02](https://freesound.org/people/_Linus_Sebastian/sounds/493627/) | _Linus_Sebastian |
| [ZM 014A S03](https://freesound.org/people/_Linus_Sebastian/sounds/493626/) | _Linus_Sebastian |
| [ZM 014A S04](https://freesound.org/people/_Linus_Sebastian/sounds/493625/) | _Linus_Sebastian |
| [ZM 014A S05](https://freesound.org/people/_Linus_Sebastian/sounds/493632/) | _Linus_Sebastian |
| [ZM 014A S06](https://freesound.org/people/_Linus_Sebastian/sounds/493631/) | _Linus_Sebastian |
| [ZM 017A S01](https://freesound.org/people/_Linus_Sebastian/sounds/492312/) | _Linus_Sebastian |
| [ZM 017A S02](https://freesound.org/people/_Linus_Sebastian/sounds/492311/) | _Linus_Sebastian |
| [ZM 017A S03](https://freesound.org/people/_Linus_Sebastian/sounds/492310/) | _Linus_Sebastian |
| [ZM 017A S04](https://freesound.org/people/_Linus_Sebastian/sounds/492309/) | _Linus_Sebastian |
| [ZM 017A S05](https://freesound.org/people/_Linus_Sebastian/sounds/492316/) | _Linus_Sebastian |
| [ZM 017A S06](https://freesound.org/people/_Linus_Sebastian/sounds/492315/) | _Linus_Sebastian |
| [Sniper Rifle Firing Shot (1)](https://freesound.org/people/FilmmakersManual/sounds/522429/) | FilmmakersManual |
| [Sniper Rifle Firing (3)](https://freesound.org/people/FilmmakersManual/sounds/522259/) | FilmmakersManual |
| [Sniper Rifle Firing (2)](https://freesound.org/people/FilmmakersManual/sounds/522260/) | FilmmakersManual |
| [Sniper Rifle Firing Shot (4)](https://freesound.org/people/FilmmakersManual/sounds/522359/) | FilmmakersManual |
| [Heavy Machine Gun (](https://freesound.org/people/FilmmakersManual/sounds/522464/) | FilmmakersManual |
| [Heavy Machine Gun (](https://freesound.org/people/FilmmakersManual/sounds/522465/) | FilmmakersManual |
| [Heavy Machine Gun (](https://freesound.org/people/FilmmakersManual/sounds/522441/) | FilmmakersManual |
| [MiniGun Shooting (Awesome Sound)](https://freesound.org/people/Steelskull/sounds/153492/) | Steelskull |
| [rpg launcher  three shots](https://freesound.org/people/klangfabrik/sounds/249298/) | klangfabrik |

The rocket motor's flight loop (`weapons/rocket-1`) is not a recording: it is synthesized by `tools/audio/rocket-loop.py` (filtered noise, motor crackle and flutter) and released under CC0 like the rest.

The missile seeker's growl and lock tone and the warning tones inside a locked-on vehicle (search chirp, lock beeps, missile warble) are not recordings either: `packages/client/src/audio/lock-tone.ts` synthesizes them at run time. The Stinger's launch reuses the rocket launcher's recording above (played a little higher), and the tank's smoke dischargers reuse the rendered flare-salvo pops.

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

## Gulls (`birds/`)

Four herring-gull calls cut from one close recording: [Seagull by Vurca](https://freesound.org/people/Vurca/sounds/318092/) ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), fetched through the LAION Freesound mirror). `gull-1` to `gull-3` are single calls and `gull-alarm` is a two-second run of agitated calls. Each was trimmed, mixed to mono, high-passed at 350 Hz, level-matched and faded, with an AAC (`.m4a`) copy for browsers that cannot decode Opus. Attribution is not required.

## Dogs (`animals/`)

Barks, growls, a bite, whimpers and yelps for the walked dogs, all [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) Freesound recordings fetched through the LAION Freesound mirror. Each was trimmed, mixed to mono, high-passed at 150 Hz, level-matched and faded, with an AAC (`.m4a`) copy for browsers that cannot decode Opus. Attribution is not required.

| Recording (file) | Author |
| --- | --- |
| [Dog Barking Single 1](https://freesound.org/people/SpaceJoe/sounds/483181/) (`dog-bark-1`) | SpaceJoe |
| [Dog Barking Single 2](https://freesound.org/people/SpaceJoe/sounds/483180/) (`dog-bark-2`) | SpaceJoe |
| [Dog Barking Single 3](https://freesound.org/people/SpaceJoe/sounds/483187/) (`dog-bark-3`) | SpaceJoe |
| [Dog Barking Single 4](https://freesound.org/people/SpaceJoe/sounds/483186/) (`dog-bark-4`) | SpaceJoe |
| [Growling Dog 1](https://freesound.org/people/SpaceJoe/sounds/483188/) (`dog-growl-1`) | SpaceJoe |
| [Growling Dog 2](https://freesound.org/people/SpaceJoe/sounds/483190/) (`dog-growl-2`) | SpaceJoe |
| [Aggressive Barking Dog - 1](https://freesound.org/people/SpaceJoe/sounds/483176/) (`dog-bite-1`) | SpaceJoe |
| [Dog Whimper 1](https://freesound.org/people/aunrea/sounds/495656/) (`dog-whimper-1`) | aunrea |
| [Dog Whimper 2](https://freesound.org/people/aunrea/sounds/495661/) (`dog-whimper-2`) | aunrea |
| [Dog's Yelping 5](https://freesound.org/people/unfa/sounds/160474/) (`dog-yelp-1, dog-yelp-2`) | unfa |
| [Dog's Yelping 6](https://freesound.org/people/unfa/sounds/160477/) (`dog-yelp-3`) | unfa |

## Shark-kill voices and gurgles (`voice/`, `water/`)

All four sources are [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) Freesound recordings, fetched through the LAION Freesound mirror. Attribution is not required. Each clip was trimmed, mixed to mono, level-matched and faded, with an AAC (`.m4a`) copy for browsers that cannot decode Opus.

| Clip | Source | Processing |
| --- | --- | --- |
| `voice/drown-scream-1`, `drown-scream-2` | [39-gritos hombre by Tomycatts](https://freesound.org/people/Tomycatts/sounds/429336/) | Two separate screams, band-limited to 120 Hz to 1.5 kHz with a 9 Hz tremolo so they sound submerged. |
| `voice/drown-scream-3` | [muffled angry screaming by Reitanna](https://freesound.org/people/Reitanna/sounds/343900/) | The whole take, with the same underwater filtering. |
| `water/gurgle-1` | [Drowning by sarson](https://freesound.org/people/sarson/sounds/144201/) | The opening 2.6 s, high-passed at 80 Hz. |
| `water/gurgle-2` | [Bubbles Short 1 by SilentStrikeZ](https://freesound.org/people/SilentStrikeZ/sounds/389626/) | 2.2 s of blown bubbles, high-passed at 80 Hz. |

## Burning screams (`voice/burn-scream-*`)

People on fire scream these as they run. All sources are [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) Freesound recordings, fetched through the LAION Freesound mirror. Attribution is not required. Each clip was cut to one scream, high-passed at 90 Hz, mixed to mono, loudness-matched (-17 LUFS) and faded, with an AAC (`.m4a`) copy for browsers that cannot decode Opus.

| Clip | Source | Processing |
| --- | --- | --- |
| `voice/burn-scream-m-1` | [Male Scream 2 by tonsil5](https://freesound.org/people/tonsil5/sounds/416536/) | The whole take. |
| `voice/burn-scream-m-2`, `burn-scream-m-3` | [human male scream 4](https://freesound.org/people/JohnsonBrandEditing/sounds/243380/) and [human male scream 3](https://freesound.org/people/JohnsonBrandEditing/sounds/243381/) by JohnsonBrandEditing | The whole takes. |
| `voice/burn-scream-m-4`, `burn-scream-m-5` | [Man screaming by Archeos](https://freesound.org/people/Archeos/sounds/325548/) | Two separate screams (4.6 s and 19.1 s in). |
| `voice/burn-scream-m-6` | [Man screams in pain by stuxer](https://freesound.org/people/stuxer/sounds/401210/) | The whole take. |
| `voice/burn-scream-f-1` to `burn-scream-f-3` | [WOMAN SCREAM](https://freesound.org/people/queen_westeros/sounds/222584/), [WOMAN SCREAM](https://freesound.org/people/queen_westeros/sounds/222541/) and [WOMAN SCREAM](https://freesound.org/people/queen_westeros/sounds/222544/) by queen_westeros | The whole takes (the first cut to 3.6 s). |
| `voice/burn-scream-f-4` | [Girl Screams Raw File by Volonda](https://freesound.org/people/Volonda/sounds/439518/) | One scream, 16.2 s in. |
| `voice/burn-scream-f-5` | [screams2 by Reitanna](https://freesound.org/people/Reitanna/sounds/215391/) | One scream, 16.7 s in. |

## tire-squeal

Tire squeal recording: "Chrysler LHS tire squeal 04 (04-25-2009).wav"
Creator: audible-edge
Source: https://freesound.org/people/audible-edge/sounds/71739/
License: Creative Commons Zero 1.0 (CC0), https://creativecommons.org/publicdomain/zero/1.0/
Asset: Freesound's high-quality MP3 preview of the same recording, re-encoded to 64 kbps mono (tire-squeal-64k.mp3) to keep the first download small.

## traffic-sedan

"Generic Sedan Car" by MMC Works (mmcworks)
https://sketchfab.com/3d-models/58c33766470d46e7b2aed542650494e5
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from Sketchfab's download API.

A modern four-door sedan of the author's own generic design (no maker's badges), drawn as civilian traffic. Prepared by
tools/assets/src/prep-car.ts with tools/assets/cars/generic-sedan.json: its parts named for the car layout, the engine,
suspension, brakes, door cards and wipers dropped, its 25 materials folded into 8 flat-factor ones (paint, glass, black
trim, chrome, tail lights, interior, tyre, rim), and the paint's ambient-occlusion map baked into its colour map. Then
converted by tools/assets/src/import-model.ts (--car --ry 180 --length 4.85 --ground --tris 24000 --error 0.006):
oriented nose to -Z, the wheels moved under hub pivots, reduced to about 25,000 triangles with the paint's normals
worked out again after simplifying (body-normals.ts), and colour maps only (1024 px WebP).

## traffic-police

"2001 Crown Victoria Police Interceptor Game Prop" by 8sianDude (haoliu95)
https://sketchfab.com/3d-models/9f30d360cee343efb5a441978ddb57bd
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from Sketchfab's download API.

A full-size 2000s American patrol sedan with a modelled interior, drawn as the police cruiser. The wheels were cut out
of the shared wheel mesh by tools/assets/src/split-wheels.ts, then prepared by tools/assets/src/prep-car.ts with
tools/assets/cars/cvpi-police.json: the model's roof light bar dropped (the game draws its own flashing bar), the
maker's oval badges on the boot and grille painted out, the lamp lenses split off the window glass, its materials folded
into body, glass, lenses, interior, cabin, plate and wheels, and ambient occlusion baked into the colour maps. Then
converted by tools/assets/src/import-model.ts (--car --ry 180 --length 5.39 --ground --tris 24000 --error 0.006):
oriented nose to -Z, the wheels moved under hub pivots, reduced to about 24,000 triangles with the paint's normals
worked out again after simplifying (body-normals.ts), and colour maps only (1024 px WebP).

## traffic-wagon

"MMC Generic Small SUV Car" by MMC Works (mmcworks)
https://sketchfab.com/3d-models/5db696c6ed5d4bdc87905c1040fa072a
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from Sketchfab's download API.

A modern compact SUV of the author's own generic design (no maker's badges), drawn as civilian traffic in the wagon's slot. Prepared by
tools/assets/src/prep-car.ts with tools/assets/cars/generic-suv.json: its parts named for the car layout, the engine,
suspension, brakes, chassis, exhaust, door cards, wipers, pedals and roof lining dropped, the black cladding painted into its
paint's colour map split off as black trim, its materials folded into 9 flat-factor ones (paint, glass, lenses, black trim, chrome, tail lights, interior, tyre, rim), and ambient occlusion
baked into the paint's colour map. Then converted by tools/assets/src/import-model.ts (--car --ry 180 --length 4.5
--ground --tris 24000 --error 0.006): oriented nose to -Z, the wheels moved under hub pivots, reduced to about 25,000
triangles with the paint's normals worked out again after simplifying (body-normals.ts), and colour maps only (1024 px WebP).

## traffic-taxi

"2001 Crown Victoria Taxi Game Prop" by 8sianDude (haoliu95)
https://sketchfab.com/3d-models/2429a825ff1646568e8e6e1453f9c501
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from Sketchfab's download API.

A full-size 2000s yellow cab with a modelled interior and roof sign, drawn as civilian traffic (it keeps its yellow).
The wheels were cut out of the shared wheel mesh by tools/assets/src/split-wheels.ts, then prepared by
tools/assets/src/prep-car.ts with tools/assets/cars/cvpi-taxi.json: the real cab company's door logos replaced with a
"Bay Cab" label of our own and its rear sticker covered, the maker's oval badges painted out, its materials folded into
body, glass, lenses, interior, cabin, plate, sign and wheels, and ambient occlusion baked into the colour maps. Then
converted by tools/assets/src/import-model.ts (--car --ry 180 --length 5.39 --ground --tris 24000 --error 0.006):
oriented nose to -Z, the wheels moved under hub pivots, reduced to about 24,000 triangles with the paint's normals
worked out again after simplifying (body-normals.ts), and colour maps only (1024 px WebP).

## traffic-compact

"Generic Sport Coupé Car" by MMC Works (mmcworks)
https://sketchfab.com/3d-models/820a13c4831c41959ce75e6c2014e882
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from Sketchfab's download API.

A modern two-door sport coupé of the author's own generic design (no maker's badges), drawn as civilian traffic in the compact's slot.
Prepared by tools/assets/src/prep-car.ts with tools/assets/cars/generic-coupe.json: its parts named for the car layout,
the floor pan, engine, radiator, dampers, exhaust, wipers and door cards dropped, the black vents and sills painted into its paint's colour map split off
as black trim, its materials folded into 9 flat-factor ones (paint, glass, lenses, black trim, chrome, tail lights, interior, tyre, rim), and ambient occlusion baked into the
paint's colour map. Then converted by tools/assets/src/import-model.ts (--car --ry 180 --length 4.6 --ground --tris 24000
--error 0.006): oriented nose to -Z, the wheels moved under hub pivots, reduced to about 26,000 triangles with the
paint's normals worked out again after simplifying (body-normals.ts), and colour maps only (1024 px WebP).

## traffic-armored

"MD '84 Armored - Low poly model" by Daniel Zhabotinsky (DanielZhabotinsky)
https://sketchfab.com/3d-models/md-84-armored-low-poly-model-26e809cce40e4359a3199649f12ef295
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from Sketchfab (uid 26e809cce40e4359a3199649f12ef295).

A conventional-cab cash-in-transit van, drawn as the armored cash truck. Repainted for the game: the body panels
recoloured silver, the lower front bumper navy, and the fictional "Bayvault Armored Transport" livery (an original
wordmark and shield, no real company's) added as decals on the box sides and cab doors. The rear doors are taken out
(the client draws its own, which swing open when they're blown). Then converted by tools/assets/src/import-model.ts:
oriented nose to -Z and fitted to the truck's 6 m box, the wheels moved under hub pivots, parts nobody sees from the
street (suspension, plates) dropped, reduced to about 9,000 triangles, and colour maps only (512 px WebP, the livery
1024 px) with plain material factors.

## traffic-pickup

"Nissan 4x4" by appsnation (appsnation.co)
https://sketchfab.com/3d-models/d456b981fe25478d8c8d51b047e9c524
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded from Sketchfab's download API.

A full-size four-door crew-cab pickup with a modelled interior, drawn as civilian traffic. Prepared by
tools/assets/src/prep-car.ts with tools/assets/cars/pickup-4x4.json: the maker's badges on the grille and tailgate and
the model name above the grille cut away (no real maker's marks are drawn), its paint, plastics, chrome and rims simplified
keeping their normals and the tyre treads thinned, and its materials folded into flat-factor paint, glass, lenses, black trim, chrome, tail
lights, interior, tyre and rim. Then converted by tools/assets/src/import-model.ts (--car --ry 180 --length 5.7 --ground
--tris 100000, so no second simplifying pass): oriented nose to -Z and the wheels moved under hub pivots, about
56,000 triangles. Flat colours only, no textures.

## vehicle-person-hit

Vehicle-person impact sound: "Dull thud" by gregoryweir (Gregory Weir).
Source: https://commons.wikimedia.org/wiki/File:Dull_thud.ogg
Original recording: PDSounds record 770, a hand striking a cardboard box.
License: public domain, released by the author; free to use and redistribute, including commercially.
The game uses the Wikimedia Commons Ogg Vorbis copy without modification.

## animations/quaternius

Universal Animation Library by Quaternius
https://quaternius.com, store page https://quaternius.itch.io/universal-animation-library
Licensed under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/
These are single-clip splits of the library's `UAL1.glb` (sha256 d1cb4537efa4c06a953ca951e5935062f88c2580ac68e45045592d587bddb43d), unmodified, in place (no root motion).
Taken from the third-party mirror https://github.com/sprited-ai/sprute (`motions/quaternius`), not from Quaternius directly. Re-download from the store page to confirm the license before the game is public.
Used in the game: swim-fwd and swim-idle (swimming), punch-jab and punch-cross (street fights and players' fists), hit-head, hit-chest and hit-stomach (flinches), all retargeted onto the Rocketbox Bip01 rig by `tools/rig/rocketbox.py` into `animations/rocketbox/female.glb` and `male.glb`. Also crawl-fwd and crawl-idle (the infected who have lost their legs), retargeted the same way into their own sets, `animations/rocketbox/female-zombie.glb` and `male-zombie.glb`, loaded only when a crawling infected is drawn. Players' crouch and prone use crouch-fwd, crouch-bwd, crouch-left, crouch-right, crawl-fwd and crawl-idle, retargeted the same way into `animations/rocketbox/female-stance.glb` (fetched with the jump clips, or the first time anyone crouches or goes prone). Climbing ledges uses climb-enter and climb-exit, retargeted the same way into `animations/rocketbox/female-ledge.glb` (fetched with the jump clips, or the first time anyone climbs).

## animations/rocketbox

Microsoft Rocketbox Avatar Library animations (male and female idle, walk, run, fast run, crouch in, crouch idle, crouch out, door pull)
https://github.com/microsoft/Microsoft-Rocketbox, `Assets/Animations`
Copyright (c) 2020 Microsoft. MIT License, see `assets/animations/rocketbox/LICENSE.md`.
Files are unmodified FBX. `female.glb` is built from them by `tools/rig/rocketbox.py clips`: the clips are made in place (forward travel removed, hip sway and bob kept) and rebaked onto the Female_Adult_03 rig; `male.glb` the same way onto the Male_Adult_09 rig. The crouch and door-pull (`try_door_outwards`, as `doorPull`) clips come from the library's `all_animations_max_motextr_static` folder, except the male crouch in and out, which only exist in `all_animations_max_motextr_xy`.

## animations/rocketbox/female-hoops and male-hoops (CMU Graphics Lab Motion Capture Database)

Basketball dribble and jump shot from the CMU Graphics Lab Motion Capture Database, http://mocap.cs.cmu.edu (subject 86, take 86_14: "bouncing basketball, shooting basketball, dribble basketball, two handed dribble"), the chest pass from subject 15, take 15_12 ("basketball - dribble, lay-up shot, pass"), and the lay-up used for the dunk from subject 124, take 124_06 ("Basketball Lay Up"). The database was created with funding from NSF EIA-0196217. CMU's terms: the data is free for all uses, including commercial products, but may not be resold directly; crediting the database is requested.
Used through Bruce Hahne's BVH conversion (cgspeed.com), mirrored at https://github.com/una-dinosauria/cmu-mocap (`data/086/86_14.bvh`, `data/015/15_12.bvh`, `data/124/124_06.bvh`).
`tools/rig/rocketbox.py clips` retargets four spans onto the Rocketbox Bip01 rigs, in place: `dribble` (86_14, 17.20 to 20.75 s, four right-handed beats), `shot` (86_14, 5.5 to 7.1 s, gather, jump shot and landing), `pass` (15_12, 16.8 to 18.0 s, a two-handed chest pass) and `dunk` (124_06, 2.4 to 4.4 s, the last steps, take-off, one-handed lay-up and landing).

## animations/rocketbox/female-volley and male-volley (CMU Graphics Lab Motion Capture Database)

Beach volleyball's moves, from the CMU Graphics Lab Motion Capture Database, http://mocap.cs.cmu.edu. CMU has no volleyball takes, so each is the closest real motion: `block` from subject 13, take 13_10 ("jump up to grab, reach for, tiptoe", 9.75 to 10.9 s: both arms up and a hop); `dig` from subject 127, take 127_23 ("Run Dive Over Roll Run", 0.2 to 0.55 s: the last steps and the launch onto the hands, cut before the dive rolls over); `spike` from subject 124, take 124_06 ("Basketball Lay Up", 2.4 to 4.4 s: the approach steps, a jump and a one-armed reach); and `serve` from subject 124, take 124_01 ("Baseball Pitch", 2.6 to 4.4 s: the overhead arm swing). The database was created with funding from NSF EIA-0196217. CMU's terms: the data is free for all uses, including commercial products, but may not be resold directly; crediting the database is requested.
Used through Bruce Hahne's BVH conversion (cgspeed.com), mirrored at https://github.com/una-dinosauria/cmu-mocap. Retargeted onto the Rocketbox Bip01 rigs, in place, by `tools/rig/rocketbox.py clips` (see tools/rig/README.md).

## animations/rocketbox/female-club and male-club (CMU Graphics Lab Motion Capture Database, Quaternius)

Club Lucero's dancers, from the CMU Graphics Lab Motion Capture Database, http://mocap.cs.cmu.edu: `pole` from subject 55, take 55_02 ("lambada dance", 3.50 to 10.43 s: hips swaying with one arm raised, the hand the client puts on the pole), `sway` from subject 142, take 142_18 ("Sexy", 13.67 to 18.77 s) and `pose` from subject 137, take 137_37 ("Sexy Lady Wait", 7.77 to 11.93 s). The database was created with funding from NSF EIA-0196217; the data is free for all uses, including commercial products, but may not be resold directly; crediting the database is requested.
Used through Bruce Hahne's BVH conversion (cgspeed.com), mirrored at https://github.com/una-dinosauria/cmu-mocap (`data/055/55_02.bvh`, `data/142/142_18.bvh`, `data/137/137_37.bvh`). Loop spans were picked where the first and last poses match.
`male-club` holds the seated patrons' `sit`: Quaternius `sitting-idle` (CC0, see animations/quaternius) retargeted onto the male Bip01 rig. Both sets are built by `tools/rig/rocketbox.py clips` and loaded only when the club's interior is built.

## animations/rocketbox/female-party and male-party (CMU Graphics Lab Motion Capture Database, Quaternius)

The Beach Club crowd's clips, from the CMU Graphics Lab Motion Capture Database, http://mocap.cs.cmu.edu: the twist from subject 141, take 141_12 ("Dance, Twist"), salsa steps from subject 61, take 61_01 ("salsa dance"), the charleston from subject 93, take 93_03 ("charleston_01"), cheering from subject 79, take 79_69 ("very happy"), sipping a drink from 79_39 ("sipping martinee") and talking with the hands from subject 18, take 18_08 ("conversation - explain with hand gestures"). The database was created with funding from NSF EIA-0196217. CMU's terms: the data is free for all uses, including commercial products, but may not be resold directly; crediting the database is requested.
Used through Bruce Hahne's BVH conversion (cgspeed.com), mirrored at https://github.com/una-dinosauria/cmu-mocap (`data/141/141_12.bvh`, `data/061/61_01.bvh`, `data/093/93_03.bvh`, `data/079/79_69.bvh`, `data/079/79_39.bvh`, `data/018/18_08.bvh`).
`tools/rig/rocketbox.py clips` retargets these spans onto the Rocketbox Bip01 rigs, in place, each chosen to loop (its first and last poses match): `twist` (141_12, 0.80 to 3.43 s), `salsa` (61_01, 4.37 to 8.77 s), `charleston` (93_03, 1.00 to 2.33 s), `cheer` (79_69, 0.07 to 6.77 s), `drink` (79_39, 0.07 to 6.70 s) and `chat` (18_08, 8.43 to 16.23 s). The set's `sit` is the Quaternius Universal Animation Library's `sitting-idle` (CC0), as in the seat set.

## models/characters (Microsoft Rocketbox, MIT)

The Rocketbox pedestrians (formerly `models/civilians`, fitted to a 14-bone rig), rebuilt with their original 80-bone Bip01 rig and skin weights.
Rig and mesh: https://github.com/microsoft/Microsoft-Rocketbox, `Assets/Avatars/<group>/<name>/Export/<name>.fbx`. Copyright (c) 2020 Microsoft, MIT.
Materials come from the earlier GLB conversion of the same avatar. Built by `tools/rig/rocketbox.py avatar`. The file-to-avatar mapping is in `assets/models/characters/SOURCES.txt`.

## materials (ambientCG, CC0)

PBR texture sets for the building kit, streets, sidewalks, the beach and the marina's timber, from ambientCG (https://ambientcg.com).
Licensed under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ (attribution not required; listed for provenance).

| Material | ambientCG asset | Source page |
| --- | --- | --- |
| stucco | Plaster003 | https://ambientcg.com/view?id=Plaster003 |
| plaster | PaintedPlaster017 | https://ambientcg.com/view?id=PaintedPlaster017 |
| concrete | Concrete034 | https://ambientcg.com/view?id=Concrete034 |
| roof | Concrete044C | https://ambientcg.com/view?id=Concrete044C |
| sidewalk | PavingStones136 | https://ambientcg.com/view?id=PavingStones136 |
| grass | Grass004 | https://ambientcg.com/view?id=Grass004 |
| asphalt | Asphalt031 | https://ambientcg.com/view?id=Asphalt031 |
| tile | Tiles107 | https://ambientcg.com/view?id=Tiles107 |
| metal | Metal049A | https://ambientcg.com/view?id=Metal049A |
| sand | Ground093C | https://ambientcg.com/view?id=Ground093C |
| deck (East Quay marina deck boards) | Wood059 | https://ambientcg.com/view?id=Wood059 |
| piling (marina pilings, stringers, fascia) | Wood062 | https://ambientcg.com/view?id=Wood062 |
| rust (the shipwreck's hull, decks and bulkheads) | Metal064 | https://ambientcg.com/view?id=Metal064 |
| reef-rock (the reef wall down the drop-off) | Rock063 | https://ambientcg.com/view?id=Rock063 |
| travertine (Palazzo Mare trim, columns, balustrades; Casa Luma cladding, terraces, floors; the Harbor Key bank's facades) | Travertine009 | https://ambientcg.com/view?id=Travertine009 |
| teak (Casa Luma soffits, screens, deck furniture) | Wood049 | https://ambientcg.com/view?id=Wood049 |
| pool-tile (Casa Luma infinity pool) | Tiles132A | https://ambientcg.com/view?id=Tiles132A |
| travertine-pavers (Palazzo Mare terraces and pool deck) | Tiles143 | https://ambientcg.com/view?id=Tiles143 |
| court-pavers (Palazzo Mare drive and motor court) | PavingStones146 | https://ambientcg.com/view?id=PavingStones146 |
| barrel-tile (Palazzo Mare roofs, relief only) | RoofingTiles008 | https://ambientcg.com/view?id=RoofingTiles008 |

Downloaded as the 1K-JPG sets by `tools/assets/src/import-materials.ts`, which resizes them to 1024 px and packs ambient occlusion, roughness and metalness into one `orm.jpg` per material (`assets/materials/<name>/`). The asset build re-encodes them as WebP at 1024 and 512 px.

## kit/building-kit (ours)

The modular building kit (walls, windows, storefronts, balconies, corners, art-deco trim, parapets, roofs and rooftop units) is authored in code in `tools/assets/src/kit.ts` for this project and generated by the asset build. No third-party geometry.

## props/casino/chandelier-deco

"Art Deco Chandelier" by Rixx (rixx_vr)
https://sketchfab.com/3d-models/art-deco-chandelier-2dec4b96bb7b4e4595c69ca001c58afa
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. The art-deco gold and glass chandelier for the casino atrium and lobbies. Scaled to 3 m tall.
Converted by tools/assets/src/import-model.ts.

## props/casino/lounge-sofa-green

"Luxurious royal green sofa, two-seater" by klava88
https://sketchfab.com/3d-models/luxurious-royal-green-sofa-two-seater-583be14ccd6942b98ddc38b766bbc6c7
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. Green velvet two-seat sofa with gilded frame, 2 m wide, floor at y = 0. Reduced to 9,000 triangles.
Converted by tools/assets/src/import-model.ts.

## props/casino/lounge-armchair-green

"Green velvet luxury armchair" by Verticle (verticle)
https://sketchfab.com/3d-models/green-velvet-luxury-armchair-cedd15447b994922870e8d42129958e7
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. Matching green velvet armchair, about 1 m tall, floor at y = 0. Reduced to 8,000 triangles.
Converted by tools/assets/src/import-model.ts.

## props/casino/planter-bronze-vase

"Bronze Ornamental Vase" by Daniil Lebedev (seedee)
https://sketchfab.com/3d-models/bronze-ornamental-vase-b6ee5655b0fb48769e277304af985313
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. A dark bronze urn used as a planter, 0.9 m tall, floor at y = 0.
Converted by tools/assets/src/import-model.ts.

## props/casino/planter-urn

"Garden Urn" by Lyskilde (longtail)
https://sketchfab.com/3d-models/garden-urn-c0c7f5fa24704a23b0f3cbdd689b8176
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. A stone urn on a pedestal, planted with violets. 0.9 m tall, floor at y = 0.
Converted by tools/assets/src/import-model.ts.

## props/docks/cleat

"Dock Cleat" by buggyprince
https://sketchfab.com/3d-models/dock-cleat-421736f05c1a452f8f25b21ab6a020f0
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. An iron horn cleat for the marina docks: 0.3 m long, base plate on y = 0, long axis along X.
Converted by tools/assets/src/import-model.ts.

## officers/swat-tactical

"S.W.A.T. Operator" by SpatialNeglect (jeandiz)
https://sketchfab.com/3d-models/swat-operator-9e82fabf26194896b5ad4a364d864eab
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. A tactical officer on the standard 65-bone Mixamo skeleton (bones named `mixamorig:Hips`, `mixamorig:Spine2` and so on, numeric suffixes stripped), 1.82 m tall, skin weights kept, animation removed, 22,700 triangles, textures 512 px WebP. Built by tools/assets/src/import-rigged.ts. It still needs a retarget onto the Bip01 clip sets or the Quaternius clips, and a call on whether the rifle stays on the model.

## props/casino/statue-bronze-poseidon

"Zeus or Poseidon from the Artemision" by SMK - National Gallery of Denmark (smkmuseum)
https://sketchfab.com/3d-models/zeus-or-poseidon-from-the-artemision-d4876aa609304682945145debedfc77e
Released under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ (attribution not required; listed for provenance).

A cast of the ancient bronze god, for the atrium. The scan has no colour, so the material is set to bronze (base colour, metallic 0.9, roughness 0.38). Reduced from 209,000 to 24,000 triangles, 2.2 m long (arms out), feet on y = 0.

## props/docks/ladder

"CC0 - Pool Ladder 3" by plaggy
https://sketchfab.com/3d-models/cc0-pool-ladder-3-43cbe4e6e68140e1ad202cf8a3e53650
Despite the title, Sketchfab lists it as Creative Commons Attribution, so it is credited as CC BY 4.0.
https://creativecommons.org/licenses/by/4.0/

A stainless two-step ladder with grab rails, used as the marina boarding ladder: 1.2 m tall, feet on y = 0, 2,088 triangles. Converted by tools/assets/src/import-model.ts. Metallic, so it reads black without an environment map.


## props/estate/sofa-classic

"Sofa 01" from Poly Haven
https://polyhaven.com/a/Sofa_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/armchair-classic

"Arm Chair 01" from Poly Haven
https://polyhaven.com/a/ArmChair_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/armchair-green

"Green Chair 01" from Poly Haven
https://polyhaven.com/a/GreenChair_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/coffee-table-carved

"Coffee Table 01" from Poly Haven
https://polyhaven.com/a/CoffeeTable_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/console-carved

"Classic Console 01" from Poly Haven
https://polyhaven.com/a/ClassicConsole_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/table-round-pedestal

"Round Wooden Table 01" from Poly Haven
https://polyhaven.com/a/round_wooden_table_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/dining-chair-tufted

"Dining Chair 02" from Poly Haven
https://polyhaven.com/a/dining_chair_02
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/chandelier-brass

"Chandelier 01" from Poly Haven
https://polyhaven.com/a/Chandelier_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/bust-marble

"Marble Bust 01" from Poly Haven
https://polyhaven.com/a/marble_bust_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/vase-blue-white

"Antique Ceramic Vase 01" from Poly Haven
https://polyhaven.com/a/antique_ceramic_vase_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/sofa-chesterfield

"Sofa 02" from Poly Haven
https://polyhaven.com/a/sofa_02
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/lounge-chair-mid-century

"Mid Century Lounge Chair" from Poly Haven
https://polyhaven.com/a/mid_century_lounge_chair
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/armchair-modern

"Modern Arm Chair 01" from Poly Haven
https://polyhaven.com/a/modern_arm_chair_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/coffee-table-modern

"Modern Coffee Table 01" from Poly Haven
https://polyhaven.com/a/modern_coffee_table_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/sideboard-modern

"Modern Wooden Cabinet" from Poly Haven
https://polyhaven.com/a/modern_wooden_cabinet
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/pendant-globe

"Modern Ceiling Lamp 01" from Poly Haven
https://polyhaven.com/a/modern_ceiling_lamp_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/ottoman-leather

"Ottoman 01" from Poly Haven
https://polyhaven.com/a/Ottoman_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/stool-metal

"Metal Stool 02" from Poly Haven
https://polyhaven.com/a/metal_stool_02
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/estate/plant-potted

"Potted Plant 04" from Poly Haven
https://polyhaven.com/a/potted_plant_04
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Furniture for Lantern Point's walk-in mansions (packages/client/src/estate-houses.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/casino/supper-tub-chair

"Black Leather Tub Armchair" by bigshape
https://sketchfab.com/3d-models/black-leather-tub-armchair-0df27ac6c90643a5bd0e003fc3ce62fe
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
Converted by tools/assets/src/import-model.ts. Reduced to 3,000 triangles.

## props/casino/grand-piano

"Grand Piano" by Raphael Baget (Raphael.Baget)
https://sketchfab.com/3d-models/grand-piano-77ef2018382f4165a65372e594ed538e
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
Converted by tools/assets/src/import-model.ts. Then edited: the model's 2.3 m ground plane is removed (it made the fit
size the piano by the floor tile, so it came out 0.8 m long) and the piano is scaled to real size, 1.96 m long, 1.51 m
wide, 1.04 m tall with the lid prop up (keys at the -X end).

## props/casino/wine-bottle-glass

"Wine Bottle and Glass" by JoeDev
https://sketchfab.com/3d-models/wine-bottle-and-glass-13027525814d4c4ea07d4e12549cb9ef
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
Converted by tools/assets/src/import-model.ts.

## props/casino/floor-lamp-brass

"Classic Brass Floor Lamp | Free" by Paulo Petrone (paulopetrone)
https://sketchfab.com/3d-models/classic-brass-floor-lamp-free-6a622c7295c64317bcf8166ff23f9aa5
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
Converted by tools/assets/src/import-model.ts.

## props/casino/sconce-deco

"Art deco wall sconce light" by dibyaranjanswain.42005
https://sketchfab.com/3d-models/art-deco-wall-sconce-light-3eb947de8c9246debdef3ce43cd5ffcf
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
Converted by tools/assets/src/import-model.ts.

## props/casino/lounge-sofa-red

"Luxurious royal sofa with pillows, two seats." by klava88
https://sketchfab.com/3d-models/luxurious-royal-sofa-with-pillows-two-seats-a54b2ac109d146fb80cfc37c9da26cfb
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
Converted by tools/assets/src/import-model.ts.

## props/casino/bar-stool-leather

"Leather High Bar Stool" by Nosakhae (NosTeam)
https://sketchfab.com/3d-models/leather-high-bar-stool-b117e9bb6647471cbba974430dfd3726
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
Converted by tools/assets/src/import-model.ts.

## Casino interior materials (ambientCG, CC0)

marble-white Marble021, marble-black Marble016, marble-checker Tiles074, walnut Wood066, velvet Fabric026, carpet Carpet016, onyx Onyx015 (https://ambientcg.com/view?id=<asset>). Imported by tools/assets/src/import-materials.ts.

## props/casino/slot-machine

"Slot-machine" by nermin
https://sketchfab.com/3d-models/slot-machine-b853ed93538a4405949800ab501606d8
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. The source holds two machines side by side; only the left one (its own cabinet and art) is kept, so one model is one machine. Scaled to 1.65 m tall.
Converted by tools/assets/src/import-model.ts.

## props/casino/blackjack-table

"Blackjack Table" by Ravi Jangid (ravijangid.rv)
https://sketchfab.com/3d-models/blackjack-table-baf7e3cbd14140ca81ea1a79d28fb635
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. Scaled to 2.65 m wide (felt at about 0.92 m).
Converted by tools/assets/src/import-model.ts.

## environments/music-hall

"Music Hall 01" by Sergej Majboroda, Poly Haven
https://polyhaven.com/a/music_hall_01
Licensed CC0 1.0 Universal (public domain)

The 1k HDR, used as the casino interior's image-based light.

## props/street/bin

"Metal Trash Can" by GurJas Studios, from Poly Haven
https://polyhaven.com/a/metal_trash_can
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

A knockable sidewalk bin (shared/props.ts streetFurniture). 1k glTF, the clean can only (the rusted copy dropped), floor at y = 0.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated to 2,000 triangles).

## props/street/hydrant

"Fire Hydrant" by Gonçalo Felício, from Poly Haven
https://polyhaven.com/a/fire_hydrant
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

A knockable curbside hydrant. 1k glTF, the clean hydrant with its caps and chain (the aged copy dropped), 0.8 m tall, floor at y = 0.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated to 2,500 triangles).

## props/street/bench

"Painted Wooden Bench" by Kirill Sannikov, from Poly Haven
https://polyhaven.com/a/painted_wooden_bench
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

A knockable sidewalk bench. 1k glTF, 1.16 m long along X, floor at y = 0.
Converted by tools/assets/src/import-model.ts (512 px textures).

## props/street/cafe-table, props/street/cafe-chair

"Outdoor Table Chair Set 01" by James Ray Cock, from Poly Haven
https://polyhaven.com/a/outdoor_table_chair_set_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Knockable sidewalk café tables, each with two chairs. 1k glTF split into the table and one chair, floor at y = 0.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## props/street/parking-meter

"Parking Meter Scan LOWPOLY" by evan4129
https://sketchfab.com/3d-models/parking-meter-scan-lowpoly-c0f5e3e1c8a64ab3b64d4b077bd09210
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. A photoscanned single-head meter on its post, 1.45 m tall, floor at y = 0. A knockable curbside prop that bends over at its foot.
Converted by tools/assets/src/import-model.ts (512 px textures, 2,000 triangles).

## props/casino/statue-marble-amphora

"Girl With Amphora - Statue" by 3dhdscan
https://sketchfab.com/3d-models/71edd9efc26548758924ec455ac4a197
Licensed under CC Attribution 4.0: https://creativecommons.org/licenses/by/4.0/

A marble garden statue for the casino's garden. Reduced from 15,900 to 12,000 triangles, 2.3 m tall, 1024 px textures, feet on y = 0. Converted by tools/assets/src/import-model.ts.

## props/casino/urn-garden

"Garden Urn" by longtail
https://sketchfab.com/3d-models/c0c7f5fa24704a23b0f3cbdd689b8176
Licensed under CC Attribution 4.0: https://creativecommons.org/licenses/by/4.0/

A stone urn for the casino's garden walks. 4,300 triangles, 1.2 m tall, 512 px textures. Converted by tools/assets/src/import-model.ts.

## airport/atr-72

"ATR 72-600" by Isidor Goo (AirplaneChef)
https://sketchfab.com/3d-models/atr-72-600-c3be63d009f546b697f542cfc4d6f56b
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The regional airliner parked nose-in at the airport terminal's stand (27.2 m). Converted by tools/assets/src/import-model.ts: cockpit screens, seats and cabin interior dropped, its black-exported "white" materials painted white, every flat-coloured part baked to vertex colours on one material (`--bake-colors`), reduced to 15,000 triangles.

## airport/business-jet

"Miljet" by dannzjs
https://sketchfab.com/3d-models/miljet-c9c7a5d09850485bbe198c793078c50f
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

A business jet on the airport's apron (21 m). Converted by tools/assets/src/import-model.ts: cabin interior dropped, reduced to 12,000 triangles.

## airport/cessna-172

"Cessna 172Kr (with cockpit) (ver III)" by TonyWony
https://sketchfab.com/3d-models/cessna-172kr-with-cockpit-ver-iii-e104f0a64da5499d9b8b9d60dc896cf8
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The light planes tied down on the airport's general aviation apron (11 m span). Converted by tools/assets/src/import-model.ts: instruments, seats and cockpit interior dropped, flat-coloured parts baked to vertex colours, textures resized to 512 px.

## airport/baggage-cart

"Airport baggage equipment (cart) lowpoly" by propmaker1
https://sketchfab.com/3d-models/airport-baggage-equipment-cart-lowpoly-7ae8444bb5044376a04ee7bb0664ff39
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The covered baggage carts on the airport apron (3 m). Converted by tools/assets/src/import-model.ts: scaled and set on the ground.

## airport/aircraft-tug

"Airport Tug" by flightmaster177
https://sketchfab.com/3d-models/airport-tug-388e668f8143432fb82c1268e1f9ab81
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The baggage tugs on the airport apron (3.3 m). Converted by tools/assets/src/import-model.ts: reduced from 216,000 to 5,000 triangles, texture resized to 512 px.

## airport/shuttle-bus

"City Bus - rigged | РоАЗ-5236" by Yo.Ri
https://sketchfab.com/3d-models/city-bus-rigged-5236-36646fcf41da498ca24a02f4b6fb1d95
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The airport's drivable shuttle buses (11 m). Downloaded through the Sketchfab download API and converted by tools/assets/src/import-model.ts --car: skin baked, interior and shadow plane dropped, wheels on hub pivots, scaled and set on the ground; the body's glass made opaque (tinted) and the stray emissive and base-colour factors reset to plain.

## airport/fuel-truck

"Airport Fuel Truck" by Nguyentuannghia 64
https://sketchfab.com/3d-models/airport-fuel-truck-15a96ac34ece464480a9b8620dc3a3d3
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The refueller by the business jets (8.5 m). Converted by tools/assets/src/import-model.ts: scaled and set on the ground.

## military/control-tower

"Air Traffic Control Tower" by abass20
https://sketchfab.com/3d-models/air-traffic-control-tower-84f215391662453680e646649d42b264
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. The military base's control tower, scaled in the client to 26 m. Textures resized to 1024 px with gltf-transform.

## military/watchtower

"Watch tower" by _SeF_
https://sketchfab.com/3d-models/watch-tower-042f327a0f4c4fc9bf458903666bb257
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. The military base's perimeter watchtowers, scaled in the client to 9 m. Textures resized to 1024 px with gltf-transform.

## military/humvee-m998

"HMMWV M998A1 (soft top)" by 42manako
https://sketchfab.com/3d-models/hmmwv-m998a1-soft-top-ffbc4b053628413fb84acf5b89595d96
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. The military base's drivable Humvees, 4.93 m long, with the wheels cut out into their own nodes so they turn and steer.

## military/m142-himars

"MLRS - Low Himars" by degyuser
https://sketchfab.com/3d-models/mlrs-low-himars-1f6d5dd9a2d9432c87e626fa0a88c5d5
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. The military base's drivable M142 HIMARS rocket truck, 7 m long. Changes: the six wheels and the launcher pod were cut out into their own nodes so they roll, steer and raise; the mesh was decimated; the flat grey colour maps were replaced by olive-drab paint colours.

## military/m1-abrams

"M1 Abrams" by Artem Goyko
https://sketchfab.com/3d-models/m1-abrams-2577a4eccbc74b2da6dba5bfd09b7511
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. The military base's drivable tank, 9.77 m long with its gun. Changes: turned nose to -Z and scaled to the real tank's size; cut into hull, turret and gun on their own pivots so the turret traverses and the gun elevates; the track links drawn cut out instead of blended, and the paint's metal cut to a trace. Nothing was remodelled or repainted.

## military/fim-92-stinger

"FIM-92 Stinger (Low-Poly)" by GoldbergR
https://sketchfab.com/3d-models/fim-92-stinger-low-poly-c97e321bae1249a78ac4eed43a932ed7
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. The lock-on launcher found on the military base (1.52 m), and its missile in flight. The client lifts the missile's meshes out of the tube; nothing was remodelled or repainted.

## military/guard-booth

"Guard Booth with interior" by castleonsandYT
https://sketchfab.com/3d-models/guard-booth-with-interior-181cd7b921c14f70ba5b64d3f4fdd8db
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. The military base's checkpoint booth, at its real size (2.7 m). Textures resized to 512 px with gltf-transform.

## props/casa/* (Casa Luma)

From Poly Haven, licensed under CC0 1.0 Universal (public domain), https://creativecommons.org/publicdomain/zero/1.0/:

- props/casa/sofa: "Sofa 03", https://polyhaven.com/a/sofa_03
- props/casa/dining-chair: "Gallinera Chair", https://polyhaven.com/a/gallinera_chair
- props/casa/side-table: "Side Table Tall 01", https://polyhaven.com/a/side_table_tall_01
- props/casa/planter: "Planter Box 02", https://polyhaven.com/a/planter_box_02
- props/casa/fire-pit: "Stone Fire Pit", https://polyhaven.com/a/stone_fire_pit
- props/casa/vase: "Ceramic Vase 03", https://polyhaven.com/a/ceramic_vase_03
- props/casa/coffee-table: "Modern Coffee Table 02", https://polyhaven.com/a/modern_coffee_table_02

Furniture for Casa Luma (packages/client/src/casa-luma-view.ts). 1k glTF, floor at y = 0, front facing +Z.
Converted by tools/assets/src/import-model.ts (512 px textures, decimated).

## military/ah-64-apache

"Boeing AH-64D Apache Combat Helicopter" by Muhamad Mirza Arrafi
https://sketchfab.com/3d-models/boeing-ah-64d-apache-combat-helicopter-c3b58008c46b45048fdd7dd283a3c8c8
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. Turned nose to -Z and scaled to its real size (17.9 m overall) with tools/assets/src/import-model.ts. The game cuts the main and tail rotors out at load time and spins them.

## military/uh-60-black-hawk

"Sikorsky UH-60M Blackhawk" by Muhamad Mirza Arrafi
https://sketchfab.com/3d-models/sikorsky-uh-60m-blackhawk-12b4e525676a49678ac3006b360c8750
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. Turned nose to -Z, scaled to its real size (19.9 m overall) and decimated to 30k triangles with tools/assets/src/import-model.ts. The game cuts the main and tail rotors out at load time and spins them.

## military/f-35b

"F-35B Lightning II - RAF 617 Squadron" by mgg8
https://sketchfab.com/3d-models/f-35b-lightning-ii-raf-617-squadron-1161f64164ce481189ce67d39502c068
Public domain (CC0 1.0)
https://creativecommons.org/publicdomain/zero/1.0/

Downloaded through the Sketchfab download API. Turned nose to -Z and decimated to 40k triangles with tools/assets/src/import-model.ts. The game cuts the landing gear out at load time to retract it.

## Reef scans (assets/models/reef)

### reef/barrel-sponge

"Giant Barrel Sponge" by Patric
https://sketchfab.com/3d-models/giant-barrel-sponge-14302a1d886d415c926476185dc64c85
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

A giant barrel sponge on its patch of reef rock. Merged, reduced, re-centred and its texture resized (photogrammetry scan downloaded from Sketchfab).

### reef/boulder-star

"Boulder Star Coral / Orbicella franksi" by Patric
https://sketchfab.com/3d-models/boulder-star-coral-orbicella-franksi-2487c41810fa418595d1331c13aeda85
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

A boulder star coral head. Merged, reduced, re-centred and its texture resized (photogrammetry scan downloaded from Sketchfab).

### reef/brain-coral

"Photorealistic Brain Coral" by Patric
https://sketchfab.com/3d-models/photorealistic-brain-coral-b474815522af41cdb609899d6e520fac
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

A brain coral on its rock. Merged, reduced, re-centred and its texture resized (photogrammetry scan downloaded from Sketchfab).

### reef/elkhorn

"Elkhorn Coral / Acropora palmata" by Patric
https://sketchfab.com/3d-models/elkhorn-coral-acropora-palmata-ce0fdf05ab8c4a0e94015cf3798cbc45
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

An elkhorn coral stand. Merged, reduced, re-centred and its texture resized (photogrammetry scan downloaded from Sketchfab).

### reef/lobed-star

"Lobed Star Coral / Orbicella annularis" by Patric
https://sketchfab.com/3d-models/lobed-star-coral-orbicella-annularis-c0cd7232d2d94ffe994fdc2850625fc2
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

A lobed star coral head. Merged, reduced, re-centred and its texture resized (photogrammetry scan downloaded from Sketchfab).

### reef/wooden-wreck

"Shipwreck" by alban
https://sketchfab.com/3d-models/shipwreck-92b6b5db46fb4c2e91803594423cd18b
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The wooden wreck east of the reefs. Merged, reduced, re-centred and its texture resized (photogrammetry scan downloaded from Sketchfab).

### reef/sunken-plane

"Sunken plane in the Morrison Quarry" by christian.remillard
https://sketchfab.com/3d-models/sunken-plane-in-the-morrison-quarry-4afaf7f755dd41d2963dc6bdcf79c6b5
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

A twin-engine plane on the plateau's edge in the debris field. The scanned quarry floor round it was cut away, then it was turned, reduced and its texture resized (photogrammetry scan downloaded from Sketchfab).
## props/garden/rose-cards

"Rose bush" by RosticOstafi
https://sketchfab.com/3d-models/rose-bush-3f97dc47b0fd4b1382f169d2f1d3b309
Licensed under CC Attribution 4.0: https://creativecommons.org/licenses/by/4.0/

Only this model's textures are used: the photographed rose blossom and the four-sprig rose leaf atlas, on two unit quads so the asset pipeline compresses them (tools/assets/src/make-garden-cards.ts). The casino garden draws them as instanced blossom and leaf cards on its rose shrubs (packages/client/src/foliage.ts). 512 px textures.

## materials/boxwood

"Low poly Bush (Buxus)" by arekusandoru.kurobe
https://sketchfab.com/3d-models/low-poly-bush-buxus-d3383bb111bc49d6a9d6cfe810e3058b
Licensed under CC Attribution 4.0: https://creativecommons.org/licenses/by/4.0/

A 512 px seamless crop of the model's baked leaf maps (colour, normal, roughness), drawn dark under the leaf cards of the casino hedges and topiary (packages/client/src/foliage.ts).


## props/park/monstera

"Tropical Plant" by alint on Sketchfab
https://sketchfab.com/3d-models/tropical-plant-3ee280726f1f496e9b2377d43b4cbb2d
Licensed under CC Attribution 4.0 (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Planting for Lantern Park (packages/client/src/lantern-park.ts). Converted by tools/assets/src/import-model.ts (specular-glossiness converted to metal-roughness first) and packed into one alpha-tested material by tools/assets/src/atlas-foliage.ts (textures rearranged into an atlas, wrapped bark flattened to its average colour, normal maps dropped).

Also planted in Caffè Lanterna's terrace troughs, window boxes and indoor pots (packages/client/src/lantern-cafe.ts).

## props/park/sago

"Sago Palm, Game ready, Low poly, baked textures." by Valykor on Sketchfab
https://sketchfab.com/3d-models/sago-palm-game-ready-low-poly-baked-textures-85c86658224a4fe493f0f35091635555
Licensed under CC Attribution 4.0 (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Planting for Lantern Park (packages/client/src/lantern-park.ts). Converted by tools/assets/src/import-model.ts (specular-glossiness converted to metal-roughness first) and packed into one alpha-tested material by tools/assets/src/atlas-foliage.ts (textures rearranged into an atlas, wrapped bark flattened to its average colour, normal maps dropped).

## props/park/bromeliad

"BROMELIADS PLANTS" by wasis007 on Sketchfab
https://sketchfab.com/3d-models/bromeliads-plants-0930b42ec567469b8cdeaa93d37c9f06
Licensed under CC Attribution 4.0 (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Planting for Lantern Park (packages/client/src/lantern-park.ts). Converted by tools/assets/src/import-model.ts (decimated from 22k triangles) and packed into one alpha-tested material by tools/assets/src/atlas-foliage.ts (textures rearranged into an atlas, wrapped bark flattened to its average colour, normal maps dropped).

## props/park/elephant-ear

"Elephant Ear Plant" by BANDANNA (BAND_ANNA) on Sketchfab
https://sketchfab.com/3d-models/elephant-ear-plant-9cd6cf1553844d4999530f8916991cef
Licensed under CC Attribution 4.0 (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Planting for Lantern Park (packages/client/src/lantern-park.ts). Converted by tools/assets/src/import-model.ts and packed into one alpha-tested material by tools/assets/src/atlas-foliage.ts (textures rearranged into an atlas, wrapped bark flattened to its average colour, normal maps dropped).

## props/park/hibiscus

"Realistic HD Chinese hibiscus (6/20)" by PlantCatalog on Sketchfab
https://sketchfab.com/3d-models/realistic-hd-chinese-hibiscus-620-805e6e8c0dad4860970a1588827a8c5a
Licensed under CC Attribution 4.0 (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Planting for Lantern Park (packages/client/src/lantern-park.ts). Converted by tools/assets/src/import-model.ts (decimated from 13.6k triangles) and packed into one alpha-tested material by tools/assets/src/atlas-foliage.ts (textures rearranged into an atlas, wrapped bark flattened to its average colour, normal maps dropped).

Also planted in Caffè Lanterna's terrace troughs, window boxes and indoor pots (packages/client/src/lantern-cafe.ts).

## props/park/ixora

"Realistic HD Chinese jungle geranium (6/10)" by PlantCatalog on Sketchfab
https://sketchfab.com/3d-models/realistic-hd-chinese-jungle-geranium-610-38916dda0334496c98b3aa19772fb3c7
Licensed under CC Attribution 4.0 (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Planting for Lantern Park (packages/client/src/lantern-park.ts). Converted by tools/assets/src/import-model.ts (jungle geranium is Ixora; decimated from 6.6k triangles) and packed into one alpha-tested material by tools/assets/src/atlas-foliage.ts (textures rearranged into an atlas, wrapped bark flattened to its average colour, normal maps dropped).

Also planted in Caffè Lanterna's terrace troughs, window boxes and indoor pots (packages/client/src/lantern-cafe.ts).

## marina-palm

"Date Palm" by evolveduk
https://sketchfab.com/3d-models/date-palm-11acf710e6c149daa8d6fb8cdc5d087f
Licensed under CC Attribution 4.0: https://creativecommons.org/licenses/by/4.0/

The street palm (all 195 of them, and the knockable ones). 5,318 triangles, 7 m tall with its feet on y = 0, 512 px colour-only textures (--color-only). Converted by tools/assets/src/import-model.ts. `marina-palm-far.glb` is the same palm with about 40% of its fronds (2,428 triangles, 256 px textures), made by tools/assets/src/make-palm-far.ts, drawn past the near range. `marina-palm-distant.glb` keeps about 12% of the fronds (1,073 triangles), made by the same script (`0.12 marina-palm-distant`), drawn past 60 m on the Low tier. It replaces an earlier palm whose source was not recorded.

## animations/rocketbox/female-kick (CMU Graphics Lab Motion Capture Database)

The player's kick (a bare-handed swing at a dog), from the CMU Graphics Lab Motion Capture Database, http://mocap.cs.cmu.edu: subject 10, take 10_02 ("soccer kick", 2.50 to 3.75 s: the plant step and a low right-footed kick). The database was created with funding from NSF EIA-0196217. CMU's terms: the data is free for all uses, including commercial products, but may not be resold directly; crediting the database is requested.
Used through Bruce Hahne's BVH conversion (cgspeed.com), mirrored at https://github.com/una-dinosauria/cmu-mocap (`data/010/10_02.bvh`).

## animations/rocketbox/female-hostage and male-hostage (CMU Graphics Lab Motion Capture Database)

The bank hold-up's clips, from the CMU Graphics Lab Motion Capture Database, http://mocap.cs.cmu.edu: hands up, from subject 13, take 13_10 ("jump up to grab, reach for, tiptoe"); cowering with the hands over the head, from subject 77, take 77_09 ("duck to avoid flying object"); and the manager handing the vault keycard over, from subject 80, take 80_06 ("paying for something"). The database was created with funding from NSF EIA-0196217. CMU's terms: the data is free for all uses, including commercial products, but may not be resold directly; crediting the database is requested.
Used through Bruce Hahne's BVH conversion (cgspeed.com), mirrored at https://github.com/una-dinosauria/cmu-mocap (`data/013/13_10.bvh`, `data/077/77_09.bvh`, `data/080/80_06.bvh`, `data/023/23_03.bvh`). The kneel is from subject 23, take 23_03 ("A sits, holds face in hands; B kneels, comforts A", subject B).

## animations/rocketbox/female-idles and male-idles (CMU Graphics Lab Motion Capture Database)

The street crowd's idles, from the CMU Graphics Lab Motion Capture Database, http://mocap.cs.cmu.edu: subject 40, take 40_11 ("wait for bus", 22.6 to 32.6 s), subject 140, take 140_07 ("Idle", 1.9 to 5.9 s), subject 139, take 139_02 ("Shifting Weight", 2.9 to 6.9 s) and subject 113, take 113_21 ("Standing Still", 0.5 to 10.5 s). The database was created with funding from NSF EIA-0196217. CMU's terms: the data is free for all uses, including commercial products, but may not be resold directly; crediting the database is requested.
Used through Bruce Hahne's BVH conversion (cgspeed.com), mirrored at https://github.com/una-dinosauria/cmu-mocap (`data/040/40_11.bvh`, `data/140/140_07.bvh`, `data/139/139_02.bvh`, `data/113/113_21.bvh`). Retargeted onto the Rocketbox Bip01 rigs, in place, by `tools/rig/rocketbox.py clips` (see tools/rig/README.md).

## props/estate/chandelier-grand, props/estate/chandelier-crystal

"Antique Bronze & Crystal Chandelier" by crystal_3D
https://sketchfab.com/3d-models/antique-bronze-crystal-chandelier-d591f9057836424a96586acf98b7ca4e
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. The great hall's chandelier at Palazzo Mare (5 m tall) and a smaller copy for its rooms. The source is 400,000 triangles, mostly loose crystals and beads, so a share of the crystals was dropped (tools/assets/src/thin-components.ts) before converting with tools/assets/src/import-model.ts: the hall's keeps 70% of them (121,000 triangles), the rooms' 15% (30,000).

## props/palazzo/counter-stool

"Counter Stool 01" by Dominik Lebiedowicz (dominik_lebiedowicz)
https://sketchfab.com/3d-models/counter-stool-01-72772460843d443bbe16f9ede0572c6b
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The Palazzo Mare kitchen's island stools (knockable seats, packages/client/src/seats-view.ts). Converted by
tools/assets/src/import-model.ts: reduced from 6,844 to 4,000 triangles, 512 px textures, floor at y = 0, front facing +Z.

## props/palazzo/lantern

"Lantern Chandelier 01" from Poly Haven
https://polyhaven.com/a/lantern_chandelier_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The two lanterns over the Palazzo Mare kitchen's island (packages/client/src/palazzo-mare-view.ts). 1k glTF converted by
tools/assets/src/import-model.ts (5,000 triangles, 512 px textures, its foot at y = 0).

## props/home/armchair

"Modern Arm Chair 01" from Poly Haven
https://polyhaven.com/a/modern_arm_chair_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The armchair in walk-in homes, flats and lobbies (packages/client/src/venue-props.ts): the mansions' props/estate/armchair-modern converted again with 128 px textures, so the flats by the spawn cost little to download. 1k glTF, floor at y = 0, front facing +Z. Converted by tools/assets/src/import-model.ts.

## props/home/coffee-table

"Modern Coffee Table 01" from Poly Haven
https://polyhaven.com/a/modern_coffee_table_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The coffee table in walk-in homes, flats and lobbies (packages/client/src/venue-props.ts): the mansions' props/estate/coffee-table-modern converted again with 128 px textures. 1k glTF, floor at y = 0. Converted by tools/assets/src/import-model.ts.

## props/home/sofa-grey

"Sofá - IKEA NOCKEBY" by Filipe.Soares
https://sketchfab.com/3d-models/sofa-ikea-nockeby-db5d6bbf7f34482ca1be89456fcc4070
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

A grey-blue fabric sofa for the walk-in homes, flats and lobbies (packages/client/src/venue-props.ts). Decimated to 3,500 triangles and sized to 2.1 m long with tools/assets/src/import-model.ts (128 px textures). Nothing was remodelled or repainted.

## props/home/sofa-corner

"Scandinavian Corner Sofa" by Stuffin3D.com (noobozkurt)
https://sketchfab.com/3d-models/scandinavian-corner-sofa-e106818c22574e16aebbd7d2ce4d2599
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

A cream three-seat sofa for the walk-in homes, flats and lobbies (packages/client/src/venue-props.ts). Decimated from 29,902 to 3,800 triangles and sized to 2.3 m long with tools/assets/src/import-model.ts (128 px textures).

## props/home/plant-monstera

"Monstera Deliciosa Potted Mid-Century plant" by Giora (ChubbyPanda)
https://sketchfab.com/3d-models/monstera-deliciosa-potted-mid-century-plant-1ab9bf841df04c07b1819be596327629
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The floor plant in walk-in homes, offices, shops and lobbies (packages/client/src/venue-props.ts). Decimated from 9,310 to 2,600 triangles with tools/assets/src/import-model.ts (192 px textures). Nothing was remodelled or repainted.

## props/home/bed-velvet

"Double Bed 160x200 cm Midnight Blue Velvet" by Stuffin3D.com (noobozkurt)
https://sketchfab.com/3d-models/double-bed-160x200-cm-midnight-blue-velvet-d11b7ff1ea984b808c0a31003eeb9b5d
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The double bed in walk-in homes and flats (packages/client/src/venue-props.ts). Decimated from 29,910 to 9,000 triangles and sized to 2.15 m long with tools/assets/src/import-model.ts (128 px textures).

## props/yard/rib-tender

"Boat Zodiak" by Vladyslav Holhanov (vladicom08)
https://sketchfab.com/3d-models/boat-zodiak-cf39507764784e89b74cf5e9c438d686
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The inflatable tender up on its cradle in the Lantern Yacht Club service yard (packages/client/src/venue-props.ts). Decimated from 46,008 to 6,000 triangles, turned bow-first and sized to 3.8 m long with tools/assets/src/import-model.ts. Its single untextured grey material was set to a darker tube grey (#5a5f64).

## props/shop/barber-chair

"Barber Shop Chair 01" from Poly Haven
https://polyhaven.com/a/BarberShopChair_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The chairs in Sal's Cuts (packages/client/src/venue-props.ts). 1k glTF, floor at y = 0, front facing +Z, 4,280 triangles.
Converted by tools/assets/src/import-model.ts (256 px textures).

## props/shop/cash-register

"Cash Register 01" from Poly Haven
https://polyhaven.com/a/CashRegister_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The tills on the walk-in shops' counters (packages/client/src/venue-props.ts). 1k glTF, base at y = 0, decimated from 9,927 to 2,504 triangles.
Converted by tools/assets/src/import-model.ts (128 px textures: it is a small thing on a counter).

## props/bar/pool-table

"Pool Table" by Pieter Ferreira (Badboy17Aiden)
https://sketchfab.com/3d-models/pool-table-4dcb0e9d6802443fb4f8ea8ff79c2dc4
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The pool table in the Low Tide bar (packages/client/src/venue-props.ts). The cue floating over the table was cut off, then it was decimated from 6,826 to 3,499 triangles and sized to 2.0 m long with tools/assets/src/import-model.ts (512 px textures). Nothing was remodelled or repainted.

## smg-mp5

"Low-Poly HK MP5" by TastyTony
https://sketchfab.com/3d-models/low-poly-hk-mp5-80980f757c2c463ebc73460a31611652
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Used as the submachine gun in Zombie Survival. Converted with `tools/assets/src/import-model.ts` (specular-glossiness to metal-roughness, turned muzzle-forward, sized to 0.7 m). Nothing was remodelled or repainted.

## lmg-m249

"Low-Poly M249 SAW" by TastyTony
https://sketchfab.com/3d-models/low-poly-m249-saw-76011c365636451c90a8e3a46c2d8ca5
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Used as the light machine gun in Zombie Survival. Converted with `tools/assets/src/import-model.ts` (turned muzzle-forward, sized to 1.04 m). Nothing was remodelled or repainted.

## fish/yellowfin-tuna

"CC0 キハダ 🐟 Yellowfin Tuna, Thunnus albacares" by ffish.asia / floraZia.com
https://sketchfab.com/3d-models/cc0-yellowfin-tuna-thunnus-albacares-d4eeea976932414d91fc786ce6cec547
Released under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ (attribution not required; listed for provenance).

The yellowfin tuna of the open sea (1.25 m body in game). A photogrammetry scan of a market fish (1,387,218 triangles). Reduced to about 6,000 triangles with Blender's collapse decimator (tools/rig/decimate.py), its UDIM texture tiles packed into one atlas and the colour-chart card in the scan dropped (tools/assets/src/make-fish.ts), then turned nose to -X and sized to 1 m by tools/assets/src/import-model.ts. Nothing was repainted. Swimming is applied in game.

## fish/bluefin-tuna

"CC0 クロマグロ 🐟 Pacific Bluefin Tuna, T. orientalis" by ffish.asia / floraZia.com
https://sketchfab.com/3d-models/cc0-pacific-bluefin-tuna-t-orientalis-88d6e843abfb44d086341323e99b83ac
Released under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ (attribution not required; listed for provenance).

The bluefin tuna of the deep water (1.6 m body in game). A photogrammetry scan of a market fish (1,167,187 triangles). Reduced to about 6,000 triangles with Blender's collapse decimator (tools/rig/decimate.py), its UDIM texture tiles packed into one atlas and the colour-chart card in the scan dropped (tools/assets/src/make-fish.ts), then turned nose to -X and sized to 1 m by tools/assets/src/import-model.ts. Nothing was repainted. Swimming is applied in game.

## fish/spanish-mackerel

"CC0 サワラ 🐟 Japanese Spanish Mackerel" by ffish.asia / floraZia.com
https://sketchfab.com/3d-models/cc0-japanese-spanish-mackerel-517178970aec4501a1e5cb7c8d21d14b
Released under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ (attribution not required; listed for provenance).

The Spanish mackerel that streak along the edge of the shelf. A photogrammetry scan of a market fish (1,288,871 triangles). Reduced to about 6,000 triangles with Blender's collapse decimator (tools/rig/decimate.py), its UDIM texture tiles packed into one atlas and the colour-chart card in the scan dropped (tools/assets/src/make-fish.ts), then turned nose to -X and sized to 1 m by tools/assets/src/import-model.ts. Nothing was repainted. Swimming is applied in game.

## fish/amberjack

"CC0 カンパチ 🐟 Greater Amberjack, Seriola dumerili" by ffish.asia / floraZia.com
https://sketchfab.com/3d-models/cc0-greater-amberjack-seriola-dumerili-a8a9844f9d994ada85a89979c9512b77
Released under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ (attribution not required; listed for provenance).

The greater amberjack patrolling the reef edge. A photogrammetry scan of a market fish (1,367,265 triangles). Reduced to about 6,000 triangles with Blender's collapse decimator (tools/rig/decimate.py), its UDIM texture tiles packed into one atlas and the colour-chart card in the scan dropped (tools/assets/src/make-fish.ts), then turned nose to -X and sized to 1 m by tools/assets/src/import-model.ts. Nothing was repainted. Swimming is applied in game.

## fish/giant-trevally

"CC0 ロウニンアジ 🐟 Giant Trevally, Caranx ignobilis" by ffish.asia / floraZia.com
https://sketchfab.com/3d-models/cc0-giant-trevally-caranx-ignobilis-e6446df50ba746ed8ce8a3dd66b3b8e8
Released under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ (attribution not required; listed for provenance).

The giant trevally hunting along the reef edge. A photogrammetry scan of a market fish (483,223 triangles). Reduced to about 6,000 triangles with Blender's collapse decimator (tools/rig/decimate.py), its UDIM texture tiles packed into one atlas and the colour-chart card in the scan dropped (tools/assets/src/make-fish.ts), then turned nose to -X and sized to 1 m by tools/assets/src/import-model.ts. Nothing was repainted. Swimming is applied in game.

## fish/grouper

"CC0 キジハタ 🐟 Hong Kong Grouper, E. akaara" by ffish.asia / floraZia.com
https://sketchfab.com/3d-models/cc0-hong-kong-grouper-e-akaara-4ddbc1a350904a8e9ea2f4985e55edee
Released under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ (attribution not required; listed for provenance).

The grouper over the patch reefs and the wreck. A photogrammetry scan of a market fish (1,533,057 triangles). Reduced to about 6,000 triangles with Blender's collapse decimator (tools/rig/decimate.py), its UDIM texture tiles packed into one atlas and the colour-chart card in the scan dropped (tools/assets/src/make-fish.ts), then turned nose to -X and sized to 1 m by tools/assets/src/import-model.ts. Nothing was repainted. Swimming is applied in game.

## fish/snapper

"CC0 オキフエダイ 🐟 Blacktail Snapper, Lutjanus fulvus" by ffish.asia / floraZia.com
https://sketchfab.com/3d-models/cc0-blacktail-snapper-lutjanus-fulvus-fcd035d681c74e1ea597cefb5caec202
Released under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ (attribution not required; listed for provenance).

The snapper schools of the patch reefs. A photogrammetry scan of a market fish (387,973 triangles). Reduced to about 6,000 triangles with Blender's collapse decimator (tools/rig/decimate.py), its UDIM texture tiles packed into one atlas and the colour-chart card in the scan dropped (tools/assets/src/make-fish.ts), then turned nose to -X and sized to 1 m by tools/assets/src/import-model.ts. Nothing was repainted. Swimming is applied in game.

## fish/marlin

"Striped Marlin" by Rainbow Yoshi Gun
https://sketchfab.com/3d-models/striped-marlin-84fe6874a67e4eb19b40b3570ae55adb
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The marlin of the open sea (3 m body in game, bill included). Reduced from 87,914 to 6,000 triangles with Blender's collapse decimator (tools/rig/decimate.py), repacked by tools/assets/src/make-fish.ts, then turned nose to -X and sized to 1 m by tools/assets/src/import-model.ts. Nothing was repainted. Swimming is applied in game.

## Seabed life (assets/models/seabed)

Built by tools/assets/src/make-seabed-life.ts from sources downloaded through the Sketchfab download API.

### seabed/loggerhead

"Loggerhead Turtle" by Ra_in_coat
https://sketchfab.com/3d-models/loggerhead-turtle-42aaed2a8085424b9aeaa3f3394eeb3a
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

A loggerhead sea turtle, rig and swim animation baked to the rest pose (flippers out) and removed. The game flaps the flippers in the vertex shader. Turned nose to -Z.

### seabed/spiny-lobster

"Panulirus longipes" by The Smithsonian Institution
https://sketchfab.com/3d-models/panulirus-longipes-d7cc2b585ad943ef81274e014e6f745b
Public domain (CC0 1.0)
https://creativecommons.org/publicdomain/zero/1.0/

A spiny lobster (Smithsonian specimen scan). The display board it was scanned on is cut away; reduced from 100k to 3.2k triangles, turned nose to -Z and tinted in game.

### seabed/blue-crab

"Blue crab" by C.J..Goldman
https://sketchfab.com/3d-models/blue-crab-6cf206cdd27c4b42a0fc439ffb2e7505
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

An Atlantic blue crab (photogrammetry scan). Stray scan pieces removed, reduced from 421k to 3.2k triangles, turned to face -Z; coloured in game.

### seabed/hermit-crab

"CC0 ツメナガヨコバサミ Blue-stripped Hermit Crab" by ffish.asia / floraZia.com
https://sketchfab.com/3d-models/cc0-blue-stripped-hermit-crab-5ebe7794183346e998afb97b68021158
Public domain (CC0 1.0)
https://creativecommons.org/publicdomain/zero/1.0/

A hermit crab in its shell (photogrammetry scan). The colour-calibration chart is cut away, the texture baked to vertex colours and the mesh reduced from 495k to 2.2k triangles.

### seabed/cushion-star

"Starfish" by Ian Christopher
https://sketchfab.com/3d-models/starfish-645b4a2217ef452581428e0510d7e607
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

A starfish (sea star), reduced from 204k to 1.2k triangles; coloured and patterned in game.

## weapon-icons (weapon selector)

The weapon and gear icons in the weapon selector (Tab, or the WEAPONS chip on a phone) are from
[game-icons.net](https://game-icons.net), licensed under
[Creative Commons Attribution 3.0 Unported (CC BY 3.0)](https://creativecommons.org/licenses/by/3.0/):

- by [Lorc](https://lorcblog.blogspot.com): fist, rocket, grenade, molotov, time-bomb, land-mine, jetpack, parachute
- by [Delapouite](https://delapouite.com): baseball-bat, katana, uzi, sawed-off-shotgun, missile-launcher, flamethrower, mortar, delivery-drone, falling-bomb, sitting-dog, jet-fighter, hang-glider
- by Skoll: glock, ak47, machine-gun, winchester-rifle

Taken from the @iconify-json/game-icons 1.2.4 package. The long guns and blades are rotated to lie level and the
paths are inlined in packages/client/src/weapon-icons.ts; otherwise unchanged.

## glades/sawgrass

"Grass Medium 02" from Poly Haven
https://polyhaven.com/a/grass_medium_02
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The sawgrass on Sawgrass Island (packages/client/src/glades-flora.ts). The scan's single blades, green and dry sets side by side in one atlas, bent into clumps of blade strips: a full clump for near and a light one for the middle distance (tools/assets/src/make-sawgrass.ts).

## cays/sea-oats

"Grass Medium 02" from Poly Haven
https://polyhaven.com/a/grass_medium_02
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The sea oats on North Point's dunes (packages/client/src/sea-oats.ts). The scan's single blades bent into narrow arching sea oats leaves, with seed stalks and drooping panicles of spikelets cut from its stubby dry blade: a full clump for near and a light one for the middle distance (tools/assets/src/make-sea-oats.ts).

## glades/bald-cypress

"Bald Cypress" by BaptisteBerard
https://sketchfab.com/3d-models/bald-cypress-feb56a05db3546d390d0957e03cf48a3
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The bald cypresses in Sawgrass Island's domes and swamps, Spanish moss and all (packages/client/src/glades-flora.ts). Stood on the ground and scaled to 21 m by tools/assets/src/import-model.ts. Its far cards (glades/bald-cypress-far) are views of it baked into crossed cards by tools/assets/src/make-tree-cards.ts.

## glades/hammock-oak

"Lowpoly Scan Trees Pack 1: Live Oak w/ Graffiti" by sixonetwo (evan4129)
https://sketchfab.com/3d-models/lowpoly-scan-trees-pack-1-live-oak-w-graffiti-19d8e9a7c32f4c3b87ae787884d03e09
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The hardwoods on Sawgrass Island's hammocks (packages/client/src/glades-flora.ts) and Palm Cay's hammock (packages/client/src/cays-flora.ts, placed by shared/src/world/palm-cay-hammock.ts): the pack's second tree only (the clean-barked one, not the graffiti tree), its leaves cut out instead of blended, stood on the ground by tools/assets/src/import-model.ts. Its far cards (glades/hammock-oak-far) are views of it baked into crossed cards by tools/assets/src/make-tree-cards.ts.

## glades/hammock-fern

"Fern 02" from Poly Haven (scanned by Rob Tuytel, modelled by Rico Cilliers)
https://polyhaven.com/a/fern_02
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The ferns on the floor of Sawgrass Island's hammocks (packages/client/src/glades-flora.ts). Two of the scan's four ferns, each stood at the origin, reduced to about 2,400 triangles between them and their textures shrunk to 512 px by tools/assets/src/import-model.ts.

## glades/airboat

"Rascal Mini Airboat" by boatusfoundation
https://sketchfab.com/3d-models/rascal-mini-airboat-9059a19d244a424c8bf60a9314743c8e
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The airboats at Sawgrass Island's ranger station dock (shared/src/boat.ts AIRBOAT). Turned bow to -Z, scaled to 4.4 m, reduced to about 14,000 triangles and its blended materials cut out instead by tools/assets/src/make-airboat.ts.

## glades/alligator

"Mississippi Alligator (Animated, downloadable)" by Andrey (andrey.)
https://sketchfab.com/3d-models/mississippi-alligator-animated-downloadable-f0cc55fd5e4448e6bbd2ee65b2f1ea66
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Sawgrass Island's alligators (server/src/gators.ts). Only the animal is kept from the diorama: posed on its own skeleton with the tail laid straight, turned nose to -Z, scaled to 1 m, reduced to about 22,000 triangles and given a small skeleton of its own (neck, jaw, four tail joints) by tools/assets/src/make-alligator.ts.

## glades/egret

"Great egret" by faerbogdan99
https://sketchfab.com/3d-models/great-egret-90724aa379644f95bc1542b565232fa1
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Sawgrass Island's great egrets (shared/src/birds.ts). Turned bill to -Z, scaled to 0.95 m tall, reduced from 1.2 million to about 2,900 triangles, its colours sampled onto the vertices and its metal taken out by tools/assets/src/make-wading-bird.ts.

## glades/heron

"Great blue heron Чапля північна" by faerbogdan99
https://sketchfab.com/3d-models/great-blue-heron-52cffc22bf2441468739ac3ba6d599aa
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Sawgrass Island's great blue herons (shared/src/birds.ts). Turned bill to -Z, scaled to 1.15 m tall, reduced to 3,000 triangles and its metal taken out by tools/assets/src/make-wading-bird.ts.

## glades/stilt-house

"Rustic Stilt House 3d model free" by iGauravRajput
https://sketchfab.com/3d-models/rustic-stilt-house-3d-model-free-83591383b9fb4286aeb2d288c94df6ad
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The smuggler's camp shack on Sawgrass Island's Gumbo Limbo Hammock (shared/src/world/glades-camp.ts). Its unused UV sets dropped and its metal taken out by tools/assets/src/make-stilt-house.ts; its walls are measured off it for the colliders.

## glades/barrel

"Rusty and Oil Stained Oil Barrel" by sunboxgames
https://sketchfab.com/3d-models/rusty-and-oil-stained-oil-barrel-c879b42696634752892c7f5e747c4ae4
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The fuel drums at the smuggler's camp on Sawgrass Island (client glades-camp-view.ts). Its unused UV sets dropped by tools/assets/src/make-camp-props.ts.

## glades/footlocker

"Old Foot Locker/Trunk" by shadersingh
https://sketchfab.com/3d-models/old-foot-lockertrunk-ddbfa8424d3b439e9eb545dd15b814fa
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The stash at the smuggler's camp (shared glades-camp.ts CAMP_STASH). Its hardware given one plain brass material, joined and reduced to about 3,300 triangles, textures halved, by tools/assets/src/make-camp-props.ts.

## glades/no-trespassing

"No Tresspassing Sign" by PolyDavid
https://sketchfab.com/3d-models/no-tresspassing-sign-51d09abbc7b841c49febbb7262d59eb4
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Nailed to a post at the head of the smuggler's camp's dock (client glades-camp-view.ts).

## glades/pallet

"Wooden Pallet Low-poly" by MaX3Dd
https://sketchfab.com/3d-models/wooden-pallet-low-poly-2f1abd705d4f4118b4c8d0b275441505
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Pallets at the smuggler's camp on Sawgrass Island, under the tarp and the bales (client glades-camp-view.ts). Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/blue-tarp

"Tarpaulin Box Covering" by PolytricityLtd
https://sketchfab.com/3d-models/tarpaulin-box-covering-3d6db5ba7bb54b358e2e13f4ce6334af
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The blue tarp roped over the last load at the smuggler's camp. Its blue faded and greyed, reduced to about 3,000 triangles. Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/generator

"Generator" by victorberdugo1
https://sketchfab.com/3d-models/generator-b0de972e500a48d6a26a7d1ef6f5143f
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The smuggler's camp generator, beside the shack. Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/crab-trap

"Lobster Pot" by orricle
https://sketchfab.com/3d-models/lobster-pot-52d43940c5874950804855ce6889315c
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Crab traps stacked under the smuggler's camp shack and on its jetty. Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/jerrycan

"Jerry Can - Game Ready PBR" by billyjackman3d
https://sketchfab.com/3d-models/jerry-can-game-ready-pbr-612cdbbed93242c0b158c01fe2b5ea34
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Fuel cans at the smuggler's camp. Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/lantern

"Old Lantern" by AnoFail
https://sketchfab.com/3d-models/old-lantern-121927bd15ed4937a731a5f33298583c
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Lanterns at the smuggler's camp (its flame glows; no light is added). Reduced to about 2,400 triangles. Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/cooler

"Dominican Foam Cooler (3D Scan)" by linovalcarcel97
https://sketchfab.com/3d-models/dominican-foam-cooler-3d-scan-77a766a93b7d4a7baaa317770eab1278
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The foam cooler by the smuggler's camp jetty. Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/bale

"Drug Pack" by 3D_Crackhouse
https://sketchfab.com/3d-models/drug-pack-af40636101a3437786e2998f96b716f4
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The bales at the smuggler's camp and round the plane wreck (the taped brick scaled up). Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/propane

"Old Rusty Propane Tank" by Lyndschoko
https://sketchfab.com/3d-models/old-rusty-propane-tank-329cdce4c4b6446dbbf71e94725246e3
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The propane bottle by the smuggler's camp shack. Reduced to about 1,800 triangles. Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/chair

"Aged Plastic Garden Chair" by Nikoleta.Zhecheva
https://sketchfab.com/3d-models/aged-plastic-garden-chair-4a92b3b9964c446cb5ec9eff053d830c
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Plastic chairs at the smuggler's camp. Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/tarp-crates

"Crates And Barrels" by jeandiz
https://sketchfab.com/3d-models/crates-and-barrels-5ae3c72285474862a89d69c2f2ad2246
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Old crates and drums under a tarp at the smuggler's camp. Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## glades/fishing-gear

"Fishing Supplies Set" by FrodoUndead
https://sketchfab.com/3d-models/fishing-supplies-set-8742c7af23584443a42c24e52d25b60c
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Buckets, a rod, a landing net and a tackle box on the smuggler's camp jetty. Taken to metres, its metal and unused UV sets dropped and its textures shrunk by tools/assets/src/make-camp-dressing.ts.

## cays/scrub-cards

"Shrub 02" from Poly Haven
https://polyhaven.com/a/shrub_02
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The tropical keys' shrub thickets (packages/client/src/cays-flora.ts). Dozens of the shrub's leafy stems are stood together into four dome-shaped thickets, drawn in software from the front, the side and above into one atlas, on two upright crossed cards and a flat top card per thicket, about 12 triangles each (tools/assets/src/make-cay-scrub.ts, from the 1k glTF and its alpha map).

## cays/scrub-near

"Shrub 02" from Poly Haven
https://polyhaven.com/a/shrub_02
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The same four thickets as cays/scrub-cards, for close to the camera (packages/client/src/cays-flora.ts): each of a thicket's stems as a pair of crossed cards textured with its own sprig, drawn in software from the front and the side, stood and leaned as when the thicket was baked (tools/assets/src/make-cay-scrub.ts).

## cays/limestone-boulder

"Bored Limestone" by NaRoCreations
https://sketchfab.com/3d-models/bored-limestone-1c814e0c9143450eb3e1ce97053653ba
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

Fallen limestone blocks on the Sunbreak Caves' floor (packages/client/src/sunbreak-props.ts). Decimated to about 2k triangles and stripped to its shape: the cave's own rock material is projected over it.

## cays/calcite-flowstone

"Calcite stalactite" by Museo [UV] Historia Natural (MUVHN)
https://sketchfab.com/3d-models/calcite-stalactite-20c337f0dcbe4fce8fe607308ba09649
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

Flowstone and calcite curtains at the foot of the Sunbreak Caves' walls (packages/client/src/sunbreak-props.ts). Simplified to about 3k triangles and stripped to its shape under the cave's rock material.

## cays/stalactite

"Stalactite with a touch of moss" by MaJarGraphics
https://sketchfab.com/3d-models/stalactite-with-a-touch-of-moss-9fdcc98d94294d1fa91c98b9e44b44dd
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

The stalactites hanging from the Sunbreak Caves' roof (packages/client/src/sunbreak-props.ts). Decimated to 500 triangles and stripped to its shape under the cave's rock material.

## cays/stalagmite

"Stalagmite" by korsakovnikita
https://sketchfab.com/3d-models/stalagmite-d2be479c72384a4fa2abab61bc9a71ce
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

The stalagmites and columns of the Sunbreak Caves, dry and drowned (packages/client/src/sunbreak-props-view.ts). Decimated to 900 triangles and stripped to its shape under the caves' formation material.

## cays/straw

"Stalactite with a touch of moss" by MaJarGraphics
https://sketchfab.com/3d-models/stalactite-with-a-touch-of-moss-9fdcc98d94294d1fa91c98b9e44b44dd
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

The soda straws (thin calcite stalactites) hanging in bunches in the Sunbreak Caves: the stalactite above decimated to 60 triangles.

## cays/rubble

"Bored Limestone" by NaRoCreations
https://sketchfab.com/3d-models/bored-limestone-1c814e0c9143450eb3e1ce97053653ba
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

Rubble and grit on the Sunbreak Caves' floors: the fallen-block scan decimated to 135 triangles.

## cays/stalactite-lite

"Stalactite with a touch of moss" by MaJarGraphics
https://sketchfab.com/3d-models/stalactite-with-a-touch-of-moss-9fdcc98d94294d1fa91c98b9e44b44dd
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

The Sunbreak Caves' stalactites past a few metres: the stalactite decimated to 150 triangles.

## cays/stalagmite-lite

"Stalagmite" by korsakovnikita
https://sketchfab.com/3d-models/stalagmite-d2be479c72384a4fa2abab61bc9a71ce
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

The Sunbreak Caves' stalagmites past a few metres: the stalagmite decimated to 220 triangles.

## cays/calcite-druse-lite

"Calcite (“druse”)" by Virtual Museums of Małopolska
https://sketchfab.com/3d-models/calcite-druse-c8484fd6e4ba483b844e843be31971fd
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The calcite pockets past a few metres: the druse decimated to 450 triangles.

## cays/calcite-druse

"Calcite (“druse”)" by Virtual Museums of Małopolska
https://sketchfab.com/3d-models/calcite-druse-c8484fd6e4ba483b844e843be31971fd
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Calcite crystal pockets in the Sunbreak Caves' dark dead ends and chambers. Decimated to 2,500 triangles and stripped to its shape under a calcite material.

## cays/roots

"Crazy Tree Roots Scan" by sixonetwo
https://sketchfab.com/3d-models/crazy-tree-roots-scan-be10284b4c6e426a914bf10ba6641a08
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

Tree roots hanging through the thin rock round the Sunbreak Caves' skylights and ramps (turned upside down). Decimated to 2,200 triangles and stripped to its shape under a root material.

## cays/driftwood

"Driftwood Scan" by HeartOfLines
https://sketchfab.com/3d-models/driftwood-scan-07422ed79cdd46c88aa5999486403804
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

Driftwood the sea has washed into the Sunbreak Caves' wading galleries. Scaled to 2.2 m and decimated to 1,500 triangles.

## cays/bat

"Bat | Kelelawar" by denys4624
https://sketchfab.com/3d-models/bat-kelelawar-01a0487f34fd4c6598159d2c55259dca
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

The bats flitting under the Sunbreak Caves' skylights and roosting in their chambers. Scaled to a 0.34 m wingspan and decimated to about 1,500 triangles; the wings beat in the vertex shader.

## Palm Cay and Sunbreak Caves materials (Poly Haven, CC0)

Licensed under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ (attribution not required; listed for provenance).

| Material | Poly Haven asset | Source page |
| --- | --- | --- |
| cave-rock (the caves' walls and roof) | rock_face_03 | https://polyhaven.com/a/rock_face_03 |
| coral-grit (the caves' floor) | coral_mud_01 | https://polyhaven.com/a/coral_mud_01 |
| leaf-litter (the ground under Palm Cay's scrub) | dry_decay_leaves | https://polyhaven.com/a/dry_decay_leaves |

## materials/ironshore

"Coral Ground 02" by Rob Tuytel, from Poly Haven
https://polyhaven.com/a/coral_ground_02
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The weathered coral-limestone (ironshore) pavement of the keys (Turtle Rocks' ground, packages/client/src/turtle-ground.ts; Palm Cay's ironshore bench and the Sunbreak Caves' rims, palm-cay-ground.ts and cays-cave.ts). The 2K colour, normal and ARM maps, resized to 1024 px; the ARM map is used as `orm.jpg` unchanged.

## materials/sawgrass-mat

"Riet 01" by Rob Tuytel, from Poly Haven
https://polyhaven.com/a/riet_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The blade tips of Sawgrass Island's prairie seen from above and from afar, on the canopy shell past the drawn grass (packages/client/src/glades-view.ts). The 1K colour map's luminance, high-passed to take out the thatch courses, stored as neutral grey; the 1K OpenGL normal and ARM maps unchanged.

## cays/coastal-battery

"Fort Flagler Battery Downes" by Peter54
https://sketchfab.com/3d-models/cf45e4de4de94c04a291c8668cbe087e
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Turtle Rocks' coastal battery (packages/client/src/cays-battery.ts). Decimated from 499k to 60k triangles with Blender (tools/rig/decimate.py), normals rebuilt and its green earth cover graded to dry scrub in the shader (tools/assets/src/make-coastal-battery.ts); its walkable surfaces and walls are measured off it.

## cays/coastal-gun

"Three Inch Mounting And Gun" by artfletch
https://sketchfab.com/3d-models/bae46d711bf7455089b5f273d1903212
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The battery's two guns. Decimated from 540k to 30k triangles with Blender, scaled to 5.6 m, turned muzzle to -z and its barrel and cradle cut out to elevate on the trunnions (tools/assets/src/make-coastal-battery.ts).

## cays/rock-jagged

"Beach rock" by stuff scanner (boypuff)
https://sketchfab.com/3d-models/c50a85dbe71a43c89313ca92650b2c02
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Turtle Rocks' shore outcrops (packages/client/src/cays-stones.ts). The photoscan's sand disc is cut away, the rest decimated to about 1,200 triangles, welded and given normals by tools/assets/src/import-model.ts; the colour is graded to grey limestone in the shader.

## cays/rock-blocks

"Namaqualand Boulder 02" by Greg Zaal and Rico Cilliers, from Poly Haven
https://polyhaven.com/a/namaqualand_boulder_02
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Blocky shore rocks on Turtle Rocks and the spurs of its snorkel reef (packages/client/src/cays-stones.ts). 1k glTF decimated to about 1,000 triangles by tools/assets/src/import-model.ts.

## cays/rock-boulder

"Namaqualand Boulder 06" by Greg Zaal and Jenelle van Heerden, from Poly Haven
https://polyhaven.com/a/namaqualand_boulder_06
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Loose boulders on Turtle Rocks (packages/client/src/cays-stones.ts). 1k glTF decimated to about 700 triangles by tools/assets/src/import-model.ts.

## cays/rock-pitted

"Stone 01" by Dario Barresi and Rico Cilliers, from Poly Haven
https://polyhaven.com/a/stone_01
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Small pitted stones inland and round the tide pools on Turtle Rocks (packages/client/src/cays-stones.ts). 1k glTF scaled to 1 m and decimated to about 800 triangles by tools/assets/src/import-model.ts.

## birds/gull

"seagull v1" by Julian Johnson-Mortimer (FreddyFoxFreddy)
https://sketchfab.com/3d-models/seagull-v1-f3fa166ff6bd4ffe8133f6f6eed74d64
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The gulls over the bay on Medium and High (packages/client/src/birds-view.ts): the body, head and back simplified to 900 triangles and coloured from the model's textures; the wings and their feather cards drawn from above and below onto a flat card that the game beats about the shoulder (tools/assets/src/make-gull.ts, tools/assets/src/gull-bake.html). The feet are left out.

## cays/red-mangrove

"red-mangrove-tree" by Minambiente_Col
https://sketchfab.com/3d-models/red-mangrove-tree-e806105d83bc440499495e62bb010f7a
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The red mangroves on Mangrove Key and Sawgrass Island (packages/client/src/mangrove-key-view.ts, glades-flora.ts): the tree's trunk and branches above its root skirt, scaled to 7.5 m and simplified to about 3,300 triangles, with its bark texture and normal map cut from the source atlas (tools/assets/src/make-red-mangrove.ts). The scan's own roots are hair-thin, so below the crown the trunk, prop roots and drop roots are built in code (tools/assets/src/mangrove-roots.ts) and wear this bark:

"Sakura Bark" by Charlotte Baglioni, from Poly Haven
https://polyhaven.com/a/sakura_bark
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Its 1k colour and normal maps, at 512 px.

## cays/red-mangrove-crown

"red-mangrove-tree" by Minambiente_Col
https://sketchfab.com/3d-models/red-mangrove-tree-e806105d83bc440499495e62bb010f7a
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

The same tree's leaves and hanging propagules, drawn from outside the crown onto 96 leaf-cluster cards (a billboard cloud, laid twice so the crown is full), and the whole tree with its built roots drawn from three sides and above for distant trees, in one atlas (tools/assets/src/make-red-mangrove.ts, tools/assets/src/red-mangrove-bake.html).

## props/beach/lifeguard-tower

"Lifeguard Tower" by exiS7-Gs
https://sketchfab.com/3d-models/lifeguard-tower-8707a73922004d5f8b67088b91a7a393
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Downloaded through the Sketchfab download API. A weathered timber lifeguard stand (hut on stilts, ramp stair, flag) for the Harbor Key beach: 6.4 m to the flag tip, feet on y = 0, decimated to about 13k triangles with 1024 px textures.
Converted by tools/assets/src/import-model.ts.

## cays/mangrove-oyster

"Bivalves: Crassostrea virginica" by Digital Atlas of Ancient Life
https://sketchfab.com/3d-models/bivalves-crassostrea-virginica-a57715f2c5de4482955298828328964d
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

Clumps of oysters on the red mangroves' prop roots through the tide band on Mangrove Key (packages/client/src/mangrove-creek-life.ts): the scanned clump scaled to 25 cm and decimated to 600 triangles (tools/assets/src/make-creek-life.ts).

## cays/creek-mullet

"CC0 ボラ 🐟 ♂ Flathead Mullet, Mugil cephalus" by ffish.asia / floraZia.com
https://sketchfab.com/3d-models/cc0-flathead-mullet-mugil-cephalus-5d24b4f1b10c432693d7848aa82766cc
Licensed under CC0 1.0 Universal (public domain)
https://creativecommons.org/publicdomain/zero/1.0/

The striped mullet schooling in Mangrove Key's creek and inlet (packages/client/src/mangrove-creek-life.ts): decimated to 2,000 triangles with a 512 px texture (tools/assets/src/make-creek-life.ts).

## cays/fiddler-crab

"Dancing Crab - Uca Mjoebergi" by Bohdan Lvov (ostapblendercg)
https://sketchfab.com/3d-models/dancing-crab-uca-mjoebergi-280863886fee409ab3c8168f07caa89f
Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0)
https://creativecommons.org/licenses/by/4.0/

Fiddler crabs on the mud along Mangrove Key's creeks (packages/client/src/mangrove-creek-life.ts): baked to its rest pose, decimated to 1,400 triangles with 256 px textures, its claw and legs marked in a vertex colour for the game's shader (tools/assets/src/make-creek-life.ts).

## Miami map data (assets/miami)

The real-Miami area (docs/MIAMI-ISLAND.md) is built from open map data, prepared by `tools/miami/`:

- Building footprints, streets, rail, parks and land use: © OpenStreetMap contributors, available under the
  Open Database License (ODbL 1.0), https://www.openstreetmap.org/copyright. Read through Overture Maps
  (release 2026-11-18.0, OpenStreetMap-sourced features only), https://overturemaps.org. The derived files in
  `assets/miami/` (buildings.json, streets.json, rail.json, landuse.json, and the landmark positions and
  footprint links in landmarks.json, the South Beach landmark additions of sb-landmarks.json and their lifeguard-stand
  markers included) are databases under the ODbL.
- Island buildings (`assets/miami/buildings.json` and `assets/miami/buildings-beyond.json`, the latter holding Key
  Biscayne and southern Virginia Key): © OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright.
  Read through Overture Maps (release 2026-11-18.0, OpenStreetMap-sourced features only, ways and multipolygon
  relations) and checked against the native OpenStreetMap extract of 2026-12-10 for Key Biscayne and southern Virginia
  Key (our research packet); both files are databases under the ODbL. Each building's `island` tag is placed by the
  NOAA CUSP island outlines (below); heights come from the 2021 Miami-Dade ITD Lidar (below).
- Bus stops, bus shelters and street lamps (`assets/miami/street-furniture.json`): © OpenStreetMap contributors,
  ODbL 1.0, https://www.openstreetmap.org/copyright, read from native OpenStreetMap nodes (extract checked
  2026-12-10); the file is a database under the ODbL. Its Ocean Drive sidewalk dimensions are cited from City of
  Miami Beach design documents (2021 and 2025); its other streetscape values are our estimates.
- Waterfront edges and structures (`assets/miami/waterfront.json`): a database under the ODbL. Its OSM parts (beaches,
  breakwaters, walls, piers, marinas and land use read through Overture Maps 2026-11-18.0; the baywalk and riverwalk
  paths and the island piers, groynes, breakwaters and marinas read natively from OpenStreetMap by our research
  packet, extract 2026-12-10) are © OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright.
  The edges follow the NOAA CUSP shoreline (below); wall crests come from the 2021 Miami-Dade ITD Lidar and its 2 ft
  bare-earth DEM (NOAA Office for Coastal Management, https://www.fisheries.noaa.gov/inport/item/76028 and
  https://www.fisheries.noaa.gov/inport/item/76039, CC0 1.0); the Brickell Key hard-edge traces and island marina
  traces were read from the NOAA 2023 orthophoto (https://www.fisheries.noaa.gov/inport/item/71599, CC0 1.0). Typed
  seawall reaches and PortMiami berth lines are our research packet's (`assets/miami/water/`).
- Building heights and ground levels: measured from the 2021 Miami-Dade ITD Lidar (NOAA Office for Coastal
  Management, dataset 10338), public domain (CC0 1.0), https://www.fisheries.noaa.gov/inport/item/76028.
- Shoreline: NOAA National Geodetic Survey, Continually Updated Shoreline Product (East Florida, 2026-10-22),
  https://www.fisheries.noaa.gov/inport/item/60812, no access or use constraints.
- Landmark locator only (not shipped as geometry): Overture Maps places, CDLA Permissive 2.0.
- Shops, bars and restaurants (`assets/miami/places.json`): Overture Maps Foundation places, release 2026-11-18.0,
  CDLA Permissive 2.0, https://cdla.dev/permissive-2-0/ (categories and positions only; names generated). Places
  from sources under any other licence are left out.
- Landmark facts (heights, years, styles, status): public sources listed per landmark in `assets/miami/landmarks.json`.
- Nightlife venues (`assets/miami/nightlife.json`): venue names, addresses, 2026 status and levels are facts cited per
  venue from operator and state records (`statusSources`); no image, logo or marketing text is used. Each venue's
  footprint link and position are part of the ODbL database (© OpenStreetMap contributors, via Overture Maps
  2026-11-18.0, https://www.openstreetmap.org/copyright); Overture Maps places (CDLA Permissive 2.0) only located them.
- Island land, streets and public realm (#1336): `assets/miami/islands.json` holds the 17 island outlines of the NOAA
  National Geodetic Survey Continually Updated Shoreline Product (archive 2026-10-22, public domain, credit NOAA
  National Geodetic Survey, https://www.fisheries.noaa.gov/inport/item/60812) with ground summaries from the NOAA 2021
  bare-earth DEM (https://www.fisheries.noaa.gov/inport/item/76039, CC0 1.0). `assets/miami/island-streets.json` and
  `assets/miami/island-features.json` (island streets, their access tags, parks, golf courses, marinas, piers, docks,
  breakwaters, groynes, ferry terminals, beaches) are databases under the ODbL: © OpenStreetMap contributors, ODbL 1.0,
  https://www.openstreetmap.org/copyright, read through Overture Maps (release 2026-11-18.0, OpenStreetMap-sourced
  features only) and the native OpenStreetMap extract of 2026-12-10. `assets/miami/island-landmarks.json` (34
  waterfront and landmark controls) and `assets/miami/vegetation-density.json` (planting density per 64 m cell) are
  read from the NOAA 2023 Miami orthophoto (https://www.fisheries.noaa.gov/inport/item/71599, CC0 1.0), with USDA
  NAIP imagery (public domain, https://www.fsa.usda.gov/programs-and-services/aerial-photography/imagery-programs/naip-imagery/) as the locator on Key Biscayne; the City of
  Miami Beach public tree inventory appears only as a count of trees per cell.

No Miami-Dade County GIS geometry or county-derived values are used in these files.
