import { COASTAL_GUN_ID_BASE, COASTAL_GUN_INTERVAL_TICKS, COASTAL_GUN_TRUNNION, coastalGunFire, coastalGunnerAt, coastalGunMuzzle, coastalGunReady, isCoastalGun, newCoastalGunRack } from '@game/shared';
import { resolvePlace } from '@game/shared';
import { showPlaceList } from './place-list';
import { compilePipelinesInBackground, withSyncPipelines } from './async-pipelines';
import { serializeCompileAsync } from './compile-queue';
import { LoadScreen } from './load-screen';
import * as THREE from 'three/webgpu';
import { setCausticSun } from './reef/water-light';
import { releaseClone } from './release';
import { bleedsOnGround, HIT_REACTION_TIME, pushInCar, seatReaction, type SeatReaction } from './seat-reaction';
import { addPrecisionStatics, parsePrecisionIslands, withPrecisionIslands, withMiamiTestBlock, DISTRICT_REACH, DISTRICT_SLACK, districtDistance, type DestructibleBuilding } from '@game/shared';
import { CAYO_PILAR, CAYO_PILAR_NAME, CAYO_PILAR_ROADS, PILAR_RAMP_ROADS } from '@game/shared';
import { miamiDataMismatch, MIAMI_PREDICT_REACH, MIAMI_RANGE, MIAMI_RANGE_SLACK, MIAMI_TILE_SLACK, MIAMI_ZONE_REACH, miamiCoastReady, miamiDistance, type ZoneCrossings } from '@game/shared';
import type { BlockoutColliders } from '@game/shared/miami-blockout-physics';
import type { PolySource } from '@game/shared/miami-poly';
import type { MiamiBlockoutLoaded, MiamiMaterials, MiamiView } from './miami/miami-view';
import { MiamiHold } from './miami/hold';
import { type Road, lawnRects, lawnEdges, STRIP_LANDS, STRIP_ROADS, STRIP_BEACH, stripDressing, STRIP_X, STRIP_NORTH, STRIP_SOUTH, hasAirport, ISLA_LARGA, shopClerks, CAY_LANDINGS, CAYS, cayOf, NATURAL_ISLES, NORTH_POINT_ISLE, NORTH_POINT_LANDING, mangroveStands, DOCK_LANDS, GLADE_DOCK, GLADE_MOUND_LAND, gladeZoneAt, GladeZone, isAirboat, GLADES_LANDS, SCUBA_TANK, tankOf, AIM_HEIGHT, BASE_SPAWN, doorGun, doorGunAim, doorGunRay, doorGuns, MINIGUN, seatKeys, LeafPhase, aimHeight, flareSalvo, aimRay, airborne, aircraftGun, aircraftGunRay, aircraftLauncher, aircraftSpec, airVelocity, bailVelocity, BANK_DESK, BANK_MANAGER_INDEX, BANK_PEOPLE, bankRoomAt, type BankStateMessage, BLACKJACK_STOOLS, BREATH, bridgesOf, bridgeSurface, buildingsByCell, Buttons, cabinHead, carCabin, DRIVE_BY_ROOF_CLEAR, carTilt, CASINO_ARRIVE, CASINO_BOUNDS, CASINO_DOOR_EXIT, CASINO_ROOM, type CasinoStateMessage, cellKey, CHEETAH, CITY_WITH_BASE, DIVE_TOWER, DRIVE_BY_WEAPON, DRIVE_BY_WEAPONS, driveByEye, driveByExit, driveByRay, driveByThrowFrom, driveByWeapon, flameOrigin, fromCarFrame, fuelOf, fuelSiteAt, gearUp, GlassMap, glassEntry, hasBase, type HeliSnapshot, hoverSet, inBankRoom, inCasinoRoom, initPhysics, inWater, isAircraft, isBoat, isFalling, isWing, isChute, sinkSpeed, isHelicopter, isJet, isJumping, ledgeTicks, lockTargets, MarinePhase, type MarineSnapshot, MoveMode, nozzle, onLandOrWall, onLedge, type PedSnapshot, pelletRays, type PlayerSnapshot, power, PANE_GONE, Predictor, quantizeInput, roadTilt, viaductTilt, seabedY, seabedOutcrops, swimFloor, inCave, inSunbreakFlood, seekerFrame, SHOULDER_OFFSET, SIGHT_EYE_FORWARD, SIGHT_EYE_LIFT, SIGHT_EYE_RIGHT, sightsAtEye, Simulation, Species, STALL_SPEED, stanceBusy, stanceOf, SWIM_DRAFT, SWIM_REST_Y, TICK_DT, VAULT_DOOR, VEHICLE_HEALTH, vehicleEye, VehicleModel, type VehicleSnapshot, type VehicleState, weaponBit, WEAPONS, wheelAngle, type HouseDoor, isJetting, atJetPump, jetFuelOf, isJetWing, pathAngle, throttleShare, CRUISE_THROTTLE, wantsJetWing, flyerTargets, batteryShare, type TruckStateMessage, TruckPhase, TruckActionCode, isSub, isDestroyer, telegraphNotch, destroyerFloor, DESTROYER_KEEL, DESTROYER_BEAM, DESTROYER_LENGTH, subSubmerged, subDepth, ViaductIndex, isDestroyerGunner, DESTROYER_GUN_SEAT, MK45_MOUNT, isNavalShell, mk45Fall, mk45Fire, mk45Muzzle, mk45Ready, MK45_INTERVAL_TICKS, newMk45Loader, shipMount, mountRay, mountPose, PHALANX, newPhalanxHeat, phalanxTick, isMissileStation, shipPoint, STATION_EYE, MISSILE_MODES, MissileMode, AIR_MISSILE_LOCK_RANGE, LAND_MISSILE_RANGE, aimPoint, isLandMissile, isAirMissile, isTorpedo, onDeck } from '@game/shared';
import { GLADE_BOX } from '@game/shared';
import { BANK_SITES, bankPersonOf, bankSitesIn, nearestBankSite, protesterOf, type BankSite } from '@game/shared';
import { type MannedGun } from '@game/shared';
import { isSwimming, swimDepth, UNDERWATER, type CritterKind, type JellyKind, type RayKind, cellOf, toppleBlockOf, toppleLandTicks, toppleObstacles, toppleStop, TOPPLE_SOFT, POLY_INDEX, towerWalkIn, climbingLadder, climbProgress, DivePhase, dockLadders, type DockLadder, LADDER_STEP_IN } from '@game/shared';
import { gladeInland } from '@game/shared';
import { PoiKind, DEFAULT_LOOK, lookToHex, normalizeLook, type Look, atBeachClub, beachGround } from '@game/shared';
import { hasTunnel, TUNNEL_CUTS, TUNNEL_HEADROOM, tunnelCutAt, tunnelRoadAt } from '@game/shared';
import { BUYER_LEVEL, BUYER_PED_ID, BUYER_REACH, SmugglePhase, ZONE_RADIUS, type SmuggleStateMessage } from '@game/shared';
import { MARE_MAIN, MARE_WING, FireCells } from '@game/shared';
import { disposeDyes, dyeBody } from './outfit-dye';
import { CASINO_CAST } from './casino-cast';
import { accessoryGeometries, disposeAccessories, dressBody } from './accessories';
import { bodyOf, clipsOf, loadLook, loadOwnerCode, stripOwnerCodeFlag } from './player-look';
import { RemoteLooks } from './remote-looks';
import { BARS, CAFE, inLucero, ownDrawn, LUCERO, LUCERO_PARTITION, luceroPlan, luceroRoomAt } from '@game/shared';
import { ACCESS_CODE_CLOSE, ZOMBIE_ARMOR_MAX, gunStoreCounter, GUN_STORE } from '@game/shared';
import { GunStoreUi, spareOf } from './gun-store-ui';
import { FORT_MOAT, tyreSurface, poolFloorAt, poolSurfaceAt, COURT, DOOR_SWING, JACK_EJECT, jackEject, jackPull, JACK_TICKS, PUNCH_WINDUP, towerRoomAt, VOLLEY_COURT, Weapon, ESTATES, houseAt, housesIn, roomCeiling, SPEAR_HEIGHT, spearRay, SPEAR_RANGE, SPEAR_RELOAD_TICKS, canSpearfish, RIDE_SPECS, RideKind, type PlayerState, isThrown, ejectsOccupants, BELT_STILL_SPEED, BELT_TICKS, RESORT_TOWER, LANTERN_POINT, walkInRoomAt, SAFE_SITES, WRECK_STRONGBOX } from '@game/shared';
import { frameToWorld, MessageType, TICK_HZ, type ToppleMessage, type WallStateMessage } from '@game/shared';
import { CAST_CHARGE_SECONDS, fishable, FishingPhase, groundAt, lureWater } from '@game/shared';
import { GRENADE_FUSE_TICKS, ThrownKind, throwOrigin, throwVelocity, type FirePool, type Thrown } from '@game/shared';
import { fishOfKind, nearestFish, ReefFish } from './reef-fish';
import { SpearUi } from './spear-ui';
import { poseLedgeHands, unposeLedgeHands } from './ledge-pose';
import { poseDockLadder, poseLadder, poseWallLadder, unposeLadder } from './ladder-pose';
import { BuildingLaddersView } from './building-ladders-view';
import { buildingLadders, LedgeKind, type BuildingLadder } from '@game/shared';
import { WadersView } from './waders-view';
import { BirdsView } from './birds-view';
import { DogsView } from './dogs-view';
import { DogVoices } from './audio/dog-voices';
import { DogAct, HitZone, isDogId, meleeTarget, STOMP_DOG_DISTANCE, type DogSnapshot } from '@game/shared';
import { ROBOT_CAM_BACK, ROBOT_CAM_UP, ROBOT_LOOK_MAX, ROBOT_LOOK_MIN, robotLook, DRONE_REMOTES, DRONE_SPECS, DroneKind, DroneState, ROBOT_GUN, ROBOT_PITCH_MAX, ROBOT_PITCH_MIN, droneBattery, droneSignal, type Drone } from '@game/shared';
import { dogPrompt, stompable } from './dog-prompt';
import { fortGunPrompt } from './fort-gun-prompt';
import { StompDirector, stompShot } from './stomp-view';
import { dropStompPose, poseStomp, unposeStomp } from './stomp-pose';
import { holdsSpeargun, Spears, SPEAR_SPEED } from './speargun';
import { FISH, fishOf, fishPose, SCHOOLS, SpearHit, TICK_HZ as SPEAR_TICK_HZ, WATER_LEVEL as SPEAR_WATER_LEVEL, type FishPose } from '@game/shared';
import { GearUi } from './gear-ui';
import { FishingUi } from './fishing-ui';
import { FishingView } from './fishing-view';
import { WeaponSelectUi, type SelectFrame } from './weapon-select-ui';
import { cycleIn, type CardAmmo } from './weapon-select';
import { DrunkUi } from './drunk-ui';
import { DrinkView } from './drink-view';
import { PilarMarchView } from './pilar-march-view';
import { FishMarketUi, haulInput } from './fish-market-ui';
import { FishProps, FishStallView, HaulView } from './fish-stall-view';
import { bodySway, cameraWobble, DrunkInput, easeStrength } from './drunk-fx';
import { personal } from './party-pose';
import { ScubaView } from './scuba-view';
import { SCOOTER_MODEL, SCOOTER_RANGE, ScooterView } from './scooter-view';
import { JetpackView } from './jetpack-view';
import { JetPose } from './jet-pose';
import { JetpackHud, jetGauge } from './jetpack-hud';
import { ChuteView } from './chute-view';
import type { WindSound } from './audio/wind-rush';
import { WingsuitView } from './wingsuit-view';
import { JetWingView } from './jet-wing-view';
import { chutePrompt, underCanopy, flared } from './chute-prompt';
import { buildDocks } from './dock-view';
import { HighwayView, NEAR_RANGE } from './highway-view';
import { CaysView } from './cays-view';
import { GladesView } from './glades-view';
import { GladesFlora, shellReach } from './glades-flora';
import { MarshPress } from './marsh-press';
import { GladesCampView } from './glades-camp-view';
import { GladePads } from './glades-pads';
import { SeaOats } from './sea-oats';
import { NorthPointWorksView } from './north-point-works-view';
import { StripPoolsView } from './strip-pools-view';
import { StripWorksView } from './strip-works-view';
import { GladesWorksView } from './glades-works-view';
import { HouseRoofs } from './house-roofs';
import { WaterSight } from './water/water-sight';
import { buildBlockGreybox, buildStreets, SEAWALL_FOOT, SEAWALL_THICKNESS, WATER_LEVEL } from './block-view';
import { BayWater } from './water/water';
import { MarineGrowth } from './water/marine-growth';
import { PILE_FOOT } from './dock-plan';
import { bayLands } from './water/lands';
import { bridgeOn as bridgeSpec, Causeway, causewayFootprints } from './water/causeway';
import { heightAt } from './water/waves';
import { VenueProps } from './venue-props';
import { buildCity, ChunkSkin, INTERIOR_RANGE, Kit } from './kit/kit-view';
import { FarCity } from './kit/far-city';
import { SkinStore } from './kit/skin-store';
import { BASE_MODEL_RANGE, BaseView, nearBase } from './base-view';
import { AirportView } from './airport-view';
import { GlassView, paneWallChunks } from './glass-view';
import { CarGlassView } from './car-glass-view';
import { SmallFeatureCull } from './small-cull';
import { StreetProps } from './props';
import { Skyline } from './skyline';
import { FarLayers } from './far-layers';
import { WarshipProxy } from './warship-proxy';
import { Signs, signPoses } from './signs';
import { ResortLights } from './resort-lights';
import { ResortTower } from './resort-tower';
import { CellStreamer } from './streaming';
import { trackTextures } from './texture-ledger';
import { deferShaderBuilds } from './deferred-builds';
import { PointLightPool } from './light-pool';
import { FuelView } from './fuel-view';
import { RentalShackView } from './rental-shack-view';
import { PilarCampView } from './pilar-camp-view';
import { FortView } from './fort-view';
import { TunnelView } from './tunnel-view';
import { pedFloor } from './ped-height';
import { DiveView, divePose, divePrompt } from './dive-view';
import { PromptLine } from './prompt-line';
import { TreasureView } from './treasure-view';
import { beamReach, DiveLights, diveLightOn, type Diver } from './reef/caves-view';
import { cayNaturalHeight, inSunbreak, nearSunbreak, PALM_CAY, sunbreakColumn, sunbreakDark, sunbreakLayout } from '@game/shared';

/** Palm Cay's ground over the Sunbreak Caves (their roof's top), for the caves' camera, darkness and head torches. */
const palmGround = (x: number, z: number): number => cayNaturalHeight(PALM_CAY, x, z);
import { SmuggleView } from './smuggle-view';
import { alertVisible } from './alerts';
import { POLICE_HELD_NOTE, REFUSED_NOTE, smuggleNotes, sold, soldNote, stashPrompt } from './smuggle-hud';
import { DockUi, rentalBerths } from './dock-ui';
import { CHUTE_LOOK } from './chute-prompt';
import { jumpInPrompt } from './jump-prompt';
import { ABOARD_HINT_SECONDS, aboardPrompt, boardPrompt } from './vehicle-prompt';
import { CasinoForecourtView } from './casino-forecourt';
import { ClubLuceroView } from './club-lucero';
import { LanternCafeView } from './lantern-cafe';
import { ClubInteriorView } from './club-interior';
import { CasinoGardenView } from './casino-garden';
import { CasinoTerraceView } from './casino-terrace';
import { EstateGroundsView } from './estate-grounds';
import { LanternParkView } from './lantern-park';
import { Hud, slotKey, type FlightView, type HelmView, type MissileView } from './hud';
import { crewOf, gunnerViewYaw, SeatHud, seatFree, seatRows, type SeatRow } from './seat-hud';
import { CasinoUi } from './casino-ui';
import { ROULETTE_FELT_Y, rouletteCamera, spotAt, spotPoint } from './casino-roulette';
import { CASINO_ROOM_FILL, CasinoRoom, stoolEye, TABLE_SEAT } from './casino-room';
import { captureTowerViews, TowerRoomView, towerDoors, viewKey, type ViewFace } from './tower-room';
import { HotelLobbyView } from './hotel-lobby';
import { HotelFloorView } from './hotel-floors';
import { EstateHousesView } from './estate-houses';
import { distanceToBounds } from './casa-luma-view';
import { PalazzoMareView } from './palazzo-mare-view';
import { EstateUi } from './estate-ui';
import { SkydiveUi } from './skydive-ui';
import { SkydiveView } from './skydive-view';
import { StuntRampsView } from './stunt-ramps-view';
import type { StuntEventMessage } from '@game/shared';
import { StuntUi } from './stunt-ui';
import { StuntCam, StuntFlight, STUNT_FOV, STUNT_PULL } from './stunt-cam';
import { ZombieUi } from './zombie-ui';
import { RaceUi } from './race-ui';
import { RacesView } from './races-view';
import { ZombieShopView } from './zombie-shop-view';
import { BankUi } from './bank-ui';
import { TruckUi } from './truck-ui';
import { ArmoredTruckView } from './armored-truck-view';
import { BankBuildingView } from './bank-building';
import { MarketUi } from './market-ui';
import { MarketView } from './market-view';
import { CourtView } from './court-view';
import { handBallOf, Hoops, liftFor, type HandBall, type Pose } from './hoops';
import { Volley, VOLLEY_WATCH_RADIUS } from './volley';
import { VolleyView } from './volley-view';
import { BeachClubView, CLUB_LAMPS } from './beach-club-view';
import { BeachView } from './beach-view';
import { IslaDressingView } from './isla-dressing-view';
import { PropsView } from './props-view';
import { placeRig } from './props-mesh';
import { rideAttitude, RidesView, SkateParkView, type RidePose } from './ride-view';
import { poseRider, riderPlacement, type RiderFrame } from './ride-pose';
import { SkateUi } from './skate';
import { HeistBags } from './heist-bags';
import { Tracers } from './tracers';
import { GunRounds } from './gun-rounds';
import { CashBags } from './cash-bags';
import { PickupsView } from './pickups-view';
import { Effects } from './fx';
import { Burns, CORPSE_FLAME, type BurnBody } from './burn-view';
import type { Screamer } from './audio/screams';
import { Gore, goreProfile, loadGoreSetting } from './gore';
import { blastParts, Dismember, DISMEMBER, zonePart } from './dismember';
import { crushGore, splatGore } from './crush-gore';
import { MESS_PELLETS, MESS_RANGE, Wounds, WOUNDS } from './wounds';
import { BAY_CURRENT, WaterBlood } from './water-blood';
import { propMass, surfaceCrossing } from './water-impact';
import { Gibs, KillDirector } from './shark-kill';
import { MaulDirector } from './dog-maul';
import { drawBurst, drawTear, SeaGore, type SeaGoreLevel, type SeaGoreSinks } from './sea-life/sea-gore';
import { CAR_CULL_RADIUS, CarFleet, nearestCars, type CarPose } from './car-fleet';
import { castCharacterShadows, ViewShadowTest } from './shadow-casters';
import { DESTROYER_SUPERSTRUCTURE, enterBoxFraction, insideBoxFraction, MIN_DISTANCE, NAVAL_EYE, orbitPosition, SHIP_ORBIT_LIFT } from './orbit-camera';
import { CameraCollision, HIDE_BODY_WITHIN, seabedClearance, withCaveStone, type SphereCast } from './camera-collision';
import { CameraZoom, ZOOM_RANGES, type ZoomMode } from './camera-zoom';
import { cabinFor, driverFit, policeFleetIndex, styleFor, stylesFor, styleIndexFor } from './car-styles';
import { carToWorld, doorReach, EntryBlend, JackClock, JackThrows, pullDoorShut, thiefPose } from './carjack-view';
import { GUARD_CAST, POLICE_CAST, PedestrianView, tierCast, type PedAct } from './pedestrians-view';
import { boatCrew, boatCrewSeat, DriversView } from './drivers-view';
import { HeliView } from './heli-view';
import { AircraftPanel, type AircraftKind } from './aircraft-controls';
import { AircraftView, type AircraftBlast, type AircraftPose, type WreckPiece } from './aircraft-view';
import type { DoorGunAim } from './door-gun-view';
import type { BoatWreckPiece, DeckFire, Slick } from './marine';
import { BountyView } from './bounty-view';
import { LockHud, type HudSeeker, type WarnLevel } from './lock-hud';
import { ArmorView, type ArmorPose } from './armor-view';
import { BaggageDropsView } from './baggage-drops-view';
import { TankRide } from './tank-ride';
import { CrushView } from './crush-view';
import { PoliceLights } from './police-lights';
import { CarLights } from './car-lights';
import { BREATH_HOLD, Scope } from './scope';
import { ADS_TIME, CARBINE_MODEL, CARBINE_SIGHT_MODEL, FLAMETHROWER_MODEL, LAUNCHER_MODEL, SHOTGUN_MODEL, SNIPER_MODEL, SMG_MODEL, LMG_MODEL, STINGER_MODEL, Weapons } from './weapons';
import { RocketsView } from './rockets-view';
import { ThrowablesView } from './throwables-view';
import { MortarView, type MortarAimView } from './mortar-view';
import { MortarAimer, MORTAR_PACK_TIME, MORTAR_REFUSED_FLASH, MORTAR_SET_TIME, spotterCamera, type MortarEdge } from './mortar-aim';
import { FlaresView } from './flares-view';
import { SmokeView } from './smoke-view';
import { ChargesView, type DrawnPerson } from './charges-view';
import { DronesView } from './drones-view';
import { RobotsView } from './robots-view';
import { DroneHud } from './drone-hud';
import { shoulderFrame, shoulderTargets, SHOULDER_LOCK_RANGE, SHOULDER_LOCK_TICKS, smokeBlocks, ThreatLevel, type LockTarget, type SmokeSalvo, type Threat } from '@game/shared';
import type { BodyPose } from '@game/shared';
import { SwimPitch } from './swim-pitch';
import { BodyTurn } from './body-turn';
import { AssetLibrary, disposeObject } from './assets';
import { ScreenFade } from './screen-fade';
import { InteriorLight } from './interior-light';
import { Connection, serverUrl, type ConnectionEvents } from './connection';
import { rocketDirection, isMortar, mortarAim, mortarAimAt, mortarClear, mortarImpact, mortarFallTime, mortarSpeed, MORTAR_WHISTLE_LEAD, MORTAR_WHISTLE_RANGE, Stance, isLandModel, isTank, RocketKind, CANNON_RELOAD_TICKS, COAX_INTERVAL, coaxMuzzle, tankMuzzle, CloseCode, PropKind, isClubKind, isSeatKind, STREET_MODEL, streetLamps, isGameMode, modeOfRoomId, type GameMode, hourAt, FROZEN_DAY_HOUR, type DayClock, isHimars, podUp, isHimarsRocket, himarsSpot, salvoRocket, salvoClear, podLaid, himarsElevation, HIMARS_RELOAD_TICKS, SALVO_ROCKETS, SALVO_RIPPLE_TICKS, rocketSpeed, boatSpec, carSpec, TANK_AHEAD } from '@game/shared';
import { StreetFurnitureView } from './street-furniture';
import { SeatsView } from './seats-view';
import { showHome } from './home';
import { clearAccessCode } from './access';
import { isPreviewPath } from './preview';
import { joinTicket, prefetchTicket } from './account';
import type { HomeNotice } from './lobby';
import { RoomBadge } from './room-badge';
import { SettingsMenu } from './settings-menu';
import { ControlsScreen, requestControls } from './controls-screen';
import { loadControlsHintSeen, saveControlsHintSeen, loadSpeedUnit, saveSpeedUnit } from './settings';
import { showControlsHint } from './controls-hint';
import { PhotoMode } from './photo-mode';
import { grabFrame } from './photo-capture';
import { photoShouldEnd } from './photo-camera';
import { KillCam, killCamShot } from './kill-cam';
import { KillCamUi } from './kill-cam-ui';
import { InGameFriends } from './friends-ingame';
import { showCredits } from './credits';
import { loadPolicePreference, policeSyncPress, savePolicePreference, loadKillCamPreference, saveKillCamPreference, killCamAllowed } from './settings';
import { clearRejoin, rejoinFor, saveRejoin, takeRejoin } from './rejoin';
import { FrameGuard, type FrameError } from './frame-guard';
import { SCREEN_ONLY_LAYER } from './screen-only';
import { InputSampler } from './input';
import { detectTouch } from './touch-controls';
import { mountTouchControls } from './touch-ui';
import { MapUi, type LiveMarker } from './map-ui';
import { GAITS, JUMP_TAKEOFF, Locomotion, type VolleyPose } from './locomotion';
import { AirTilt } from './air-tilt';
import { AIRCRAFT_ROOF, aircraftSeatShown, armorSeat, BLACK_HAWK_CABIN_ROOF, boatRoof, boatSeat, cabinSeat, carSeat, gunnerSeat, pilotSeat, seatAvatar, SeatKind, unseatAvatar, type Seat } from './vehicle-seat';
import { SnapshotBuffer } from './interpolation';
import { ChaseYaw, JetCamera } from './chase-camera';
import { loadQualitySetting, loadResolutionSetting, renderScale, resolveQuality, type DeviceHints, type ResolutionSetting } from './quality';
import { World } from './world';
import { createFrame } from './post';
import { CollapseView } from './collapse-view';
import { BuildingFireView, FIRE_BUDGET } from './building-fire-view';
import { SootView } from './soot-view';
import { polyScarChunk, SCAR_BUDGET, WallScars } from './wall-scars';
import { DestructionView } from './destruction-view';
import { PolySession } from './poly-session';
import { StreetLights } from './street-lights';
import { FrameStats, mountStatsOverlay } from './frame-stats';
import { GameAudio } from './audio/game-audio';
import type { AircraftGunner } from './audio/aircraft-guns';
import type { RocketSound } from './audio/rockets';
import { rotorLoad } from './audio/rotors';
import { Marine } from './marine';
import { Underwater, underwaterQuality } from './underwater';
import { ReefView, reefQuality } from './reef/reef-view';
import { grassQuality, Seagrass } from './reef/seagrass';
import { growthQuality, SeabedGrowth } from './reef/seabed-growth';
import { GardensView, gardensQuality } from './reef/gardens-view';
import { AmbientFish } from './reef/ambient-fish';
import { critterQuality, SeabedLife } from './reef/seabed-life';
import { MorayView, morayQuality } from './reef/morays';
import { octoQuality, OctopusView } from './reef/octopus';
import { GoliathView, goliathQuality } from './reef/goliath';
import { rayQuality, SeaRays } from './sea-life/rays';
import { jellyQuality, SeaJellies } from './sea-life/jellyfish';
import { WhaleSharkView, whaleSharkRange } from './sea-life/whale-shark';
import { WhalesView, whaleQuality } from './sea-life/whales';
import { FIGHT_FOR, fightSite, HUMPBACK_COUNT, nextFight } from '@game/shared';
import { ShipwreckView, wreckQuality, wreckSchools } from './reef/shipwreck-view';
import { wallGrowth } from './reef/reef-wall';
import { archGrowth } from './reef/arches-view';
import { debrisGrowth } from './reef/debris-view';
import { Wetness } from './wetness';
import { SeaLife } from './sea-life/sea-life';
import { Ragdolls, type Launch, type Mode } from './ragdoll/ragdolls';
import { BreakableWallsView, type WallLook } from './breakable-walls-view';
import { downloadWorld, setupOfflineCache } from './offline/register';

/** How far over the sea (m) a car's floor is watched for a splash: a fast fall covers this in a few frames. */
const CAR_SPLASH_WATCH = 6;
/** A topple that started longer ago than this (ticks, a second) is old news: a joiner catching up hears no groan. */
const TOPPLE_CREAK_LATE = 30;
/** How near (m from an isle's box) the camera or the predicted player brings the isle's ground into the prediction world. */
const ISLE_REACH = 800;
/** The Strip's own ground and street lamps are drawn within this of its box (m). */
const STRIP_SHOW = 1500;
/**
 * Cayo Pilar's kerbs, road paint, signals and street lamps are drawn within this of its box (m): from the spawn (300 m
 * off) they were ~125k triangles a few pixels across, in the city's instanced and merged meshes.
 */
const PILAR_SHOW = 250;
/** Far places whose street furniture is drawn only near (region-slots.ts): their region numbers. */
const FAR_STRIP = 1;
const FAR_PILAR = 2;
/** How far (m, in the plane) a point lies outside a box; 0 inside. */
const boxGap = (x: number, z: number, b: { west: number; east: number; north: number; south: number }) => Math.hypot(Math.max(0, b.west - x, x - b.east), Math.max(0, b.north - z, z - b.south));

/**
 * Detail ranges on Low, m (small-cull.ts addRange; the tier's `detailScale` multiplies them): past them a few pixels each,
 * though from the water or the air every bed and cleat in the bay is in view.
 */
const DETAIL = { plants: 40, foliage: 150, fittings: 40, baseModels: 150, interiors: 24, interiorsOutside: 10, glassInteriors: 40, terraceFurniture: 150, fountains: 300, bridgeLeaves: 1200 } as const;
/** Planting under a view's group: instanced plant models, foliage beds and hedges (not the architecture beside them). */
const PLANTING = /^instances:|-foliage$|:hedges$|^lantern-cafe:/;
const isPlanting = (mesh: THREE.Object3D): boolean => {
  for (let o = mesh.parent; o; o = o.parent) if (PLANTING.test(o.name)) return true;
  return false;
};
/**
 * A mansion's interior (its furniture, chandeliers, kitchen and safe), built within 45 m of the house: from the street
 * it is behind walls and glass, and was over half a million triangles at Lantern Point (the chandeliers alone 358k).
 */
const INTERIOR = /:interior$|^estate-interior:/;
/**
 * The interior's range by where the camera is: inside the house's footprint the whole of it (rooms beyond the walls are
 * hidden anyway), outside only what is close enough to see through a window. Walking past Palazzo Mare on its avenue
 * drew every room (~250k triangles on Low).
 */
const interiorRange = (houses: readonly { west: number; east: number; north: number; south: number }[], x: number, z: number): number =>
  houses.some((b) => distanceToBounds(b, x, z) === 0) ? DETAIL.interiors : DETAIL.interiorsOutside;
/** Palazzo Mare's roofed blocks: its lot (`house.bounds`) takes in the lawns and the street side too. */
const PALAZZO_ROOMS = [MARE_MAIN, MARE_WING] as const;
const isInterior = (mesh: THREE.Object3D): boolean => {
  for (let o = mesh.parent; o; o = o.parent) if (INTERIOR.test(o.name)) return true;
  return false;
};
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Ragdoll parts that are the trunk: a round through a corpse there bleeds, but takes nothing off. */
const TORSO_PARTS = new Set(['pelvis', 'abdomen', 'chest']);

/** A fall shows the jump clips from here on: past the take-off, into the air loop. */
const FALL_AIR = 2 * JUMP_TAKEOFF;

/** Remote players are drawn this many ticks behind the newest snapshot (100 ms). */
const INTERP_DELAY_TICKS = 3;
/** A HIMARS's landing ring against a mortar's: the six rockets' pattern and their bigger blasts (shared himars.ts). */
const HIMARS_RING_SCALE = 3.2;
/** How close the camera comes in over the shoulder aiming a gun with nothing to look through (a flamethrower), from 5 m. */
const SHOULDER_ADS_DISTANCE = 2.2;
/** Offsets pedestrian ids from player ids in the audio's footstep tracking. */
const PED_AUDIO_ID = 1_000_000;
const PLAYER_MODEL = 'characters/civilian-1';
/** Clips for the player model's skeleton: every female Rocketbox avatar shares rocketbox/female, every male rocketbox/male. */
const PLAYER_CLIPS = 'rocketbox/female';
/** The high-dive's climb and jump, for the same skeleton: a small set of its own, fetched only once someone is near the tower or on it. */
const DIVE_CLIPS = 'rocketbox/female-dive';
/** Within this of the tower, the dive clips are fetched (well before anyone could reach the ladder). */
const DIVE_CLIPS_RANGE = 160;
/** The jump's take-off, air and landing, for the same skeleton. Fetched on the first jump seen, or this long into play: after the first download, which they'd push over budget. */
const JUMP_CLIPS = 'rocketbox/female-jump';
/** Strafing and backpedalling clips for players aiming on the move, fetched alongside the jump clips. */
const STRAFE_CLIPS = 'rocketbox/female-strafe';
/** The crouch walks and the crawl (Quaternius, retargeted), fetched with the jump clips or the first time anyone crouches or goes prone. */
const STANCE_CLIPS = 'rocketbox/female-stance';
/** Grabbing a ledge and pulling up over it (ledge.ts): fetched with the jump clips, or the first time anyone climbs. */
const LEDGE_CLIPS = 'rocketbox/female-ledge';
const JUMP_CLIPS_AFTER = 8;
/** Dribbling and the jump shot for the same skeleton (CMU mocap), fetched the first time anyone plays basketball. */
const HOOPS_CLIPS = 'rocketbox/female-hoops';
/** Beach volleyball's block, dive, spike and serve (CMU mocap), fetched the first time anyone near the court plays. */
const VOLLEY_CLIPS_SET = 'rocketbox/female-volley';
/** The party set (dances, a drink, talking): the drink clip is the player's sip at the bar. */
const PARTY_CLIPS_SET = 'rocketbox/female-party';
/** Sitting at the controls of a vehicle (Quaternius's seated drive, retargeted), fetched with the jump clips or on the first drive seen. */
const SEAT_CLIPS = 'rocketbox/female-seat';
/** The kick (a CMU soccer kick): a bare-handed swing at a dog. Fetched the first time a dog is drawn. */
const KICK_CLIPS = 'rocketbox/female-kick';
/** How long (s) the arms take to push a thrown dog out and come back. */
const DOG_THROW_PUSH = 0.4;
const castMember = (id: number) => (id < 0 ? CASINO_CAST.find((c) => c.id === id) : undefined);
/** Seated at the blackjack table, how far the view turns either way from facing the dealer, rad. */
const SEATED_LOOK = 1.75;
/** Shows or shrinks away an avatar's head (from inside it, the camera would see the inside of the face). */
function setHeadShown(avatar: THREE.Object3D, shown: boolean): void {
  const head = avatar.getObjectByName('Bip01_Head');
  if (head) head.scale.setScalar(shown ? 1 : 0.001);
}

/** People on foot, who open the estates' doors as they come to them: the local player and everyone else in view. */
const estatePeople = (self: { x: number; y?: number; z: number; vehicle: number } | null | undefined, remotes: readonly { x: number; y?: number; z: number; vehicle: number }[]): { x: number; y?: number; z: number }[] => {
  const out = remotes.filter((p) => p.vehicle === 0);
  if (self && self.vehicle === 0) out.push(self);
  return out;
};
/** Which side of the pocket-room walls a point is: '' outdoors (the walk-in bank too), 'casino', or a tower room's key. */
const spaceOf = (x: number, z: number): string => (inCasinoRoom(x, z) ? 'casino' : towerRoomAt(x, z)?.key ?? '');

/** Seconds after the keycard changes hands that the manager is held to the hand-over, which then plays once. */
const HAND_OVER_HOLD = 2.5;

/**
 * Who does what while a hold-up's hostages are down. The bank's people are server pedestrians (ids from BANK_PED_ID_BASE,
 * see shared/bank/geometry.ts), so they can be shot like anyone; the staff stand with their hands up (the tellers behind
 * the counter and the manager, who hands the keycard over when it is taken), the guard kneels with their hands up, and the
 * customers kneel or cower with their hands over their heads. Everyone else stands normally.
 */
function bankAct(id: number, down: (site: number) => boolean, handingOver: (site: number) => boolean): PedAct | null {
  const who = bankPersonOf(id);
  if (!who || !down(who.site.index)) return null;
  const i = who.index;
  if (i === BANK_MANAGER_INDEX && handingOver(who.site.index)) return 'handOver';
  const role = BANK_PEOPLE[i]!.role;
  // The guard and every other customer go down on their knees with their hands up; the tellers stay standing behind
  // the counter (on their knees they'd vanish behind it), and the manager stays up to hand the keycard over.
  if (role === 'guard') return 'kneel';
  if (role === 'customer') return i % 2 === 0 ? 'kneel' : 'cower';
  return 'handsUp';
}

/** Club Lucero's room as the camera sees it (as the bank's). */
const clubIndoors = (x: number, z: number): { room: { ceiling: number } } | null => {
  const room = luceroRoomAt(x, z);
  return room ? { room } : null;
};
/** Inside the club the far plane comes in to this (m): nothing outside can be seen past the vestibule. */
const CLUB_FAR = 70;
/** In the main room (past the partition) it comes in to the room's diagonal and a bit. */
const CLUB_ROOM_FAR = 22;
/** How strongly the hall HDR lights the club's materials and people: enough for chrome, gloss and mirrors to catch something. */
const CLUB_ENV = 0.14;
/** Low has no point lights in the club (adding one rebuilds every shader in the city, a long hitch on a phone): more fill. */
const CLUB_ENV_LOW = 0.3;
/** Hotel Maravela's lobby: the same hall's light, brighter, so its marble reflects a warm room rather than the sky. */
const HOTEL_ENV = 0.16;

/** The bank's rooms as the camera sees them: inside, it comes in closer and stays under the room's ceiling. */
const bankIndoors = (sites: readonly BankSite[], x: number, z: number): { room: { ceiling: number } } | null => {
  for (const s of sites) {
    const room = bankRoomAt(x - s.dx, z - s.dz);
    if (room) return { room };
  }
  return null;
};

function deviceHints(): DeviceHints {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    mobile: matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900,
    memoryGb: nav.deviceMemory,
    cores: navigator.hardwareConcurrency,
    webgpu: 'gpu' in navigator,
  };
}

/** Interpolates a drawn pose; a jump over 4 m (teleport, getting in or out) snaps. */
/** Each weapon's rounds for the selector's tiles: the snapshot's own count for the one in hand, the mags for the rest. */
function cardAmmo(mags: readonly number[], self: PlayerSnapshot | null, reserve: ((weapon: number) => number | undefined) | null): CardAmmo[] {
  const out: CardAmmo[] = [];
  for (let w = 0; w < WEAPONS.length; w++) {
    const rounds = self && w === self.weapon ? self.ammo : mags[w];
    if (rounds === undefined) continue;
    const spare = reserve?.(w);
    out[w] = spare === undefined ? { rounds } : { rounds, reserve: spare };
  }
  return out;
}


/** Our own airspeed for the wind's roar (audio/wind-rush.ts): falling, flying a wingsuit or under canopy. Null on the ground. */
function windOf(p: PlayerState | undefined): WindSound | null {
  if (!p || !isFalling(p)) return null;
  const down = isWing(p) ? -(p.vy ?? 0) : sinkSpeed(p.move ?? 0);
  return { speed: Math.hypot(p.vx, p.vz, down), flutter: isWing(p) ? 1 : isChute(p) ? 0.3 : 0 };
}

function blendPose(from: { x: number; z: number; yaw: number } | null, to: { x: number; z: number; yaw: number }, t: number): { x: number; z: number; yaw: number } {
  if (!from || Math.hypot(to.x - from.x, to.z - from.z) > 4) return to;
  const a = Math.min(1, Math.max(0, t));
  const dyaw = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
  return { x: from.x + (to.x - from.x) * a, z: from.z + (to.z - from.z) * a, yaw: from.yaw + dyaw * a };
}

/** Where a world session goes: a room id ('' for quick join), and an earlier player to take back. */
export interface WorldJoin {
  /** '' for quick join into `mode`. */
  room: string;
  mode: GameMode;
  resume?: string;
  /** A place link (`?at=`, shared world/places.ts): where a fresh character starts. The server checks it. */
  at?: string;
  /** The world ended without a page reload: back to the home screen, saying why (a full room, a stale build), or on to `next` (a friend's room). */
  onExit(notice?: HomeNotice, next?: string): void;
}

export interface WorldSession {
  /** Leaves the room on purpose and frees everything the world loaded. */
  leave(): void;
}

/**
 * Reconnect tries before a dropped connection gives up and goes home: the first after half a second, each wait half a
 * second longer up to 4 s, about 30 s in all, as long as the server keeps a dropped player. Counted in tries rather
 * than time, so a page that was frozen (and couldn't try) doesn't give up on its own account.
 */
const RECONNECT_TRIES = 12;

async function startWorld(join: WorldJoin): Promise<WorldSession> {
  const loading = new LoadScreen();
  try {
    return await buildWorld(join, loading);
  } catch (error) {
    loading.dispose();
    throw error;
  }
}

async function buildWorld(join: WorldJoin, loading: LoadScreen): Promise<WorldSession> {
  loading.step('renderer');
  // Every room's world: the city with the military island.
  // VITE_MIAMI_TEST_BLOCK=1 (local testing, with MIAMI_TEST_BLOCK=1 on the server): the lazy-destruction test block in Miami.
  // VITE_PRECISION_ISLAND=-15000,-20000 (world z, or "all"; local testing, with PRECISION_ISLAND the same on the server):
  // the precision gate's throwaway test islands far north of the map (#1645, shared/world/precision-island.ts).
  const precisionIslands = parsePrecisionIslands(import.meta.env.VITE_PRECISION_ISLAND);
  const layout = withPrecisionIslands(import.meta.env.VITE_MIAMI_TEST_BLOCK === '1' ? withMiamiTestBlock(CITY_WITH_BASE) : CITY_WITH_BASE, precisionIslands);
  /** Its bridges, in the order the room's bridge states come in (bridge.ts bridgesOf). */
  const spans = layout.lands.filter((l) => l.kind === 'bridge').map(bridgeSpec);
  const params = new URLSearchParams(location.search);
  /** The look this browser plays as (the editor's save, or ?look=). */
  let myLook = loadLook(location.search);
  const profile = resolveQuality((params.get('quality') as ReturnType<typeof loadQualitySetting> | null) ?? loadQualitySetting(), deviceHints());
  const scale = renderScale(profile, (params.get('resolution') as ResolutionSetting | null) ?? loadResolutionSetting(), devicePixelRatio);
  // The canvas' MSAA and the scene pass' (which inherits the renderer's samples) follow the drawn pixel ratio; SMAA follows the tier (post.ts).
  const renderer = new THREE.WebGPURenderer({ antialias: scale.msaa, forceWebGL: params.has('webgl') });
  await renderer.init();
  // New shaders met mid-game compile in the background instead of freezing the GPU for seconds (async-pipelines.ts).
  const backgroundPipelines = compilePipelinesInBackground(renderer);
  // Warm-ups call compileAsync side by side; three keeps one precompile state, so they take turns (compile-queue.ts, #918).
  const compileQueue = serializeCompileAsync(renderer);
  // And their node builds (the JavaScript half) run a few ms a frame once the world is up (deferred-builds.ts).
  const shaderBuilds = deferShaderBuilds(renderer);
  /** Which textures the memory count is made of, for budget reports (texture-ledger.ts). */
  const textureLedger = trackTextures(renderer);
  loading.step('download');
  const assets = new AssetLibrary(renderer);
  assets.ormSize = profile.ormTextureSize;
  const assetsReady = assets.init();
  // The kit and the player's clips download while physics starts and the world is laid out; each step below waits only
  // for what it needs. (Physics stays after the renderer: starting both at once let one e2e client's first frame starve
  // the other's start on CI's shared software GPU.)
  // Kit-built buildings and textured streets when the asset build has the kit; the greybox otherwise (dev without `pnpm assets`).
  const kitReady = assetsReady.then((ok) => (ok ? Kit.load(assets, profile).catch((e: unknown) => { console.warn('building kit failed to load', e); return null; }) : null));
  // The player's clips follow the kit (they're needed before the first frame either way).
  const animsReady = kitReady.then(() => assetsReady).then((ok) => (ok ? assets.clipSet(PLAYER_CLIPS).catch(() => null) : null));
  renderer.setPixelRatio(scale.pixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = profile.shadowsSoft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  document.body.appendChild(renderer.domElement);

  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, profile.drawDistance * 4);
  // Heat shimmer and anything else that reads the frame draws for this camera alone (screen-only.ts).
  camera.layers.enable(SCREEN_ONLY_LAYER);
  const world = new World(renderer, profile);
  // Not over a bridge: its own lamp posts stand on its parapets (water/causeway.ts). The same list the knockable
  // lamp props come from, so lamp prop ids index these instances.
  // The Strip's curb lamps (4.7 km out) are drawn only near it (StreetLights.limit).
  // Cayo Pilar's likewise, from the spawn's side of the bay.
  const inStrip = (x: number, z: number) => x > STRIP_X.bay - 20 && x < STRIP_X.sea && z > STRIP_NORTH - 20 && z < STRIP_SOUTH + 20;
  const pilar = layout.lands.includes(CAYO_PILAR);
  const farRegion = (x: number, z: number) => (inStrip(x, z) ? FAR_STRIP : pilar && boxGap(x, z, CAYO_PILAR) < 2 ? FAR_PILAR : 0);
  const lamps = new StreetLights(streetLamps(layout), profile.streetLights, profile.shadowsSoft, CLUB_LAMPS, (l) => farRegion(l.x, l.z));
  lamps.group.name = 'street-lamps';
  world.scene.add(lamps.group);
  // Point lights come and go (interiors, light bars, flashes); the scene only ever holds this fixed set (light-pool.ts).
  const pointLights = new PointLightPool(renderer, world.scene, camera, profile.pointLights);
  /**
   * Low: meshes a few pixels across aren't drawn (see small-cull.ts). Every tier: nor is what lies wholly past the far
   * plane (the core city's merged streets and signs seen from Miami, #1577).
   */
  const smallCull = new SmallFeatureCull(world.scene, profile.minFeatureSize, 4, profile.detailScale, true);
  const frame = createFrame(renderer, world.scene, camera, profile);
  await initPhysics();
  // Far isles' ground (the keys, Sawgrass Island, Isla Larga) is built for prediction as we near them (gameFrame).
  const sim = new Simulation(layout, { deferIsles: true });
  addPrecisionStatics(sim.physics, precisionIslands);
  const destructionView = new DestructionView(sim.destruction, profile.maxDebris);
  /** Collapsed buildings' rubble mounds and dust (collapse-view.ts); made once the effects are (below). */
  let collapseView: CollapseView | null = null;
  /** Toppling towers' blocks: the tick each lands (its field stands from then), by building index. */
  const toppleLands = new Map<number, number>();
  /** Lands the toppling blocks whose tick has come: their fields are solid and drawn, with dust if it's happening now. */
  let landTopples = (): void => {};
  /** Towers toppling (or, joining, toppled): their blocks' pieces, coming in the snapshots, tip over; their fields stand from the tick they land. */
  /**
   * Real Miami's polygon buildings in the prediction (poly-session.ts, F6 #1574): given while Miami is loaded, taken
   * away again, and a topple told in between kept until its building can be cut here.
   */
  const polySession = new PolySession(sim, toppleLands, {
    fell: (ids) => {
      collapseView?.fell(ids, false);
      wallScars.fell(ids);
      destructionView.absorb();
    },
    landed: (index) => collapseView?.landed(index, false),
    forget: (before) => {
      destructionView.forgetPoly(before);
      collapseView?.forget((index) => index >= POLY_INDEX);
    },
  });
  const onTopple = (message: ToppleMessage): void => {
    for (const t of message.topples) {
      // (A lazy district's tower, or a Miami polygon building: its table is built first, if it isn't.)
      const b = sim.destruction.ensureBuilding(t.building);
      if (!b) {
        // (One of Miami's with nothing to cut it with here yet is kept: its landing waits for the building.)
        polySession.topple(t);
        continue;
      }
      sim.destruction.setTopple(t);
      // Starting now (not a joiner catching up on one long down): the tower groans and cracks as it begins to lean.
      if (serverTick() - t.start < TOPPLE_CREAK_LATE) {
        // (A polygon building's footprint is in its own frame: its middle in the world.)
        const f = b.footprint;
        const at = b.poly ? frameToWorld(b.poly.frame, f.x, f.z) : f;
        audio.toppleCreak({ x: at.x, y: Math.min(f.h, 12), z: at.z });
      }
      toppleLands.set(t.building, t.start + toppleLandTicks(toppleBlockOf(b, t.storey, t.dir).height, t.stop));
    }
    landTopples();
  };
  /** Burning buildings' flames and smoke columns (building-fire-view.ts); made with the effects (below). */
  let buildingFireView: BuildingFireView | null = null;
  /** Soot on burnt rooms (soot-view.ts). */
  let sootView: SootView | null = null;
  /** A destructible building stood up again (the server's rebuild, or the debug hook). */
  const rebuild = (index: number): void => {
    toppleLands.delete(index);
    // A lazy district's building whose table isn't built here stands whole already.
    const b = sim.destruction.building(index);
    if (!b) {
      // (One of Miami's polygon buildings that isn't cut here: what was kept aside for it is over.)
      polySession.rebuiltUncut(index);
      return;
    }
    polySession.pending.delete(index);
    // (A polygon building is freed as it is stood up: its mesh goes and its massing comes back, through onPolyFree.)
    const { ids, remap } = sim.restoreBuilding(index);
    if (ids.length) destructionView.restore(b.id, ids, remap);
    collapseView?.restore(index);
    buildingFireView?.restore(index);
  };
  destructionView.group.name = 'destruction';
  destructionView.onFall = (at, chunks) => {
    audio.masonryBreak(at, Math.ceil(chunks / 3), 0.6);
    // Whoever its rubble lands on dies with a crunch: have the takes ready before the first piece comes down.
    audio.wantCrush();
  };
  world.scene.add(destructionView.group);
  // Broken windows: the server's list of panes, drawn into every kit mesh that has them.
  const glassMap = new GlassMap(layout);
  const glassView = new GlassView(glassMap, profile.tier);
  world.scene.add(glassView.group);
  // A pane on a destructible building goes with the wall it sits in: no rim or cracks left hanging where the wall fell.
  // A shot-out window is a hole in its wall for prediction too, so climbing through it predicts like the server.
  sim.useGlass(glassMap);
  let refreshTowers = (): void => {};
  glassView.onLevel = (id, level) => {
    if (sim.setPaneGone(id, level === PANE_GONE)) refreshTowers();
  };
  const paneWalls = paneWallChunks(glassMap, sim.destruction.chunks);
  glassView.setStanding((id) => (paneWalls.get(id) ?? []).every((c) => sim.destruction.isAlive(c)));
  destructionView.addSkin({ refresh: () => glassView.wallsChanged() });
  // The hour follows the room's clock (its Hello) on the server tick, so everyone in a room shares one sky. ?time= pins
  // it for testing and screenshots, and ?cycle runs a fast local day (an hour every 10 s).
  /** Screenshots only: turns the camera round the player without turning them (radians, 0 = behind). */
  let photoYaw = 0;
  let pinnedHour: number | null = params.has('time') ? Number(params.get('time')) : null;
  let dayClock: DayClock | null = null;
  let hour = pinnedHour ?? FROZEN_DAY_HOUR;
  world.setTimeOfDay(hour);

  const haveAssets = await assetsReady;
  const kit = await kitReady;
  loading.step('build');
  const disposers: (() => void)[] = [];
  disposers.push(() => loading.dispose(), () => backgroundPipelines.dispose(), () => compileQueue.dispose());
  const fade = new ScreenFade();
  disposers.push(() => fade.dispose());
  const interiorLight = new InteriorLight(renderer, world.pmrem, haveAssets ? assets : null);
  disposers.push(() => interiorLight.dispose());
  /** The loaded cells' walk-in building skins. */
  const skins = new Set<ChunkSkin>();
  /** Walk-in buildings whose real rooms are drawn this frame (their storefronts' painted rooms hide). */
  const nearWalkIns = new Set<string>();
  let props: StreetProps | null = null;
  let signs: Signs | null = null;
  let venueProps: VenueProps | null = null;
  let resortLights: ResortLights | null = null;
  let resortTower: ResortTower | null = null;
  let towerNearSince = 0;
  let towerOutSince = 0;
  let towerRecaptured = false;
  // Distant tower silhouettes ring the map, inside the Low tier's far plane.
  const skyline = new Skyline({ rows: profile.skylineRows, fill: profile.skylineFill });
  world.scene.add(skyline.mesh);
  // Everything squeezed past the far plane: hidden under water (far-layers.ts).
  const farLayers = new FarLayers();
  farLayers.add(skyline.mesh);
  disposers.push(() => skyline.dispose(), () => smallCull.dispose(), () => farLayers.dispose());
  let streamer: CellStreamer | null = null;
  /** The kit buildings in cells the streamer hasn't loaded, as shell boxes (kit/far-city.ts), and when it last matched. */
  let farCity: { city: FarCity; hidden: (id: string) => boolean } | null = null;
  let farSeen = -1;
  /** Rebuilds the cells whose towers were damaged or rebuilt since the last call (set up with the kit). */
  let reloadCells = (): void => {};
  let skinStore: SkinStore | null = null;
  disposers.push(() => skinStore?.dispose());
  /** For tests: how many tower cells were rebuilt, and how long the last batch took (ms, on the main thread). */
  const towerReloads = { count: 0, ms: 0 };
  // Without the kit (dev capsules, e2e without built assets) every chunk is a plain box: nothing is chunked.
  let towerState = (): { id: string; index: number; down: number; chunked: boolean }[] =>
    sim.destruction.buildings.filter((b) => b.plan.tower).map((b) => ({ id: b.id, index: b.index, down: sim.destruction.downIn(b), chunked: false }));
  let bay: BayWater | null = null;
  /**
   * Whether any of the bay is in sight (water/water-sight.ts): the planar reflection is drawn only then (Medium and High).
   * Cast as from the air: the sea's invisible edge walls (for boats and swimmers) hide no water.
   */
  const waterSight = profile.water.reflection > 0 ? new WaterSight((ox, oy, oz, dx, dy, dz, max) => sim.physics.raycast(ox, oy, oz, dx, dy, dz, max, undefined, true)?.t ?? null) : null;
  let causeway: Causeway | null = null;
  let highway: HighwayView | null = null;
  /** Barnacles, algae and the splash band on everything standing in the sea; its detail texture loads on the first dive. */
  let marineGrowth: MarineGrowth | null = null;
  let cays: CaysView | null = null;
  let glades: GladesView | null = null;
  let gladesFlora: GladesFlora | null = null;
  let marshPress: MarshPress | null = null;
  let islaDressingView: IslaDressingView | null = null;
  let stripDressingView: IslaDressingView | null = null;
  let gladePads: GladePads | null = null;
  let gladesWorks: GladesWorksView | null = null;
  let northPointWorks: NorthPointWorksView | null = null;
  let stripWorks: StripWorksView | null = null;
  let stripPools: StripPoolsView | null = null;
  /** The Strip's ground, shown near it (see buildStreets below). */
  let stripStreets: THREE.Group | null = null;
  /** Cayo Pilar's kerbs and road paint (buildStreets' detail), drawn only near it. */
  let pilarDetail: THREE.Group | null = null;
  /** Real Miami's lazy view (miami/miami-view.ts): built within MIAMI_RANGE of its land, freed past MIAMI_RANGE_SLACK more. */
  let miamiMaterials: MiamiMaterials | null = null;
  let miamiView: MiamiView | null = null;
  let miamiLoading = false;
  let miamiWanted = false;
  let miamiGone = false;
  /**
   * Miami's blockout (its own 670 KB chunk, ~380 KB brotli), fetched within MIAMI_RANGE of its land (the camera or the
   * player near): early enough that the prediction world has its buildings before anyone reaches the zone, never from
   * the spawn (2,067 m off). Drawn only within MIAMI_ZONE_REACH. Kept for the session once in.
   */
  let miamiBlockout: MiamiBlockoutLoaded | null = null;
  let miamiBlockoutLoading = false;
  let miamiPlayerNear = false;
  /**
   * In Miami's zone before the prediction world has its colliders round the player (its coast's rings or the blockout
   * still downloading: a place link straight into Miami): movement is held, sent and predicted alike, so the player
   * can't walk through a wall the server has and snap back. Seconds at most; the blockout is fetched from MIAMI_RANGE.
   */
  let miamiHold = false;
  /** Gives the hold up after 15 s (a coast or blockout that never loads, F4 #1572). */
  const miamiHoldTimer = new MiamiHold(15_000);
  /** Miami's buildings for the prediction world (blockout-physics.ts): ready once the blockout's data is in. */
  let miamiColliders: BlockoutColliders | null = null;
  /**
   * Whether Miami's polygon buildings can be destroyed in this room (the Hello's word; null before it): only then is
   * the polygon source fetched and given to the prediction (F6 #1574, docs/miami/ARCHITECTURE.md §9).
   */
  let miamiDestruction: boolean | null = null;
  /** What cuts Miami's buildings into chunks (`@game/shared/miami-poly`, a lazy chunk beside the blockout's), once in. */
  let miamiPoly: PolySource | null = null;
  let miamiPolyLoading = false;
  /** Whether the player is near enough to Miami for its prediction zone to be held (gameFrame). */
  let miamiZoneHeld = false;
  /** When cut-but-whole polygon buildings were last swept (ms), as the server's zone sweeps its own. */
  let miamiPolySwept = 0;
  // A building cut into chunks (a blast or a car here, or the server's chunk ids) is drawn by its own mesh, and goes
  // back into its tile's massing at its rebuild.
  sim.onPolyWake = (b) => {
    miamiView?.poly?.wake(b);
    // Scars left on its prism before it was cut (a blast's soot comes before the chunk ids that cut it) go with their wall piece.
    wallScars.rebind((x, y, z) => polyScar(b, x, y, z));
  };
  sim.onPolyFree = (b) => miamiView?.poly?.free(b);
  /** A Miami building's debris and mound take its massing's tone (the lazy chunk has the table). */
  const polyTint = (b: DestructibleBuilding): number => miamiBlockout?.tone(b.id, b.footprint.h) ?? 0xb3aa9b;
  destructionView.polyTint = polyTint;
  /** Gives the prediction Miami's polygon buildings (PolySession.install), once their source and colliders are in. */
  const installMiamiPoly = (): void => {
    if (!miamiPoly || !miamiColliders || polySession.on) return;
    polySession.install(miamiPoly, miamiColliders, predictor?.state ?? null);
    landTopples();
  };
  /** Takes them away again (Miami unloaded, or the world ending): before the colliders are dropped. */
  const dropMiamiPoly = (): void => polySession.drop();
  /** Frees Miami's view: its cut buildings' skin leaves the debris view first. */
  const dropMiamiView = (): void => {
    if (!miamiView) return;
    if (miamiView.poly) destructionView.removeSkin(miamiView.poly);
    if (miamiView.far) farLayers.remove(miamiView.far.group);
    miamiView.dispose();
    miamiView = null;
  };
  /** Miami's crossing colliders (world/miami/crossings-physics.ts), from the coast's chunk: the prediction world's zone opens with them. */
  let miamiCrossings: ZoneCrossings | null = null;
  /** Brings in Miami's coast rings and its crossings (miami/coast.ts, a lazy chunk; kept for the page once in). */
  let miamiCoastLoading = false;
  const loadMiamiCoast = (): void => {
    if (miamiCoastLoading || (miamiCoastReady() && miamiCrossings)) return;
    miamiCoastLoading = true;
    void import('./miami/coast')
      .then(({ provideCoastZone }) => (miamiCrossings = provideCoastZone()))
      .catch((e: unknown) => console.warn('Miami coast failed to load', e))
      .finally(() => (miamiCoastLoading = false));
  };
  disposers.push(() => {
    miamiGone = true;
    miamiWanted = false;
    // The polygon buildings out of the prediction first (their meshes go with them), then the view.
    dropMiamiPoly();
    dropMiamiView();
    (window as unknown as { __gameLeft?: unknown }).__gameLeft = { miamiPoly: { tables: sim.destruction.polyCounts.tables, chunks: sim.destruction.polyCounts.chunks, pending: sim.polyPending, excluded: miamiColliders?.excludedCount ?? 0, view: miamiView !== null } };
  });
  let seaOats: SeaOats | null = null;
  let gladesCamp: GladesCampView | null = null;
  let pinnedCamera: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;
  let baseView: BaseView | null = null;
  let airportView: AirportView | null = null;
  /** The marina's timber textures download once the camera comes within drawing range of it (see Kit.wake). */
  let houseRoofs: HouseRoofs | null = null;
  let dockWake: { decks: readonly { west: number; east: number; north: number; south: number }[]; wake: () => void } | null = null;
  /** Shared by every cell, so the debug hook (and later a settings change) can move the switch. */
  const lod = { distance: profile.lodDistance };
  if (kit) {
    // Non-destructible buildings stream by cell; each cell's merged meshes go through its own dispose().
    const byCell = buildingsByCell(layout);
    // Walk-in, destructible buildings stream by cell too, as a ChunkSkin each cell (their kit cut into chunks, and their rooms).
    const destructibleById = new Map(sim.destruction.buildings.map((b) => [b.id, b]));
    // A lazy district's buildings (destruction.ts) are drawn whole in the kit city until its table is built here, then
    // cut into chunks with their rooms like any walk-in; and whole again once it's freed. Their cells are rebuilt each time.
    const districtCells = (buildings: readonly DestructibleBuilding[]): void => {
      const cells = new Set(buildings.map((b) => {
        const { cx, cz } = cellOf(b.footprint.x, b.footprint.z);
        return `${cx},${cz}`;
      }));
      for (const key of cells) {
        const [cx, cz] = key.split(',').map(Number) as [number, number];
        if (streamer?.has(cx, cz)) streamer.reload(cx, cz);
      }
    };
    // Their panes go with their walls too, as the core's do (paneWalls).
    const districtPanes = new Map<string, number[]>();
    sim.onDistrictWake = (buildings, district) => {
      for (const b of buildings) destructibleById.set(b.id, b);
      // A district's towers are drawn whole until hit, then chunked, like the core's (refreshTowers).
      towers.push(...buildings.filter((b) => b.plan.tower));
      const panes = paneWallChunks(glassMap, buildings.flatMap((b) => sim.destruction.chunksOf(b)));
      for (const [id, walls] of panes) paneWalls.set(id, walls);
      districtPanes.set(district.name, [...panes.keys()]);
      districtCells(buildings);
      glassView.wallsChanged();
    };
    sim.onDistrictFree = (buildings, district) => {
      for (const b of buildings) destructibleById.delete(b.id);
      const gone = new Set(buildings.map((b) => b.index));
      towers.splice(0, towers.length, ...towers.filter((b) => !gone.has(b.index)));
      for (const index of gone) chunkedTowers.delete(index);
      for (const id of districtPanes.get(district.name) ?? []) paneWalls.delete(id);
      districtPanes.delete(district.name);
      districtCells(buildings);
      glassView.wallsChanged();
    };
    disposers.push(() => {
      sim.onDistrictWake = null;
      sim.onDistrictFree = null;
    });
    destructionView.useKit(kit.debrisMaterial(0xffffff), kit.material('concrete'));
    // Towers lose only their upper floors. An intact tower is drawn whole in its cell's merged kit city, like any other
    // building, so it costs no extra draws; once damaged its cell is built again with the tower's lower storeys in the
    // city and its upper floors cut into chunks, with real rooms, in the cell's ChunkSkin (and back on its rebuild).
    const towers = sim.destruction.buildings.filter((b) => b.plan.tower);
    const chunkedTowers = new Set<number>();
    const reloads = new Set<string>();
    // Damaged, or a window shot out (a hole to climb in through): its upper floors are drawn as chunks with their rooms.
    const opened = (b: (typeof towers)[number]): boolean => sim.destruction.downIn(b) > 0 || sim.windowOpenIn(b.id);
    // Each walk-in's chunked walls and rooms, kept while its cell is loaded; a tower hit for the first time has its walls
    // cut in a worker before its cell is rebuilt, so the hit doesn't stall the frame (kit/skin-store.ts).
    // (Rooms as the cell skin draws them: Low's lean furniture, kit-view.ts.)
    skinStore = new SkinStore(kit.pieces, layout, sim.destruction, { ...VenueProps.models(assets, profile.tier), lean: profile.tier === 'low' }, () => new Worker(new URL('./kit/skin-worker.ts', import.meta.url), { type: 'module' }));
    const preparing = new Set<number>();
    refreshTowers = () => {
      for (const b of towers) {
        if (opened(b) === chunkedTowers.has(b.index)) continue;
        const { cx, cz } = cellOf(b.footprint.x, b.footprint.z);
        if (opened(b) && skinStore?.async && !skinStore.ready(b) && streamer?.has(cx, cz)) {
          if (preparing.has(b.index)) continue;
          preparing.add(b.index);
          void skinStore.prepare(b).then(() => {
            preparing.delete(b.index);
            refreshTowers();
          });
          continue;
        }
        reloads.add(`${cx},${cz}`);
      }
    };
    destructionView.addSkin({ refresh: () => refreshTowers() });
    reloadCells = () => {
      if (!reloads.size) return;
      const t = performance.now();
      for (const key of reloads) {
        const [cx, cz] = key.split(',').map(Number) as [number, number];
        streamer?.reload(cx, cz);
        towerReloads.count++;
      }
      reloads.clear();
      towerReloads.ms = performance.now() - t;
    };
    const cellWalkIns = new Map<string, { owner: object; ids: number[] }>();
    const retainSkins = (): void => skinStore?.retain(new Set([...cellWalkIns.values()].flatMap((c) => c.ids)));
    towerState = () => towers.map((b) => ({ id: b.id, index: b.index, down: sim.destruction.downIn(b), chunked: chunkedTowers.has(b.index) }));
    streamer = new CellStreamer((cx, cz) => {
      const inCell = byCell.get(cellKey(cx, cz)) ?? [];
      const damaged = new Set<string>();
      for (const b of inCell) {
        const t = destructibleById.get(b.id);
        if (!t || !t.plan.tower) continue;
        if (opened(t)) {
          damaged.add(b.id);
          chunkedTowers.add(t.index);
        } else chunkedTowers.delete(t.index);
      }
      // A lazy district's building whose table isn't built is a plain kit building for now.
      const buildings = inCell.flatMap((b) => (!b.destructible || towerWalkIn(b) ? [b] : b.district && !destructibleById.has(b.id) ? [{ ...b, destructible: false }] : []));
      // Every walk-in building has rooms in the cell's skin; an intact tower's walls are the kit city's (only its rooms are here).
      const walkIns = inCell.flatMap((b) => destructibleById.get(b.id) ?? []).filter((b) => !ownDrawn(b));
      if (!buildings.length && !walkIns.length) return null;
      const group = new THREE.Group();
      // An intact tower's stair comes out through its kit-city roof.
      const stairs = new Map(buildings.flatMap((b) => {
        const w = destructibleById.get(b.id)?.plan.stairwell;
        return w ? [[b.id, w] as const] : [];
      }));
      const city = buildings.length ? buildCity(kit, { ...layout, buildings }, lod, damaged, stairs) : null;
      const chunked = walkIns.length ? new ChunkSkin(kit, layout, sim.destruction, walkIns, lod, INTERIOR_RANGE[profile.tier], (b) => !b.plan.tower || damaged.has(b.id), profile.tier !== 'low', VenueProps.models(assets, profile.tier), skinStore ?? undefined) : null;
      // A cell with a tower is rebuilt when the tower is hit or rebuilt: it keeps its walk-ins' skins in the store, so
      // that rebuild reuses them (a rebuild of the cell takes over the entry first). Other cells keep nothing there.
      const owner = {};
      const key = cellKey(cx, cz);
      if (walkIns.some((b) => b.plan.tower)) cellWalkIns.set(key, { owner, ids: walkIns.map((b) => b.index) });
      retainSkins();
      if (city) group.add(city.group);
      if (chunked) {
        group.add(chunked.group);
        skins.add(chunked);
        destructionView.addSkin(chunked);
      }
      // Each part on its own: the glass behind the chunked part has real rooms behind it (no painted shop rooms).
      if (city) glassView.attach(city.group);
      if (chunked) glassView.attach(chunked.group);
      return {
        group,
        triangles: city?.triangles ?? 0,
        update: (distance: number) => {
          city?.update(distance);
          chunked?.update(distance);
        },
        dispose: () => {
          if (cellWalkIns.get(key)?.owner === owner) {
            cellWalkIns.delete(key);
            retainSkins();
          }
          if (city) glassView.detach(city.group);
          if (chunked) glassView.detach(chunked.group);
          city?.dispose();
          if (chunked) {
            skins.delete(chunked);
            destructionView.removeSkin(chunked);
            chunked.dispose();
          }
        },
      };
    }, profile.drawDistance);
    // Everything in range of the spawn is built before the first frame, so nothing pops in.
    streamer.update(layout.spawn.x, layout.spawn.z);
    streamer.settle();
    world.scene.add(streamer.group);
    // What the cells draw (the kit city's buildings and the walk-ins' shells), past the draw distance: a tower there is
    // still on the skyline, under its sign (#905). A damaged one isn't drawn whole there.
    const far = new FarCity(layout, layout.buildings.filter((b) => {
      const d = destructibleById.get(b.id);
      return !b.open && !b.bespoke && !(d && ownDrawn(d));
    }), kit.shellMaterial());
    farCity = { city: far, hidden: (id) => {
      const d = destructibleById.get(id);
      return !!d && sim.destruction.downIn(d) > 0;
    } };
    world.scene.add(far.mesh);
    destructionView.addSkin({ refresh: () => { farSeen = -1; } });
    disposers.push(() => far.dispose());
    const growth = new MarineGrowth(haveAssets ? assets : null, profile.tier === 'low' ? 512 : 1024);
    marineGrowth = growth;
    disposers.push(() => growth.dispose());
    const streetMaterials = { asphalt: kit.material('asphalt'), sidewalk: kit.material('sidewalk'), concrete: kit.material('concrete'), sand: kit.material('sand'), grass: kit.material('grass'), seawall: growth.material(kit.material('concrete'), 'concrete', SEAWALL_FOOT) };
    // The Strip's ground (paving, lawns, streets, kerbs, its beach) is built as its own group, drawn only near it: in
    // the city's merged meshes it was over a hundred thousand triangles drawn from the spawn, 4.7 km off. North Point
    // stays in its lands so its shore isn't taken for a seawall.
    const stripRoads = new Set<Road>(STRIP_ROADS);
    // The whole layout's lawns, split by where they lie (worked out once, not again for each part).
    const onStrip = (x: number, z: number) => x > STRIP_X.bay - 1 && x < STRIP_X.sea + 1 && z > STRIP_NORTH - 1 && z < STRIP_SOUTH + 1;
    const allLawns = lawnRects(layout);
    const allEdges = lawnEdges(layout);
    const lawnsOf = (strip: boolean) => ({ rects: allLawns.filter(([w, n]) => onStrip(w, n) === strip), edges: allEdges.filter((e) => onStrip(e.x0, e.z0) === strip) });
    // Cayo Pilar's kerbs and paint are a group of their own, drawn only near it (its paving and beaches always are).
    const pilarRoads = new Set<Road>([...CAYO_PILAR_ROADS, ...PILAR_RAMP_ROADS]);
    const streets = buildStreets({ ...layout, lands: layout.lands.filter((l) => !STRIP_LANDS.includes(l) && !l.zone), roads: layout.roads.filter((r) => !stripRoads.has(r)) }, streetMaterials, lawnsOf(false), (r) => pilarRoads.has(r));
    streets.detail.name = 'pilar-street-detail';
    streets.detail.visible = false;
    pilarDetail = streets.detail;
    world.scene.add(streets.detail);
    // (Not the beach's band under the boardwalk: North Point's own ground draws it, flat, the same sand as the rest of
    // the beach, so no seam shows where the two sands met. cays.ts CayDef.made.flat)
    if (layout.lands.includes(STRIP_BEACH)) {
      const strip = buildStreets({ ...layout, lands: layout.lands.filter((l) => (STRIP_LANDS.includes(l) && l !== STRIP_BEACH) || l.name === NORTH_POINT_ISLE.name), roads: [...STRIP_ROADS], highways: [] }, streetMaterials, lawnsOf(true));
      strip.group.name = 'strip-streets';
      strip.group.visible = false;
      stripStreets = strip.group;
      world.scene.add(strip.group);
      disposers.push(() => strip.dispose());
    }
    // Real Miami, 3 to 10 km north (docs/MIAMI-ISLAND.md): a lazy chunk, imported and built only near it (frame loop).
    miamiMaterials = streetMaterials;
    // The docks' timber (the East Quay marina, Casa Luma's private dock): deck boards, pilings, cleats, fenders, ladders.
    // (The tropical keys' jetties are built with their keys, below: drawn only near them.)
    const dockMaterials = { deck: kit.material('deck'), timber: kit.material('piling') };
    // The piles stand in the sea: the timber takes the growth on the kit's own material (only the docks use it).
    growth.apply(kit.material('piling') as THREE.MeshStandardNodeMaterial, 'timber', PILE_FOOT);
    const docks = buildDocks(layout, dockMaterials, DOCK_LANDS.filter((l) => !CAY_LANDINGS.includes(l) && l !== GLADE_DOCK && l !== NORTH_POINT_LANDING));
    const jetties: ReturnType<typeof buildDocks>[] = [];
    world.scene.add(streets.group, docks.group);
    // Cleats and ladders are instanced over every dock: a few pixels each from across the water.
    smallCull.addRange(docks.group, DETAIL.fittings, (m) => (m as THREE.InstancedMesh).isInstancedMesh);
    // Their textures and fittings (cleats, ladders) download once the camera comes within drawing range of any deck.
    dockWake = {
      decks: layout.lands.filter((l) => l.piled),
      wake: () => {
        void kit.wake('deck');
        void kit.wake('piling');
        for (const d of [docks, ...jetties]) void d.addFittings(assets).catch((e: unknown) => console.warn('dock fittings failed to load', e));
      },
    };
    world.setGroundVisible(false);
    // The bay (with the kit's streets, as before; the dev grey box has none) and the causeway out of it.
    // (Not real Miami's: its shores come with its own view, and the shore field would stretch over 10 km: MI3.)
    const { lands, shelves } = bayLands(layout.lands.filter((l) => !l.zone), SEAWALL_THICKNESS, causewayFootprints(spans));
    // The tropical keys' coasts (cays.ts) foam at their beaches' waterline from a field of their own.
    // (Not Sawgrass Island's hammocks: they stand in a calm marsh behind the mangroves, with no surf.)
    const coasts = layout.lands.filter((l) => l.relief && l.outline && !GLADES_LANDS.includes(l)).map((l) => l.outline!);
    // No water drawn over the Mudshark Tunnel's open cuts, whose road is below it.
    const dry = hasTunnel(layout.lands) ? TUNNEL_CUTS.map((c) => ({ x0: c.west, x1: c.east, z0: c.north, z1: c.south })) : [];
    bay = new BayWater({ level: WATER_LEVEL, lands, shelves, coasts, quality: profile.water, dry, glade: layout.lands.includes(GLADE_MOUND_LAND), mangroves: layout.lands.some((l) => cayOf(l)?.fringe === 'mangrove') ? CAYS.flatMap((c) => mangroveStands(c)) : [] });
    world.scene.add(bay.group);
    disposers.push(() => bay?.dispose());
    causeway = new Causeway({ concrete: growth.material(kit.material('concrete'), 'concrete', BayWater.seabedFloor(WATER_LEVEL)), metal: kit.material('metal'), stucco: kit.material('stucco') }, BayWater.seabedFloor(WATER_LEVEL), spans, { asphalt: kit.material('asphalt'), sidewalk: kit.material('sidewalk') });
    world.scene.add(causeway.group);
    // The bascule leaves, gate arms and lamps are instanced and unculled (they move): past the far plane's reach they
    // were still eight draws, half of them shadows, from Miami 5 km off (#1577). Measured by the nearest leaf.
    smallCull.addRange(causeway.group, DETAIL.bridgeLeaves, (m) => (m as THREE.InstancedMesh).isInstancedMesh);
    disposers.push(() => causeway?.dispose());
    // The fixed highway to Isla Larga: near cells in full, a squeezed proxy for the rest of its length.
    if (layout.highways?.length) {
      const roadsAt = new ViaductIndex((layout.viaducts ?? []).filter((v) => !v.tunnel));
      highway = new HighwayView(
        { asphalt: kit.material('asphalt'), concrete: kit.material('concrete') },
        (x, z) => seabedY(layout.lands, x, z),
        NEAR_RANGE[profile.tier],
        // (Not the Mudshark Tunnel's bores: tunnel-view.ts draws their barriers, with no lamps, columns or far proxy.)
        (layout.ramps ?? []).filter((r) => !r.viaduct.tunnel).map((r) => r.viaduct),
        (x, z, h) => roadsAt.surfacesAt(x, z).some((r) => r.h < h - 2),
        profile.tier !== 'low',
        growth,
      );
      // Every cell is left showing for the load's pipeline warm-up and the first frames (HighwayView.warm), so all of it
      // is on the GPU from the start; the frame loop then shows only the near ones.
      world.scene.add(highway.group);
      farLayers.add(highway.far);
      disposers.push(() => highway?.dispose());
    }
    // The tropical keys north of the highway (cays.ts): each key's ground built as the camera nears it, a proxy far off.
    if (layout.lands.some((l) => l.relief)) {
      cays = new CaysView(layout.lands, { sand: kit.material('sand'), grass: kit.material('grass'), deck: kit.material('deck'), timber: kit.material('piling'), concrete: kit.material('concrete') }, profile.tier, haveAssets ? assets : null);
      world.scene.add(cays.group);
      farLayers.add(cays.farGroup);
      // Each key's jetty (and North Point's), in the group drawn only near the key.
      for (const c of NATURAL_ISLES) {
        const landing = [...CAY_LANDINGS, NORTH_POINT_LANDING].find((l) => l.name === c.landing.name);
        const near = cays.nearGroup(c.id);
        if (!landing || !near || !layout.lands.includes(landing)) continue;
        const jetty = buildDocks(layout, dockMaterials, [landing]);
        near.add(jetty.group);
        jetties.push(jetty);
      }
      disposers.push(() => cays?.dispose(), () => jetties.forEach((j) => j.dispose()));
      // North Point's dune walkovers and fishing pier (north-point-works.ts), built when near.
      if (layout.lands.includes(NORTH_POINT_ISLE)) {
        const works = new NorthPointWorksView({ deck: kit.material('deck'), timber: kit.material('piling') }, profile.tier, profile.tier !== 'low', haveAssets ? assets : null, () => {
          void kit.wake('deck');
          void kit.wake('piling');
        });
        northPointWorks = works;
        world.scene.add(works.group);
        // And the sea oats on its dunes (sea-oats.ts), planted round the camera once the island's ground is in.
        seaOats = new SeaOats(haveAssets ? assets : null, profile.tier, () => cays?.fieldOf('north-point') ?? null);
        world.scene.add(seaOats.group);
        disposers.push(() => northPointWorks?.dispose(), () => seaOats?.dispose());
      }
      // The Strip's boardwalk (strip-works.ts), built when near.
      if (layout.lands.includes(STRIP_BEACH)) {
        stripWorks = new StripWorksView({ deck: kit.material('deck'), timber: kit.material('piling') }, profile.tier, profile.tier !== 'low', () => {
          void kit.wake('deck');
          void kit.wake('piling');
        });
        world.scene.add(stripWorks.group);
        disposers.push(() => stripWorks?.dispose());
        stripPools = new StripPoolsView();
        world.scene.add(stripPools.group);
        disposers.push(() => stripPools?.dispose());
      }

    }
    // Sawgrass Island north of the keys (glades.ts): its bed in tiles near the camera, its hammocks' ground, a canopy
    // proxy far off.
    if (layout.lands.includes(GLADE_MOUND_LAND)) {
      // The sawgrass laid down under and behind the airboats, shared by the blades and the litter under them.
      marshPress = new MarshPress();
      glades = new GladesView(layout.lands, { sand: kit.material('sand'), grass: kit.material('grass') }, profile.tier, shellReach(profile.tier), haveAssets ? assets : null, marshPress);
      world.scene.add(glades.group);
      farLayers.add(glades.farGroup);
      gladesFlora = new GladesFlora(haveAssets ? assets : null, profile.tier, marshPress);
      world.scene.add(gladesFlora.group);
      // Lily and spatterdock pads on the still water.
      gladePads = new GladePads(profile.tier, GLADE_BOX);
      world.scene.add(gladePads.group);
      // Its visitor works (the boardwalk, tower, ranger station, dayboards) and the station's dock, built when near.
      const works = new GladesWorksView({ deck: kit.material('deck'), timber: kit.material('piling') }, profile.tier, profile.tier !== 'low', () => {
        void kit.wake('deck');
        void kit.wake('piling');
      });
      gladesWorks = works;
      world.scene.add(works.group);
      if (layout.lands.includes(GLADE_DOCK)) {
        // Out in the swamp, a ranger's dock goes darker and browner than the marina's sun-bleached boards: tannin-stained
        // and mildewed, never pressure-washed. Pale grey, it stood out from the air as the brightest thing on the island.
        const dock = buildDocks(layout, dockMaterials, [GLADE_DOCK], [0.55, 0.52, 0.45]);
        works.group.add(dock.group);
        jetties.push(dock);
      }
      // The smuggler's camp on Gumbo Limbo Hammock: its shack, dock, stash, drums and the plane wreck, built when near.
      const camp = new GladesCampView(haveAssets ? assets : null, dockMaterials, profile.tier === 'low' ? 320 : 520, profile.tier === 'low' ? 1 : 0, profile.tier !== 'low');
      gladesCamp = camp;
      world.scene.add(camp.group);
      disposers.push(() => camp.dispose());
      disposers.push(() => glades?.dispose(), () => gladesFlora?.dispose(), () => marshPress?.dispose(), () => gladePads?.dispose(), () => gladesWorks?.dispose());
    }
    // Isla Larga's beach, park, lots, gardens and planting (shared world/isla-dressing.ts): built and downloaded only once
    // the camera nears the island, 4.6 km from the spawn.
    if (layout.lands.includes(ISLA_LARGA)) {
      const view = new IslaDressingView(
        { asphalt: kit.material('asphalt'), sidewalk: kit.material('sidewalk'), concrete: kit.material('concrete'), sand: kit.material('sand'), stucco: kit.material('stucco'), deck: kit.material('deck') },
        haveAssets ? assets : null,
        profile.tier,
        () => kit.wake('deck'),
      );
      islaDressingView = view;
      world.scene.add(view.group);
      disposers.push(() => view.dispose());
    }
    // The Strip's beach (shared world/strip-dressing.ts): lifeguard towers, umbrella sets, dune planting, palms, seats.
    if (layout.lands.includes(STRIP_BEACH)) {
      const view = new IslaDressingView(
        { asphalt: kit.material('asphalt'), sidewalk: kit.material('sidewalk'), concrete: kit.material('concrete'), sand: kit.material('sand'), stucco: kit.material('stucco'), deck: kit.material('deck') },
        haveAssets ? assets : null,
        profile.tier,
        () => kit.wake('deck'),
        { name: 'strip-dressing', plan: stripDressing, box: { west: STRIP_X.dune - 4, east: STRIP_X.sea, north: STRIP_NORTH, south: STRIP_SOUTH }, town: false },
      );
      stripDressingView = view;
      world.scene.add(view.group);
      disposers.push(() => view.dispose());
    }
    props = new StreetProps(kit, layout, profile, farRegion);
    world.scene.add(props.group);
    signs = new Signs(signPoses(layout));
    world.scene.add(signs.group);
    // A destructible building's sign comes down while it is damaged and goes back up with its rebuild.
    const signed = signs;
    // A tower's sign is up at its roof: it goes with the roof or the top floor's walls, not with a hole lower down.
    const signHeld = (b: (typeof sim.destruction.buildings)[number]): boolean => {
      if (!b.plan.tower) return sim.destruction.downIn(b) === 0;
      for (let id = b.first; id < b.first + b.count; id++) {
        const c = sim.destruction.chunks[id]!;
        if ((c.kind === 'roof' || (c.kind === 'wall' && c.storey === b.plan.storeys.floors)) && !sim.destruction.isAlive(id)) return false;
      }
      return true;
    };
    // The shops' real props (barber chairs, tills), near the camera only.
    if (VenueProps.available(assets)) {
      venueProps = new VenueProps(assets, sim.destruction.buildings, INTERIOR_RANGE[profile.tier], profile.tier === 'low' ? 1 : 0, VenueProps.models(assets, profile.tier), sim.destruction.chunks, (id) => sim.destruction.isAlive(id));
      world.scene.add(venueProps.group);
    }
    const shopProps = venueProps;
    // The houses' hipped tile roofs: off while a house is damaged (its roof or walls down), back on with the rebuild.
    const roofs = new HouseRoofs(layout.buildings.filter((b) => b.kind === 'house'), haveAssets ? assets : null, profile.tier !== 'low');
    houseRoofs = roofs;
    world.scene.add(roofs.group);
    disposers.push(() => roofs.dispose());
    destructionView.addSkin({ refresh: () => { for (const b of sim.destruction.buildings) if (b.footprint.kind === 'house') roofs.setHeld(b.id, sim.destruction.downIn(b) === 0); } });
    destructionView.addSkin({ refresh: () => { for (const b of sim.destruction.buildings) { signed.setHidden(b.id, !signHeld(b)); shopProps?.setHidden(b.id, !b.plan.tower && sim.destruction.downIn(b) > 0); } shopProps?.refresh(); } });
    resortLights = new ResortLights();
    world.scene.add(resortLights.group);
    resortTower = new ResortTower();
    world.scene.add(resortTower.group);
    void props.addPalms(assets, layout).catch((e: unknown) => console.warn('palms failed to load', e));
    if (hasBase(layout)) {
      // The military island (every room has it).
      const view = new BaseView(kit, assets, profile.propShadows, profile.fenceDetailRange, profile.baseDetailRange);
      baseView = view;
      world.scene.add(view.group);
      // The watchtowers and guard booth are sourced models of over a hundred parts each: from the bay, a few pixels.
      smallCull.addRange(view.group, DETAIL.baseModels, (m) => /^base-(watchtower|guard-booth)$/.test(m.name));
      // Its windows are shot out like any others (shared world/base-glass.ts).
      glassView.attach(view.group);
      disposers.push(() => glassView.detach(view.group));
      // Its models download as the camera comes near (view.approach, each frame).
      disposers.push(() => view.dispose());
    }
    if (hasAirport(layout)) {
      // The airport island's terminal, tower, hangars and apron (its aircraft and vehicles download as the camera comes near).
      const view = new AirportView(kit, assets, profile.propShadows, profile.baseDetailRange);
      airportView = view;
      world.scene.add(view.group);
      disposers.push(() => {
        view.dispose();
        airportView = null;
      });
    }
    disposers.push(() => streamer?.dispose(), () => streets.dispose(), () => docks.dispose(), () => props?.dispose(), () => signs?.dispose(), () => venueProps?.dispose(), () => resortLights?.dispose(), () => resortTower?.dispose(), () => kit.dispose());
  } else {
    const block = buildBlockGreybox(layout);
    world.scene.add(block.group);
    disposers.push(() => block.dispose());
  }
  const fuelView = new FuelView(profile.tier !== 'low');
  world.scene.add(fuelView.group);
  disposers.push(() => fuelView.dispose());
  // The East Quay rental shack on the jetty head (shared world/rental-shack.ts), where the layout has the head.
  const rentalShack = layout.lands.some((l) => l.name === 'East Quay jetty head') ? new RentalShackView(profile.tier !== 'low') : null;
  if (rentalShack) {
    world.scene.add(rentalShack.group);
    disposers.push(() => rentalShack.dispose());
  }
  // The East Quay high-dive, and its climb and jump prompt.
  const tunnelView = hasTunnel(layout.lands) ? new TunnelView(profile.tier !== 'low', profile.drawDistance, kit?.material('asphalt')) : null;
  // The camp under the highway on Cayo Pilar (shared world/pilar-camp.ts); its abandoned cars download once it is near.
  const campView = layout.lands.some((l) => l.name === CAYO_PILAR_NAME) ? new PilarCampView(profile.drawDistance) : null;
  if (campView) {
    world.scene.add(campView.group);
    disposers.push(() => campView.dispose());
    campView.onNear = () => {
      if (haveAssets) void campView.addCars(assets, stylesFor(profile.carStyles), profile.carLod).catch((e: unknown) => console.warn('camp cars failed to load', e));
    };
  }
  // Fort Boomer on Cayo Pilar's headland (shared world/fort-boomer.ts), where the layout has its moat.
  const fortView = layout.lands.some((l) => l.basin === FORT_MOAT) ? new FortView(profile.tier !== 'low', profile.drawDistance, profile.furnitureRange) : null;
  if (fortView) {
    world.scene.add(fortView.group);
    disposers.push(() => fortView.dispose());
  }
  if (tunnelView) {
    world.scene.add(tunnelView.group);
    disposers.push(() => tunnelView.dispose());
  }
  const diveView = new DiveView(profile.tier !== 'low', profile.drawDistance);
  world.scene.add(diveView.group);
  disposers.push(() => diveView.dispose());
  const divePromptLine = new PromptLine();
  disposers.push(() => divePromptLine.dispose());
  const forecourt = new CasinoForecourtView(profile.tier !== 'low', haveAssets ? assets : null, profile.tier === 'high' ? 0 : 1);
  world.scene.add(forecourt.group);
  smallCull.addRange(forecourt.group, DETAIL.foliage, isPlanting);
  // The fountains' water is unculled (it moves): drawn from anywhere, Miami included (#1577).
  const fountain = forecourt.group.getObjectByName('palma-fountain');
  if (fountain) smallCull.addRange(fountain, DETAIL.fountains);
  disposers.push(() => forecourt.dispose());
  const clubLucero = new ClubLuceroView(profile.tier !== 'low');
  world.scene.add(clubLucero.group);
  // Every window in the world breaks but the casino's: the club's front glass is shot out like the kit's.
  glassView.attach(clubLucero.group);
  disposers.push(() => { glassView.detach(clubLucero.group); clubLucero.dispose(); });
  // Caffè Lanterna on Lantern Point (shared world/lantern-cafe.ts), where the layout has it.
  const lanternCafe = layout.buildings.some((b) => b.id === CAFE.id && b.open) ? new LanternCafeView(profile.tier !== 'low', haveAssets ? assets : null, profile.tier === 'high' ? 0 : 1, sim.destruction) : null;
  if (lanternCafe) {
    world.scene.add(lanternCafe.group);
    smallCull.addRange(lanternCafe.group, DETAIL.plants, isPlanting);
    glassView.attach(lanternCafe.group);
    const skin = { refresh: () => lanternCafe.refresh() };
    destructionView.addSkin(skin);
    disposers.push(() => { destructionView.removeSkin(skin); glassView.detach(lanternCafe.group); lanternCafe.dispose(); });
  }
  // Inside the club (where the layout has it walk-in): the room, its dancers and patrons, built as you come near.
  const clubInterior = layout.buildings.some((b) => b.id === LUCERO.id && b.open)
    ? new ClubInteriorView(haveAssets ? assets : null, { lights: profile.tier === 'low' ? 0 : 3, textureSize: profile.kitTextureSize, environment: { load: () => interiorLight.load('music-hall'), intensity: profile.tier === 'low' ? CLUB_ENV_LOW : CLUB_ENV } })
    : null;
  if (clubInterior) {
    world.scene.add(clubInterior.group);
    disposers.push(() => clubInterior.dispose());
  }
  /** The camera is in the club: the outside light is off, the room lights itself, and the far plane comes in. */
  let inClub = false;
  const garden = new CasinoGardenView(profile.tier !== 'low', haveAssets ? assets : null, profile.tier === 'high' ? 0 : 1);
  world.scene.add(garden.group);
  smallCull.addRange(garden.group, DETAIL.foliage, isPlanting);
  const gardenFountain = garden.group.getObjectByName('palma-garden-fountain');
  if (gardenFountain) smallCull.addRange(gardenFountain, DETAIL.fountains);
  disposers.push(() => garden.dispose());
  const terrace = new CasinoTerraceView(layout.lands, { shadows: profile.tier !== 'low', textureSize: profile.kitTextureSize, models: profile.tier !== 'low', lean: profile.tier === 'low', shimmer: profile.water.refraction }, haveAssets ? assets : null, profile.tier === 'high' ? 0 : 1);
  world.scene.add(terrace.group);
  // The terrace's furniture (bar, cabanas, loungers, daybeds) is a few pixels from across the bay: Lantern Point drew it
  // from 500 m (23k triangles, 7 draws on Low). Its paving and seawall stay.
  smallCull.addRange(terrace.group, DETAIL.terraceFurniture, (m) => m.parent?.name === 'palma-terrace:solids');
  disposers.push(() => terrace.dispose());
  const estateGrounds = new EstateGroundsView(profile.tier !== 'low');
  world.scene.add(estateGrounds.group);
  disposers.push(() => estateGrounds.dispose());
  // Lantern Park and the Sunset Overlook, where the layout has Lantern Point.
  const lanternPark = layout.lands.some((l) => l.name === LANTERN_POINT.name)
    ? new LanternParkView(
        kit ? { grass: kit.material('grass'), paving: kit.material('sidewalk'), stucco: kit.material('stucco'), deck: kit.material('deck') } : null,
        profile.tier !== 'low',
        haveAssets ? assets : null,
        profile.tier === 'high' ? 0 : 1,
        kit ? () => kit.wake('deck') : null,
        profile.tier === 'low',
      )
    : null;
  if (lanternPark) {
    world.scene.add(lanternPark.group);
    smallCull.addRange(lanternPark.group, DETAIL.plants, isPlanting);
    // The overlook's glass balustrade breaks like any other glass.
    glassView.attach(lanternPark.group);
    disposers.push(() => { glassView.detach(lanternPark.group); lanternPark.dispose(); });
  }
  // Lantern Point's walk-in mansions: the architecture where they stand, interiors built as you come near.
  const housesHere = housesIn(layout.buildings);
  const estateHouses = new EstateHousesView(
    ESTATES.filter((e) => housesHere.includes(e.house) && e.id !== 'palazzo'),
    kit,
    haveAssets ? assets : null,
    { drawDistance: profile.drawDistance, lights: profile.tier === 'low' ? 1 : 2, shadows: profile.tier !== 'low', tier: profile.tier, destruction: sim.destruction },
  );
  world.scene.add(estateHouses.group);
  // Interiors and loose seats are range-culled on Low only: Medium and High draw rooms whole through the windows.
  // Casa Luma is glass from floor to ceiling: its rooms keep the full range from the street (each piece culled on its own).
  if (profile.tier === 'low') smallCull.addRange(estateHouses.group, DETAIL.glassInteriors, isInterior);
  glassView.attach(estateHouses.group);
  disposers.push(() => { glassView.detach(estateHouses.group); estateHouses.dispose(); });
  {
    const skin = { refresh: () => estateHouses.refresh() };
    destructionView.addSkin(skin);
    disposers.push(() => destructionView.removeSkin(skin));
  }
  // Palazzo Mare, the house and its grounds, drawn by its own view.
  const palazzoEstate = ESTATES.find((e) => e.id === 'palazzo' && housesHere.includes(e.house));
  const palazzo = palazzoEstate
    ? new PalazzoMareView(palazzoEstate, haveAssets ? assets : null, kit ? kit.shadowCasterMaterial : null, {
        drawDistance: profile.drawDistance,
        lights: profile.tier === 'low' ? 1 : profile.tier === 'medium' ? 2 : 3,
        shadows: profile.tier !== 'low',
        balusters: profile.tier !== 'low',
        textureSize: profile.tier === 'high' ? 1024 : 512,
        lod: profile.tier === 'high' ? 0 : 1,
        lean: profile.tier === 'low',
        destruction: sim.destruction,
      })
    : null;
  if (palazzo) {
    world.scene.add(palazzo.group);
    if (profile.tier === 'low') smallCull.addRange(palazzo.group, DETAIL.interiorsOutside, isInterior);
    glassView.attach(palazzo.group);
    disposers.push(() => { glassView.detach(palazzo.group); palazzo.dispose(); });
    // Mansions are destructible: the house hides its fallen chunks' triangles (and what stood on them).
    const skin = { refresh: () => palazzo.refresh() };
    destructionView.addSkin(skin);
    disposers.push(() => destructionView.removeSkin(skin));
  }
  // A mansion door whose glass is shot out draws its frame only (the door's pane is found at its middle).
  const doorGone = (d: HouseDoor): boolean => {
    const id = glassMap.paneAt(d.x, (d.bottom ?? 0) + d.height / 2, d.z);
    return id !== null && glassView.isBroken(id);
  };
  const refreshDoorGlass = (): void => {
    estateHouses.setDoorGlass(doorGone);
    palazzo?.setDoorGlass(doorGone);
  };
  // The mansions' street walls and hedges, which vehicles smash through (shared/breakable-walls.ts): drawn in each
  // house's own materials, inside its group so they cull with it.
  const wallBlocks = profile.tier === 'low' ? 48 : profile.tier === 'medium' ? 120 : 200;
  const wallViews: BreakableWallsView[] = [];
  const addWalls = (owner: string, parent: THREE.Group, look: WallLook): void => {
    if (!sim.walls.runs.some((r) => r.owner === owner)) return;
    const walls = new BreakableWallsView(sim.walls, owner, look, { shadows: profile.tier !== 'low', maxBlocks: wallBlocks, onBreak: (at, panels, force) => audio.masonryBreak(at, panels, force) });
    parent.add(walls.group);
    wallViews.push(walls);
    disposers.push(() => walls.dispose());
  };
  const casaView = estateHouses.casaLuma;
  // Casa Luma draws its boxwood hedges itself; the walls view tells it which panels are down.
  if (casaView) addWalls('casa', casaView.group, { material: (s) => casaView.wallMaterial(s), draws: (run) => casaView.drawsWall(run), setStanding: (run, i, up) => casaView.setWallStanding(run, i, up) });
  if (palazzo) addWalls('palazzo', palazzo.group, { material: (s) => palazzo.wallMaterial(s) });
  /** A break this client predicted stands this long (ticks, 1 s) before the server must have confirmed it. */
  const WALL_GRACE = TICK_HZ;
  let latestWalls: WallStateMessage | null = null;
  let wallRecheck = 0;
  const placeholder = new THREE.CapsuleGeometry(0.3, 1.2, 4, 8).translate(0, 0.9, 0);
  const placeholderMaterial = new THREE.MeshStandardNodeMaterial({ color: 0xc8b8a0, roughness: 0.7 });

  loading.step('characters');
  const anims = await animsReady;
  let diveAnims: Map<string, THREE.AnimationClip> | null = null;
  let diveAnimsRequested = false;
  let jumpAnims: Map<string, THREE.AnimationClip> | null = null;
  let strafeAnims: { clips: Map<string, THREE.AnimationClip>; info: Record<string, { duration: number; groundSpeed: number }> } | null = null;
  let jumpAnimsRequested = false;
  let stanceAnims: { clips: Map<string, THREE.AnimationClip>; info: Record<string, { duration: number; groundSpeed: number }> } | null = null;
  let stanceAnimsRequested = false;
  let ledgeAnims: Map<string, THREE.AnimationClip> | null = null;
  let ledgeAnimsRequested = false;
  let hoopsAnims: Map<string, THREE.AnimationClip> | null = null;
  let volleyAnims: Map<string, THREE.AnimationClip> | null = null;
  let volleyAnimsRequested = false;
  /** Tests: hold the local player in a volleyball move at a time (window.__game.holdVolleyPose), to photograph it. */
  let heldVolleyPose: VolleyPose | null = null;
  let seatAnims: Map<string, THREE.AnimationClip> | null = null;
  let seatAnimsRequested = false;
  /** Players drawn at the controls of a vehicle last frame, so they're stood up again when they get out. */
  const seatedLast = new Set<number>();
  const seatMatrix = new THREE.Matrix4();
  const gunnerTurn = new THREE.Matrix4();
  const Y_UP = new THREE.Vector3(0, 1, 0);
  /** A door gunner's camera rides this far over their gun's pintle (m). */
  const GUNNER_EYE = 0.42;
  const GUNNER_SHOULDER = 0.3;
  /** At a Turtle Rocks battery gun the camera's point rides this far over its trunnions (m). */
  const COASTAL_EYE = 0.55;
  /** The door-gun seat we sat in last frame: a new one turns the view out of its door. */
  let gunnedSeat: number | undefined;
  /** The cabin a door gunner's camera stays in (Black Hawk frame, m): under the roof, short of the far wall. */
  const GUNNER_CABIN = { min: { x: -1.05, y: 0.9, z: -4.5 }, max: { x: 1.05, y: 2.32, z: 0.5 } };
  const gunnerOffset = new THREE.Vector3();
  const gunnerFrom = new THREE.Vector3();
  const gunnerOrigin = new THREE.Vector3();
  const gunPoint = new THREE.Vector3();
  let hoopsAnimsRequested = false;
  /** Seconds since the first snapshot drew, for fetching late clip sets. */
  let playSeconds = 0;
  /** Once the player has been in the water, the seawall stops telling them how to get in. */
  let beenInWater = false;
  const locomotion = new Map<number, Locomotion>();

  /** Avatars by player id. Built from the scanned model when the asset build exists, otherwise a dev-only capsule. */
  const avatars = new Map<number, THREE.Object3D>();
  /** Player bodies dropped and released so far (tests). */
  let avatarsReleased = 0;
  /** Drawn headings, eased so a body turning to the aim (or back) never snaps round in one frame. */
  const bodyTurn = new BodyTurn();
  const swimPitch = new SwimPitch();
  /** Tip a swimmer's body toward where it is going up or down (the swim clips are flat), about its centre; level otherwise. */
  const tipSwimmer = (id: number, avatar: THREE.Object3D, dt: number, swimming: boolean): void => {
    const pitch = swimPitch.update(id, dt, avatar.position.x, avatar.position.y, avatar.position.z, swimming, swimming ? (poolSurfaceAt(avatar.position.x, avatar.position.z) !== undefined ? poolFloorAt(avatar.position.x, avatar.position.z) : swimFloor(layout.lands, avatar.position.x, avatar.position.z)) : -Infinity);
    avatar.rotation.order = 'YXZ';
    avatar.rotation.x = -pitch; // the body faces local -Z, so nose-down is a turn the other way about X
  };
  // Guns in hand. The muzzle-flash light costs a light in every lit shader, so Low goes without it.
  const weapons = new Weapons({ light: profile.tier !== 'low', shadows: profile.tier !== 'low' });
  if (weapons.light) world.scene.add(weapons.light);
  if (haveAssets && assets.has(CARBINE_MODEL)) void Promise.all([assets.instantiate(CARBINE_MODEL), assets.has(CARBINE_SIGHT_MODEL) ? assets.instantiate(CARBINE_SIGHT_MODEL) : Promise.resolve(undefined)]).then(([m, sight]) => weapons.setCarbine(m, sight)).catch((e: unknown) => console.warn('carbine failed to load', e));
  // The shotgun, launcher, flamethrower and sniper rifle download the first time anyone in view holds one (the stand-in
  // shows meanwhile), not in the first download.
  const lateGuns = new Map<number, () => void>();
  const lateGun = (weapon: number, id: string, set: (m: THREE.Object3D) => void, name: string): void => {
    if (!(haveAssets && assets.has(id))) return;
    let asked = false;
    lateGuns.set(weapon, () => {
      if (asked) return;
      asked = true;
      void assets.instantiate(id).then(set).catch((e: unknown) => console.warn(`${name} failed to load`, e));
    });
  };
  lateGun(Weapon.Shotgun, SHOTGUN_MODEL, (m) => weapons.setShotgun(m), 'shotgun');
  lateGun(Weapon.Launcher, LAUNCHER_MODEL, (m) => weapons.setLauncher(m), 'rocket launcher');
  lateGun(Weapon.Rifle, SNIPER_MODEL, (m) => weapons.setSniper(m), 'sniper rifle');
  lateGun(Weapon.Flamethrower, FLAMETHROWER_MODEL, (m) => weapons.setFlamethrower(m), 'flamethrower');
  lateGun(Weapon.Smg, SMG_MODEL, (m) => weapons.setFlatGun(Weapon.Smg, m), 'SMG');
  lateGun(Weapon.Lmg, LMG_MODEL, (m) => weapons.setFlatGun(Weapon.Lmg, m), 'LMG');
  weapons.onWant = (weapon) => lateGuns.get(weapon)?.();
  // The Stinger is only found on the military base, so it downloads once the camera comes near the base (nearBase).
  let stingerAsked = !(haveAssets && hasBase(layout) && assets.has(STINGER_MODEL));
  const approachStinger = (x: number, z: number): void => {
    if (stingerAsked || !nearBase(x, z)) return;
    stingerAsked = true;
    void assets.instantiate(STINGER_MODEL).then((m) => weapons.setStinger(m)).catch((e: unknown) => console.warn('stinger failed to load', e));
  };
  const muzzle = new THREE.Vector3();
  const pickupsView = new PickupsView(weapons);
  world.scene.add(pickupsView.group);
  pickupsView.onSplash = (x, z) => fx.waterImpact(x, z, 3, 4);
  const zombieShop = new ZombieShopView(weapons, (w) => lateGuns.get(w)?.());
  world.scene.add(zombieShop.group);
  // Treasure on the East Quay reef.
  const treasureView = new TreasureView();
  world.scene.add(treasureView.group);
  disposers.push(() => treasureView.dispose());
  // Dive lights (Blackwater Caves, and deep anywhere): straight in the scene, so the light pool always meets them.
  const diveLights = new DiveLights();
  world.scene.add(diveLights.group);
  disposers.push(() => {
    diveLights.group.removeFromParent();
    diveLights.dispose();
  });
  // The smuggling run: the drop plane, the packages and the buyer's boat (the latest Smuggle message, posed each frame).
  const smuggleView = new SmuggleView(haveAssets ? assets : null, layout.lands, profile.tier === 'high' ? 0 : 1);
  world.scene.add(smuggleView.group);
  disposers.push(() => smuggleView.dispose());
  /** When the buyer last told us he won't deal (s, the frame clock), so the line doesn't repeat every frame. */
  let smuggleRefusedAt = -Infinity;
  /** Where the buyer was put as our waypoint, so we clear only our own. */
  let smuggleWaypoint = false;
  // Players' dyed outfits and hair (shared by everyone in the same colours).
  disposers.push(() => {
    disposeDyes();
    disposeAccessories();
  });
  /** Where a melee sound plays: someone's drawn position, else their snapshot one. */
  /** A body's ragdoll key: pedestrians, officers and the infected are drawn as 'n<id>', dogs as 'd<id>', players as 'p<id>'. */
  const bodyKey = (id: number, snap: { peds: readonly PedSnapshot[] }): string => (isDogId(id) ? `d${id}` : snap.peds.some((p) => p.id === id) ? `n${id}` : `p${id}`);
  const whereIs = (id: number, snap: { players: readonly PlayerSnapshot[]; peds: readonly PedSnapshot[]; vehicles: readonly VehicleSnapshot[] }, vehicle = false): { x: number; y: number; z: number } | null => {
    if (vehicle) return snap.vehicles.find((v) => v.id === id) ?? null;
    const avatar = avatars.get(id);
    if (avatar) return { x: avatar.position.x, y: avatar.position.y + 1.1, z: avatar.position.z };
    if (isDogId(id)) {
      const d = (snap as { dogs?: readonly DogSnapshot[] }).dogs?.find((o) => o.id === id);
      return d ? { x: d.x, y: d.y + 0.45, z: d.z } : null;
    }
    const p = snap.players.find((o) => o.id === id) ?? snap.peds.find((o) => o.id === id);
    return p ? { x: p.x, y: p.y + 1.1, z: p.z } : null;
  };
  /** Where a player's tracer starts: their gun's muzzle once it is posed, else the old shoulder point. */
  const tracerFrom = (id: number, fallback: [number, number, number]): [number, number, number] => (weapons.muzzle(id, muzzle) ? [muzzle.x, muzzle.y, muzzle.z] : fallback);
  /** Players' looks as the server last sent them (character customization); ours is `myLook` until it echoes back. */
  const looks = new RemoteLooks();
  /** The look each avatar was built (or is being built) in, as hex, so only a changed look rebuilds a body. */
  const builtBody = new Map<number, string>();
  /** The kill cam draws our own body as a stand-in under this id (the real one is dead where it fell): it wears our look. */
  const killGhostId = (): number => 100_000 + playerId;
  const lookOf = (id: number): Look => looks.get(id) ?? (id === playerId || id === killGhostId() ? myLook : DEFAULT_LOOK);
  /** The male clip set, fetched the first time anyone plays a male body. */
  let maleAnims: Promise<Awaited<typeof animsReady>> | null = null;
  const gaitsOf = (set: Awaited<typeof animsReady>): Record<(typeof GAITS)[number], { duration: number; groundSpeed: number }> | null =>
    set && GAITS.every((g) => set.info[g]) && set.clips.has('idle') ? (set.info as Record<(typeof GAITS)[number], { duration: number; groundSpeed: number }>) : null;
  /** A player's body from their look: the model and its sex's clip set, swapped in once both are loaded (the old body stays until then). */
  const buildBody = (id: number, holder: THREE.Object3D): void => {
    const look = lookOf(id);
    builtBody.set(id, lookToHex(look));
    let body = castMember(id)?.body ?? bodyOf(look);
    if (!assets.has(body.model)) body = bodyOf(DEFAULT_LOOK);
    const clips = body.sex === 'male' ? (maleAnims ??= assets.clipSet(clipsOf(body)).catch(() => null)) : Promise.resolve(anims);
    void Promise.all([assets.instantiate(body.model, profile.tier === 'low' ? 2 : 0), clips]).then(([model, set]) => {
      // Gone, or another look asked for since: this body is not wanted.
      if (avatars.get(id) !== holder || builtBody.get(id) !== lookToHex(look)) {
        releaseClone(model);
        return;
      }
      dyeBody(model, look);
      dressBody(model, look);
      castCharacterShadows(model, profile.cardShadows);
      const old = holder.userData.body as THREE.Object3D | undefined;
      if (old) {
        // Everything posed from the old body's bones lets go of them.
        holder.remove(old);
        locomotion.get(id)?.dispose();
        locomotion.delete(id);
        weapons.remove(id);
        scubaView.remove(id);
        scooterView.remove(id);
        chuteView.remove(id);
        wetness.remove(id);
        releaseClone(old);
      }
      holder.add(model);
      holder.userData.body = model;
      model.userData.modelId = body.model;
      const gaits = gaitsOf(set);
      if (set && gaits) {
        const loco = new Locomotion(model, set.clips, gaits);
        // The rest of the clip sets are the female ones for now: the rig's bones share their axes, so they play on a
        // male body too (proper male sets come with C5).
        if (diveAnims) loco.addDiveClips(diveAnims);
        if (jumpAnims) loco.addJumpClips(jumpAnims);
        if (hoopsAnims) loco.addHoopsClips(hoopsAnims);
        if (volleyAnims) loco.addVolleyClips(volleyAnims);
        if (partyAnims) loco.addPartyClips(partyAnims);
        if (kickAnims) loco.addKickClips(kickAnims);
        if (strafeAnims) loco.addStrafeClips(strafeAnims.clips, strafeAnims.info);
        if (stanceAnims) loco.addStanceClips(stanceAnims.clips, stanceAnims.info);
        if (ledgeAnims) loco.addLedgeClips(ledgeAnims);
        if (seatAnims) loco.addSeatClips(seatAnims);
        loco.upperBodyPunches = true; // players throw punches on the move
        locomotion.set(id, loco);
      }
    }).catch((e: unknown) => console.warn('player body failed to load', e));
  };
  const avatarFor = (id: number): THREE.Object3D => {
    let avatar = avatars.get(id);
    if (avatar) return avatar;
    avatar = new THREE.Group();
    avatar.name = id === playerId ? 'player' : 'remote-player';
    // Players' bodies (and what they carry or wear, like the jet wing) build their shaders at once when first drawn:
    // queued behind the street, a body vanished for seconds when it changed pose or came into view.
    shaderBuilds.urgent(avatar);
    avatars.set(id, avatar);
    world.scene.add(avatar);
    const holder = avatar;
    if (haveAssets && assets.has(PLAYER_MODEL)) {
      buildBody(id, holder);
    } else {
      const capsule = new THREE.Mesh(placeholder, placeholderMaterial);
      capsule.castShadow = true;
      holder.add(capsule);
    }
    return holder;
  };
  /** A look arrived: rebuild the body of anyone drawn whose body changed. */
  const applyLooks = (entries: readonly { id: number; look: Look }[]): void => {
    for (const { id, look } of entries) {
      const next = normalizeLook(look);
      looks.set(id, next);
      if (id === playerId) myLook = next;
      const avatar = avatars.get(id);
      if (avatar && haveAssets && assets.has(PLAYER_MODEL) && builtBody.get(id) !== lookToHex(next)) buildBody(id, avatar);
    }
  };
  const removeAvatar = (id: number): void => {
    const avatar = avatars.get(id);
    if (!avatar) return;
    bodyTurn.forget(id);
    swimPitch.forget(id);
    world.scene.remove(avatar);
    avatars.delete(id);
    builtBody.delete(id);
    // Not their look (remote-looks.ts): it goes when they leave the room.
    locomotion.get(id)?.dispose();
    locomotion.delete(id);
    weapons.remove(id);
    scubaView.remove(id);
    scooterView.remove(id);
    jetpackView.remove(id);
    jetPose.remove(id);
    chuteView.remove(id);
    wingsuitView.remove(id);
    jetWingView.remove(id);
    jetFlyers.delete(id);
    jetSmokeAt.delete(id);
    wetness.remove(id);
    // The rig is a clone of the shared player model: without this the renderer kept every player who ever left (and
    // our own old body after a frozen page came back as a new player), skeleton and all.
    releaseClone(avatar);
    avatarsReleased++;
  };

  /**
   * Every car (traffic and parked), one instanced fleet per body style (car-styles.ts): a handful of draws each, and
   * only the styles in view are drawn. fleets[0] is the scanned supercar (the layout's own car and the police); until a
   * style's model loads its cars ride in that fleet (a dev box until even that loads).
   */
  const fleets = stylesFor(profile.carStyles).map((style) => new CarFleet(48, placeholderMaterial, style, profile.tier !== 'low', profile.tier === 'low', profile.tier !== 'low', profile.tier === 'low'));
  for (const fleet of fleets) fleet.isDrawn = (mesh) => shaderBuilds.drawn(mesh);
  const fleet = fleets[0]!;
  /** The patrol sedan's fleet (after the traffic styles): police cruisers ride in it, and the light bar sits on its roof. */
  const policeFleet = fleets[policeFleetIndex(profile.carStyles)]!;
  for (const f of fleets) world.scene.add(f.group);
  // Cars on a beach's slope lean with it (the shared ground the simulation drives them on).
  // Up a bridge's ramps they pitch with its grade.
  const decks = bridgesOf(layout.lands);
  // On a viaduct (the highway and its ramps) the road at the car's own height.
  const carGroundTilt = (x: number, z: number, yaw: number, y?: number) => {
    const deck = sim.physics.viaductUnder(x, z, y ?? Infinity);
    if (deck) return viaductTilt(deck, yaw);
    return bridgeSurface(decks, x, z) !== undefined ? roadTilt(decks, x, z, yaw, sim.physics.bridgeAngles) : carTilt(layout.lands, x, z, yaw, CHEETAH.halfLength, CHEETAH.halfWidth);
  };
  for (const f of fleets) f.ground = carGroundTilt;
  const airTilt = new AirTilt(carGroundTilt);
  const fleetCars = fleets.map(() => [] as CarPose[]);
  /** Boats, their wakes and bow waves. */
  const marine = new Marine(
    haveAssets ? assets : null,
    // The cruiser's LOD0 is 187k triangles; LOD1 (75k) is plenty on High, LOD2 (58k) elsewhere.
    profile.tier === 'high' ? 1 : 2,
    placeholderMaterial,
    (x, z) => onLandOrWall(layout.lands, x, z),
    profile.propShadows,
    // Past this the cruiser draws its sloppy far LOD (28k triangles): moored across the marina, ~57k each on Low.
    profile.tier === 'low' ? 35 : profile.tier === 'medium' ? 70 : 110,
  );
  world.scene.add(marine.group);
  // The water's cut-out under a hull waits until the hull has really drawn (its shaders build in the background).
  marine.isDrawn = (mesh) => shaderBuilds.drawn(mesh);
  marine.drawDistance = profile.drawDistance;
  // A hull's near model is fetched once a boat of its kind is in view (the far one stands in till then).
  const boatSight = new THREE.Frustum();
  const boatSightMatrix = new THREE.Matrix4();
  const boatSightSphere = new THREE.Sphere();
  marine.inSight = (x, z, radius) => boatSight.intersectsSphere(boatSightSphere.set(boatSightSphere.center.set(x, WATER_LEVEL, z), radius));
  marine.bigLodFloor = profile.tier === 'low' ? 1 : 0;
  /** The destroyer's helm readout (the HUD's line where a car's fuel is): seabed probes under her length, a few a frame while at her helm. */
  const helmView = (v: VehicleState): HelmView => ({ notch: telegraphNotch(v), speed: v.speed, rudder: v.steer, keel: WATER_LEVEL - DESTROYER_KEEL - destroyerFloor(layout.lands, v.x, v.z, v.yaw, DESTROYER_BEAM / 2, DESTROYER_LENGTH / 2) });
  /** The destroyer on the horizon: her silhouette past the far plane, wherever her model isn't drawn. */
  const warshipProxy = new WarshipProxy();
  world.scene.add(warshipProxy.group);
  farLayers.add(warshipProxy.group);
  disposers.push(() => {
    farLayers.remove(warshipProxy.group);
    warshipProxy.dispose();
  });
  // Wrecks come to rest on the same seabed the shelf and the diver's floor use.
  marine.seabed = (x, z) => seabedY(layout.lands, x, z);
  marine.bubbles = (x, y, z, n, width) => fx.bubbles(x, y, z, n, width);
  marine.onSpray = (e, dt) => fx.jetSpray(e, dt);
  marine.onFanWash = (e, dt) => {
    fx.fanWash(e, dt);
    // Over the sawgrass prairie she throws spray off her chines and blows chaff astern.
    if (gladeZoneAt(e.x, e.z) === GladeZone.Sawgrass) fx.marshSpray(e, dt);
  };
  marine.onLanding = (e) => {
    fx.hullLanding(e);
  };
  // Hulls and wakes ride the swell the water draws (it only lifts the surface on tiers with a grid, and barely on the
  // marsh's calm water). Its clock is the renderer's node time, the same one the water shader animates on.
  if (bay && profile.water.grid > 0) {
    const nodes = (renderer as unknown as { _nodes?: { nodeFrame?: { time: number } } })._nodes;
    marine.surface = (x, z) => heightAt(x, z, nodes?.nodeFrame?.time ?? 0) * (bay?.heaveShare(x, z) ?? 1);
  }
  // Under the surface: a seabed with caustics, and fog that closes in when the camera dives.
  const underwater = new Underwater(layout.lands, underwaterQuality(profile.tier, profile.water.refraction), haveAssets ? assets : null);
  world.scene.add(underwater.group);
  world.scene.fog = underwater.fog;
  // Everything growing or living on the seabed, under one group: hidden while the camera is inside the Mudshark Tunnel,
  // whose roof lies on the seabed (sea grass and critters planted round it would show through the ceiling).
  const seabedGroup = new THREE.Group();
  seabedGroup.name = 'seabed life';
  disposers.push(() => seabedGroup.removeFromParent());
  world.scene.add(seabedGroup);
  // The reefs (coral heads, sea fans, sponges, the wreck) and the sea grass meadows: drawn only under water or low over it.
  const reefs = new ReefView(haveAssets ? assets : null, layout.lands, reefQuality(profile.tier, profile.water.refraction));
  seabedGroup.add(reefs.group);
  const seagrass = new Seagrass(layout.lands, grassQuality(profile.tier, profile.water.refraction));
  seabedGroup.add(seagrass.group);
  // Sea fans, rods and sponges on the rock outcrops across the open floor between the reefs, and along the reef wall's ledges.
  const outcropLife = new SeabedGrowth([...seabedOutcrops(layout.lands).growth, ...wallGrowth(), ...archGrowth(), ...debrisGrowth(layout.lands)], growthQuality(profile.tier, profile.water.refraction));
  seabedGroup.add(outcropLife.group);
  // The anemone and sponge gardens along the swims out to the dive sites.
  const gardens = new GardensView(layout.lands, haveAssets ? assets : null, gardensQuality(profile.tier));
  seabedGroup.add(gardens.group);
  // The big shipwreck on the deep floor north of Lantern Point (built and loaded only once the camera nears it).
  const shipwreck = new ShipwreckView(haveAssets ? assets : null, wreckQuality(profile.tier, profile.water.refraction), profile.tier);
  seabedGroup.add(shipwreck.group);
  const reefLife = new AmbientFish(layout.lands, profile.tier === 'low' ? 0.5 : 1, profile.tier === 'low' ? 30 : 45, wreckSchools());
  seabedGroup.add(reefLife.group);
  // Crabs, lobsters, hermit crabs, stars, urchins, sea cucumbers and loggerhead turtles on and round the wreck and the reefs.
  const seabedLife = new SeabedLife(haveAssets ? assets : null, layout.lands, critterQuality(profile.tier, profile.water.refraction));
  seabedGroup.add(seabedLife.group);
  const morays = new MorayView(layout.lands, morayQuality(profile.tier, profile.water.refraction));
  seabedGroup.add(morays.group);
  const octos = new OctopusView(layout.lands, octoQuality(profile.tier, profile.water.refraction));
  seabedGroup.add(octos.group);
  const groupers = new GoliathView(layout.lands, goliathQuality(profile.tier, profile.water.refraction));
  seabedGroup.add(groupers.group);
  // Giant mantas, spotted eagle rays and southern stingrays (built in code, nothing to download).
  const seaRays = new SeaRays(layout.lands, rayQuality(profile.tier, profile.water.refraction));
  seabedGroup.add(seaRays.group);
  // Moon jelly blooms and sea nettles (built in code, nothing to download).
  const seaJellies = new SeaJellies(layout.lands, jellyQuality(profile.tier, profile.water.refraction));
  seabedGroup.add(seaJellies.group);
  // The whale shark on its long circuit through the deep (drawn only when a diver is near it; the sculpted body downloads then).
  const whaleShark = new WhaleSharkView(whaleSharkRange(profile.tier), assets);
  seabedGroup.add(whaleShark.group);
  // Humpbacks, the sperm whale and the giant squid he fights about once an hour (shared/whales.ts, on the room's clock).
  const whales = new WhalesView(whaleQuality(profile.tier), assets);
  world.scene.add(whales.group);
  const wetness = new Wetness();
  const boatPoses: VehicleSnapshot[] = [];
  /** The boats as drawn: the snapshot's, with any screenshot override (debug.boatPose) on top. */
  const withBoatPose = (poses: VehicleSnapshot[]): VehicleSnapshot[] => (Object.keys(debug.boatPose).length ? poses.map((b) => (debug.boatPose[b.id] ? { ...b, ...debug.boatPose[b.id] } : b)) : poses);
  /** The military aircraft drawn this frame (ours where prediction puts it). */
  const aircraftPoses: AircraftPose[] = [];
  /** The docks' boarding ladders, and the one a person climbing out of the water is going up (they're drawn climbing it, not swimming). */
  const ladders = dockLadders(layout.lands);
  const onDockLadder = (p: { x: number; z: number; mode?: number }): DockLadder | null => (p.mode === MoveMode.Climb ? climbingLadder(p, ladders) : null);
  // Ladders up buildings' walls (shared world/building-ladders.ts): walking into one climbs it.
  const wallLadders = buildingLadders(layout.lands);
  const laddersView = wallLadders.length ? new BuildingLaddersView(wallLadders, profile.drawDistance) : null;
  if (laddersView) {
    world.scene.add(laddersView.group);
    disposers.push(() => laddersView.dispose());
  }
  /** The building ladder someone is climbing (a ledge move of LedgeKind.Ladder), the one nearest them. */
  const onWallLadder = (p: { x: number; z: number; mode?: number; side?: number }): BuildingLadder | null => {
    if (p.mode !== MoveMode.Ledge || p.side !== LedgeKind.Ladder) return null;
    let best: BuildingLadder | null = null;
    let bestD = 3;
    for (const l of wallLadders) {
      const d = Math.hypot(p.x - l.x, p.z - l.z);
      if (d < bestD) [best, bestD] = [l, d];
    }
    return best;
  };
  /** On a ladder (the high-dive's, or a dock's out of the water): both hands on it, so no gun. */
  const onLadder = (p: { x: number; z: number; mode?: number; side?: number }): boolean => (p.mode === MoveMode.Dive && (p.side ?? 0) === DivePhase.Climb) || !!onDockLadder(p);
  /** How far above its feet a person in the water is drawn: the swim clips put the waterline at the root. */
  const swimLift = (p: { x: number; z: number; y: number; mode?: number }): number => {
    if (!p.mode) return 0;
    if (p.mode === MoveMode.Swim) return SWIM_DRAFT;
    if (onDockLadder(p)) return 0;
    // Over the seawall: from the water's height at the bottom of the move to none on the promenade.
    return SWIM_DRAFT * Math.max(0, Math.min(1, p.y / SWIM_REST_Y));
  };
  const swimmingPose = (p: { x: number; z: number; y: number; mode?: number }): boolean => p.mode === MoveMode.Swim || (!!p.mode && p.y < SWIM_REST_Y * 0.5 && !onDockLadder(p));
  // Light bars on police cruisers; the nearest also throws real light, except on Low.
  const policeLights = new PoliceLights(16, (car, out) => fleet.bodyMatrix(car, out), profile.tier !== 'low', () => policeFleet.roof);
  world.scene.add(policeLights.group);
  // Headlights and tail lights after dark; a real headlight spot only on High (a light costs every lit shader).
  const carLights = new CarLights(profile.maxCars && Number.isFinite(profile.maxCars) ? profile.maxCars : 64, (car, out, level) => fleet.bodyMatrix(car, out, level), (car) => {
    const f = fleets[styleIndexFor(car.id, car.police, profile.carStyles)];
    return (f?.loaded ? f : fleet).extent;
  }, profile.tier === 'high', (car) => {
    const f = fleets[styleIndexFor(car.id, car.police, profile.carStyles)];
    return (f?.loaded ? f : fleet).headlamp;
  }, (car) => {
    const f = fleets[styleIndexFor(car.id, car.police, profile.carStyles)];
    return (f?.loaded ? f : fleet).tailLamp;
  }, profile.bloom);
  world.scene.add(carLights.group);
  // Patrol boats carry a bar on the cabin roof. No real light from these: two more point lights would change every shader.
  const boatLights = new PoliceLights(4, (boat, out) => marine.matrixOf(boat.id, out), false, () => marine.roof);
  world.scene.add(boatLights.group);
  // The Cheetah loads at once; each other style loads when its first car comes into the world, so a quiet street downloads fewer models.
  const fleetRequested = fleets.map(() => false);
  const loadFleet = (i: number): void => {
    const f = fleets[i]!;
    if (fleetRequested[i] || !haveAssets || !assets.has(f.style.model)) return;
    fleetRequested[i] = true;
    void assets.instantiate(f.style.model, profile.carLod).then((model) => f.setModel(model)).catch((e: unknown) => console.warn(`car ${f.style.id} failed to load`, e));
  };
  loadFleet(0);
  const carPoses: CarPose[] = [];
  /** Carjacks as drawn (door, driver and thief all run off it), the thieves this frame (with how far they've sat), and the blend into the seat. */
  const jackClock = new JackClock(JACK_TICKS * TICK_DT);
  /** The local driver's throttle pedal (-1..1) from the last input sent, for the engine's load. */
  let driveThrottle = 0;
  const jackers = new Map<number, number | null>();
  const entryBlend = new EntryBlend();
  const jackAt = new THREE.Vector3();
  /** Each drawn jack's progress last frame (to catch the throw), and the throws people tumble out with. */
  const jackWas = new Map<number, number>();
  const jackThrows = new JackThrows();
  const carView = new ViewShadowTest();
  /** Debug: draw no cars, drivers or people, so the perf check can count the rest of the world on its own. */
  let hideTraffic = false;
  /**
   * Debug: draw no people at all (walkers, drivers, boat crews) and free the drivers' spare bodies, so the
   * soak reads the heap with the same people in memory each time (each is a full skinned rig, about a megabyte).
   */
  let holdPeople = false;
  const carCentre = new THREE.Vector3();
  /** Pedestrians: only the nearest few are drawn, by tier (each is a skinned mesh and a mixer). */
  const pedLimit = profile.tier === 'low' ? 6 : profile.tier === 'high' ? 16 : 12;
  const pedRange = profile.tier === 'low' ? 50 : profile.tier === 'high' ? 90 : 70;
  /** People's LOD: Low draws the one with half-size textures (the same mesh as Medium's). */
  const personLod = profile.tier === 'high' ? 0 : profile.tier === 'low' ? 2 : 1;
  const pedCast = profile.tier === 'low' ? 5 : profile.tier === 'high' ? 25 : 10;
  // The Beach Club's party is drawn on top of the street's people: a phone draws the nearest few, without shadows.
  const partyLimit = profile.tier === 'low' ? 18 : profile.tier === 'high' ? 34 : 24;
  const pedView = new PedestrianView(haveAssets ? assets : null, placeholderMaterial, pedLimit, pedRange, pedCast, personLod, profile.offscreenCharacterShadows, partyLimit, profile.tier !== 'low', profile.cardShadows);
  pedView.venueLight = async () => ({ env: await interiorLight.load('music-hall'), intensity: profile.tier === 'low' ? CLUB_ENV_LOW : CLUB_ENV });
  pedView.infectedShadows = profile.tier !== 'low';
  // Passers-by dress for where they first appear: no sunglasses or hats under a roof, holiday colours by the sand.
  pedView.accessories = profile.tier !== 'low';
  pedView.setting = (x, z) => {
    if (layout.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2)) return 'indoors';
    const sandy = atBeachClub(x, 0, z) || [[0, 0], [25, 0], [-25, 0], [0, 25], [0, -25]].some(([dx, dz]) => beachGround(layout.lands, x + dx!, z + dz!) !== undefined);
    return sandy ? 'beach' : 'street';
  };
  // People at work dress for it: the bank's tellers and manager and every shop's clerk (posted at shopClerks' spots,
  // which the client works out from the same layout). The bank's guard wears the security firm's uniform (the cash
  // truck crew's scan; to the server he stays a civilian).
  const clerkSpots = shopClerks(layout);
  pedView.role = (id, x, z) => {
    const bank = bankPersonOf(id);
    if (bank) {
      const role = BANK_PEOPLE[bank.index]!.role;
      return role === 'teller' || role === 'manager' ? 'staff' : null;
    }
    return clerkSpots.some((c) => Math.abs(c.x - x) < 0.6 && Math.abs(c.z - z) < 0.6) ? 'staff' : null;
  };
  pedView.uniform = (id) => { const who = bankPersonOf(id); return who && BANK_PEOPLE[who.index]!.role === 'guard' ? GUARD_CAST[0]! : null; };
  world.scene.add(pedView.group);
  // Dogs on their walkers' leashes: the nearest few, the model loading with the first one in range.
  const dogView = new DogsView(haveAssets ? assets : null, profile.tier === 'low' ? 3 : profile.tier === 'high' ? 10 : 6, profile.tier === 'low' ? 40 : profile.tier === 'high' ? 80 : 60, profile.tier === 'high' ? 0 : 1, profile.tier !== 'low', renderer, world.scene, camera);
  world.scene.add(dogView.group);
  const dogVoices = new DogVoices();
  // Officers carry the sidearm, posed like a player's.
  // The march on Cayo Pilar's placards and banner, in the hands of the marchers drawn.
  const marchView = new PilarMarchView(world.scene);
  pedView.marchers = marchView;
  pedView.armed = { pose: (id, avatar, dt) => weapons.pose(id, avatar, 1, 0, false, dt), remove: (id) => weapons.remove(id) };
  /** True once the pedestrian and officer cast is loaded and compiled (or there is nothing to warm). */
  let pedsWarm = !haveAssets;
  // The street cast can download immediately. Give the actual spawn's draws first place in the GPU compile queue.
  let spawnDrawn: () => void;
  const firstSpawnDraw = new Promise<void>((resolve) => { spawnDrawn = resolve; });
  disposers.push(() => spawnDrawn());
  const pedsWarmed = haveAssets ? pedView.warm(renderer, world.scene, camera, shaderBuilds.hurry, undefined, firstSpawnDraw).then(() => weapons.warm(renderer, world.scene, camera, shaderBuilds.hurry)).catch((e: unknown) => console.warn('cast warm-up failed', e)).finally(() => { pedsWarm = true; }) : Promise.resolve();
  /** The cash truck's guard bodies, warmed once (after the street cast) the first time a truck sets out. */
  let guardsWarm: Promise<void> | null = null;
  const warmGuards = (): Promise<void> => (guardsWarm ??= pedsWarmed.catch(() => undefined).then(() => (haveAssets ? pedView.warm(renderer, world.scene, camera, shaderBuilds.hurry, GUARD_CAST) : undefined)));
  /** Traffic drivers seated in their cars: posed once, no mixer, so cheaper than walkers. */
  const driverLimit = profile.tier === 'low' ? 4 : profile.tier === 'high' ? 10 : 8;
  const driverRange = profile.tier === 'low' ? 40 : profile.tier === 'high' ? 80 : 60;
  const drivers = new DriversView(haveAssets ? assets : null, placeholderMaterial, driverLimit, driverRange, pedCast, personLod, (car, out) => fleet.bodyMatrix(car, out), profile.carStyles, (car) => fleets[styleIndexFor(car.id, car.police, profile.carStyles)]?.roof.y ?? Infinity, (car) => {
    // The seat of the fleet the car is drawn in: the first style's until its own model is in (as for players, below).
    const f = styleIndexFor(car.id, car.police, profile.carStyles);
    return driverFit(stylesFor(profile.carStyles)[fleets[f]?.loaded ? f : 0]!);
  });
  world.scene.add(drivers.group);
  // Car windows: bullet holes and spider webs on the glass, blood behind someone shot at the wheel, pebbles when a pane goes.
  /** The vehicles in the latest snapshot. */
  let lastVehicles: readonly VehicleSnapshot[] = [];
  const carGlass = new CarGlassView(profile.tier, (car, out) => fleet.bodyMatrix(car, out), (car) => cabinFor(styleFor(car.id, !!car.police, profile.carStyles)));
  world.scene.add(carGlass.group);
  // The officers in police boats: two to a boat, carried with the hull marine.ts draws (a crew pose's id is its boat's, or its negation for the second officer).
  const boatCrewView = new DriversView(haveAssets ? assets : null, placeholderMaterial, 6, driverRange, pedCast, personLod, (crew, out) => marine.matrixOf(Math.abs(crew.id), out), profile.carStyles, () => Infinity, boatCrewSeat);
  world.scene.add(boatCrewView.group);
  /** Police helicopters, with a real searchlight on tiers that have lights. */
  const heliView = new HeliView(haveAssets ? assets : null, placeholderMaterial, profile.tier !== 'low', profile.tier === 'high' ? 0 : 1);
  world.scene.add(heliView.group);
  const aircraftView = new AircraftView(haveAssets ? assets : null, placeholderMaterial, profile.tier === 'low' ? 1 : 0, profile.water.refraction);
  world.scene.add(aircraftView.group);
  /** The ground, a roof or the bay under (x, y, z), looking down past aircraft `skip`. */
  const groundUnder = (x: number, y: number, z: number, skip: number): number => {
    const hit = sim.physics.raycast(x, y - 0.05, z, 0, -1, 0, 500, skip);
    return hit ? y - 0.05 - hit.t : onLandOrWall(layout.lands, x, z) ? 0 : WATER_LEVEL;
  };
  aircraftView.ground = groundUnder;
  /** Down in the bay (ditched, sinking): its floor at the surface or under, over open water. */
  const inSea = (x: number, y: number, z: number): boolean => y <= WATER_LEVEL + 0.05 && !onLandOrWall(layout.lands, x, z);
  aircraftView.water = (x, z) => !onLandOrWall(layout.lands, x, z);
  // The base's aircraft and vehicles download their models only once the camera comes near them (BASE_MODEL_RANGE).
  // Not before the camera has followed our player for a frame: before the spawn it sits at the origin, ~241 m from the
  // motor pool's tank, so whether the tank loaded at the spawn hung on a race (CI's Low count read +16k triangles at random).
  let cameraOnPlayer = false;
  const nearCamera = (x: number, z: number): boolean => cameraOnPlayer && Math.hypot(x - camera.position.x, z - camera.position.z) < BASE_MODEL_RANGE;
  aircraftView.near = nearCamera;
  // A stand-in model swapped for the full one is already on screen: its shaders build at once, or it would blink out
  // while they waited in the background queue (deferred-builds.ts, #930).
  aircraftView.onRebuilt = (root) => shaderBuilds.urgent(root);
  /** The broken-off pieces of wrecks, gathered each frame for their fire. */
  const wreckPieces: WreckPiece[] = [];
  /** An aircraft going up: an aircraft-sized fireball all along the airframe (the jet's bigger), on top of the server's blast. */
  const airBlastOf = (e: AircraftBlast, ground: number, size: number): void => fx.airBlast({ x: e.x, y: e.y, z: e.z, yaw: e.yaw, half: e.half, ground, vx: e.vx, vy: e.vy, vz: e.vz, size }, camera);
  aircraftView.onBreakup = (e) => airBlastOf(e, groundUnder(e.x, e.y + 1, e.z, e.id), e.model === VehicleModel.F35B ? 1.25 : 1);
  // A wreck that fell out of the sky hitting the ground: what was left of the fuel, smaller than the first.
  aircraftView.onCrash = (e) => airBlastOf({ ...e, vx: 0, vy: 0, vz: 0 }, e.ground, 0.75);
  // A piece slamming down throws up dust and sparks; one going into the bay throws up white water.
  aircraftView.onPiece = (event, x, y, z, size) => {
    if (event === 'splash') fx.splash(x, z, Math.min(1.4, 0.4 + size * 0.1));
    else if (event === 'bounce' || event === 'land') fx.pieceImpact(x, y, z, size);
  };
  // A boat going up: a fireball low over the water and a plume of spray, on top of the server's blast. Its pieces
  // (the cabin top, the mast, the engines) come down on the water or a dock; its deck, its slick and its pieces burn.
  marine.onBreakup = (e) => fx.boatBlast(e, camera);
  marine.onPiece = aircraftView.onPiece;
  marine.ground = (x, y, z) => groundUnder(x, y, z, 0);
  marine.water = (x, z) => !onLandOrWall(layout.lands, x, z);
  const deckFires: DeckFire[] = [];
  const slicks: Slick[] = [];
  const boatPieces: BoatWreckPiece[] = [];
  /** A boat wreck's fires this frame: along its deck, on the slick round it, and on its broken-off pieces. */
  const burnBoats = (dt: number): void => {
    for (const f of marine.deckFires(deckFires)) fx.deckFire(f, dt);
    for (const sl of marine.slicks(slicks)) fx.slickFire(sl, dt);
    for (const piece of marine.pieces(boatPieces)) fx.burningPiece(piece, dt);
  };
  /** The base's Humvees and tank (armor.ts): their own view, with the tank's turret, gun and tracks. */
  const armorView = new ArmorView(haveAssets ? assets : null, placeholderMaterial, profile.tier === 'high' ? 0 : profile.tier === 'medium' ? 1 : 2, profile.tier !== 'low', carGroundTilt);
  armorView.near = nearCamera;
  world.scene.add(armorView.group);
  /** Suitcases shaken off the airport's baggage trucks: client-only debris. */
  const baggageDrops = new BaggageDropsView(profile.tier !== 'low');
  world.scene.add(baggageDrops.group);
  const armorPoses: ArmorPose[] = [];
  /** Tanks climb onto the cars they crush: their drawn hull rides up over the flattened shells. */
  const tankRide = new TankRide();
  /** Cars a tank went over cave in where its tracks and belly pass (eased, and stamped at once under a drawn tank). */
  const crushView = new CrushView();
  let helis: HeliSnapshot[] = [];
  /** The helicopters as the last snapshot had them, with its tick (for tests that compare two clients). */
  let heliSnap: { tick: number; helis: HeliSnapshot[] } = { tick: 0, helis: [] };
  const fxSeen = new Set<number>();
  /** Bodies go limp on death and knockdowns. Only so many simulate at once (older ones freeze where they lie). */
  const ragdolls = new Ragdolls(sim.physics, profile.tier === 'low' ? 3 : profile.tier === 'high' ? 10 : 6);
  /** Each player's last seat: the slide they'd bail out with (shared bailVelocity, as the server gives it) and when. */
  const lastSeat = new Map<number, { launch: { vx: number; vz: number } | null; at: number }>();
  /** The bail slide for a player on foot who left a car within the last second and a half, else null. */
  const bailLaunch = (id: number, now: number): { vx: number; vz: number } | null => {
    const seat = lastSeat.get(id);
    if (!seat) return null;
    if (now - seat.at > 1500) {
      lastSeat.delete(id);
      return null;
    }
    return seat.launch;
  };
  /** A player thrown out through a windscreen (shared fall.ts isThrown): the server's launch, which the ragdoll flies with. */
  const throwLaunch = (p: Pick<PlayerState, 'mode' | 'side' | 'vy' | 'vx' | 'vz'> & { down?: boolean }): Launch | null =>
    p.down && isThrown(p) ? { vx: p.vx, vz: p.vz, vy: p.vy ?? 0, eject: true } : null;
  /** Who we've seen thrown through a windscreen and not yet landed (for the glass sound, once each). */
  const thrownOut = new Set<number>();
  /** Traffic drivers the server just threw through a windscreen (snapshot `ejected`): their launch, by person, for a few seconds. */
  const pedThrows = new Map<number, { launch: Launch; at: number }>();
  /** How long a traffic driver's windscreen throw is kept for their ragdoll to pick up (s). */
  const PED_THROW_SECONDS = 3;
  /** Seconds our car has sat nearly still since we got in, and whether our belt has clicked on (eject.ts). */
  let beltStill = 0;
  let buckled = false;
  pedView.ragdolls = ragdolls;
  dogView.ragdolls = ragdolls;
  dogView.people = (id) => pedView.drawnAs(id)?.root ?? null;
  dogView.players = (id) => avatars.get(id) ?? null;
  // A dog thrown into the bay: a splash about its size.
  dogView.onSplash = (x, z) => fx.splash(x, z, 0.6);
  pedView.launch = (id, x, z) => pedThrows.get(id)?.launch ?? (jackThrows.size ? jackThrows.near(x, z, performance.now() / 1000) : null);
  drivers.thrownOut = (id) => jackThrows.taken(id);
  // A car knocking someone down: a thud from the spot, and a jolt through the camera if it's the car we're driving.
  ragdolls.onCarHit = (car, x, z, speed) => {
    audio.personHit({ x, y: 1, z }, speed);
    if (car === (predictor?.state?.vehicle ?? 0)) fx.jolt(Math.min(0.35, 0.1 + speed / 60));
  };
  // A wheel going over someone lying in the road: a thump from the spot each axle, and a small jolt if it's our car.
  ragdolls.onRunOver = (car, x, z, speed) => {
    audio.bodyBump({ x, y: 0.3, z }, speed);
    if (car === (predictor?.state?.vehicle ?? 0)) fx.jolt(Math.min(0.18, 0.05 + speed / 120));
  };
  const pelvis = new THREE.Vector3();
  const viewTarget = new THREE.Vector3();
  const diveDir = new THREE.Vector3();

  const input = new InputSampler(renderer.domElement);
  const touchUi = detectTouch(location.search);
  // The minimap and the full map (M, or the MAP button on a phone), drawn from the layout.
  const mapUi = new MapUi(layout);
  disposers.push(() => mapUi.dispose());
  const unmountTouch = touchUi ? mountTouchControls(input.touch) : null;
  // 48 frames is 3.2 s at 15 Hz: the kill cam replays the last 2.5 s of them (kill-cam.ts), and interpolation needs only the newest few.
  // `?buffer=N` keeps N snapshots instead (screenshots replaying a stretch of play in slow time: debug.replay).
  const buffer = new SnapshotBuffer(Math.max(48, Math.min(20_000, Number(params.get('buffer')) || 48)));
  let predictor: Predictor | null = null;
  const hud = new Hud();
  /** How many smuggled packages a player carries, as the last Smuggle message said. */
  const smuggleCarried = (id: number): number => smuggleView.state?.carriers.find((c) => c.id === id)?.count ?? 0;
  /** The place named in a drop's warning: the nearest one on the map to the zone ("near the Shipwreck"). */
  const nearZone = (x: number, z: number): string => {
    let best: { name: string; d: number } | null = null;
    for (const p of mapUi.pois) {
      // A race start is no landmark to someone who never saw the race (#964).
      if (p.kind === PoiKind.Race) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (!best || d < best.d) best = { name: p.name, d };
    }
    return best ? `${best.d < 120 ? 'near' : 'out past'} ${best.name}` : 'over the bay';
  };
  /** Whether we stand (or float, or idle in a boat) where the buyer deals. */
  const atBuyer = (x: number, y: number, z: number, boat: boolean): boolean => {
    const b = smuggleView.buyer;
    return !!b && Math.hypot(x - b.x, z - b.z) <= BUYER_REACH + 0.5 && (boat || Math.abs(y - WATER_LEVEL) <= BUYER_LEVEL);
  };
  /** Where we were last frame, for telling a sale (at the buyer, alive) from a loss when our packages go. */
  let smuggleAtBuyer = false;
  /** When the HUD last spoke for the run (performance.now()), so the police switch's own toast doesn't cover it. */
  let smuggleSaidAt = -Infinity;
  let smuggleAlive = true;
  const onSmuggle = (message: SmuggleStateMessage): void => {
    const prev = smuggleView.state;
    smuggleView.apply(message);
    const had = prev?.carriers.find((c) => c.id === playerId)?.count ?? 0;
    const has = message.carriers.find((c) => c.id === playerId)?.count ?? 0;
    const buyer = smuggleView.buyer;
    for (const note of smuggleNotes(prev, message, playerId, nearZone(message.zone.x, message.zone.z), buyer?.name ?? null, !!smuggleView.spots[message.buyer]?.swamp)) {
      // The drop warning is local to the zone: a player across the map isn't told (#787).
      if (note.alert && !alertVisible(note.alert, predictor?.state ?? null, !!predictor?.state?.vehicle)) continue;
      hud.say(note.text, note.ms);
      smuggleSaidAt = performance.now();
    }
    if (sold(had, has, smuggleAtBuyer, smuggleAlive)) {
      const note = soldNote(had);
      hud.say(note.text, note.ms);
      smuggleSaidAt = performance.now();
    }
    // The buyer as our waypoint while we carry (unless we picked one of our own), cleared once the load is gone.
    if (has > 0 && buyer && (!mapUi.waypoint || smuggleWaypoint)) {
      mapUi.setWaypoint({ x: buyer.x, z: buyer.z, name: 'Buyer', sea: true });
      smuggleWaypoint = true;
    } else if (has === 0 && smuggleWaypoint) {
      if (mapUi.waypoint?.name === 'Buyer') mapUi.setWaypoint(null);
      smuggleWaypoint = false;
    }
  };
  /** Each frame: the map's zone, plane and buyer markers, and the buyer's refusal while the police are on us. */
  const updateSmuggle = (self: { x: number; y: number; z: number } | null | undefined, snap: PlayerSnapshot | null, boat: number): void => {
    const s = smuggleView.state;
    const live: LiveMarker[] = [];
    if (s && s.phase !== SmugglePhase.Idle && s.packages.some((p) => !(p.release === p.land))) live.push({ kind: 'zone', x: s.zone.x, z: s.zone.z, r: ZONE_RADIUS });
    if (smuggleView.planePose) live.push({ kind: 'plane', x: smuggleView.planePose.x, z: smuggleView.planePose.z });
    const mine = smuggleCarried(playerId);
    const buyer = smuggleView.buyer;
    if (mine > 0 && buyer) live.push({ kind: 'buyer', x: buyer.x, z: buyer.z });
    if (live.length || mapUi.live.length) mapUi.setLive(live);
    smuggleAlive = !!snap && snap.health > 0;
    smuggleAtBuyer = !!self && atBuyer(self.x, self.y, self.z, boat !== 0);
    if (mine > 0 && smuggleAtBuyer && smuggleAlive && snap?.wanted?.phase === 'pursuit' && performance.now() / 1000 - smuggleRefusedAt > 3) {
      smuggleRefusedAt = performance.now() / 1000;
      hud.say(REFUSED_NOTE.text, REFUSED_NOTE.ms);
    }
  };
  const aircraftPanel = new AircraftPanel(document.body, touchUi);
  const lockHud = new LockHud();
  const bountyView = new BountyView(() => playerId, () => predictor?.state ?? null);
  const seatHud = new SeatHud();
  /** Who sits where in the multi-seat aircraft we're in (seat → player id), as last drawn: number keys take only free seats. */
  let crew = new Map<number, number>();
  /** The casino table as the server last described it, while we are inside the gaming room. */
  let casino: CasinoStateMessage | null = null;
  let casinoRoom: CasinoRoom | null = null;
  /** The hero-tower room the local player is in, built on the way in and disposed on the way out. */
  let towerRoom: TowerRoomView | HotelFloorView | null = null;
  /** The views out of the current tower's windows, captured on the way in and freed on the way out. */
  let towerViews = new Map<string, THREE.RenderTarget>();
  const doors = towerDoors();
  doors.group.name = 'tower-doors';
  world.scene.add(doors.group);
  /** Hotel Maravela's lobby, drawn over its walk-in ground floor when the camera comes near (hotel-lobby.ts). */
  const hotelLobby = new HotelLobbyView(haveAssets ? assets : null, { textureSize: profile.kitTextureSize, low: profile.tier === 'low', environment: { load: () => interiorLight.load('music-hall'), intensity: HOTEL_ENV } });
  world.scene.add(hotelLobby.group);
  disposers.push(() => hotelLobby.dispose());
  /** Lantern Point's estates: the safe-cracking overlay (the houses themselves are walked into). */
  const estateUi = new EstateUi(detectTouch(location.search), (item) => connection.sendEstate(item), (index, strength, found) => {
    const site = SAFE_SITES[index];
    if (site) audio.dialTick({ x: site.x, y: site.y, z: site.z }, strength, found);
  });
  /** Skydiving ring courses: the rings in the sky and the clock. */
  const skydiveView = new SkydiveView();
  world.scene.add(skydiveView.group);
  const skydiveUi = new SkydiveUi(() => playerId);
  /** Stunt ramps (the base's airfield): the wedges, the jump banner and the camera's swing out in flight. */
  const stuntRamps = new StuntRampsView(sim.physics.ramps);
  world.scene.add(stuntRamps.group);
  const stuntUi = new StuntUi();
  const stuntFlight = new StuntFlight();
  const stuntCam = new StuntCam();
  let lastStunt: StuntEventMessage | null = null;
  /** Checkpoint races: the rings on the course and the clock, place and buttons. */
  const racesView = new RacesView();
  world.scene.add(racesView.group);
  const raceUi = new RaceUi(() => playerId, (action) => connection.sendRaceAction(action), touchUi);
  const zombieUi = new ZombieUi((spot) => connection.sendZombieBuy(spot), touchUi);
  /** Whether this room plays Zombie Survival (from Hello): only then does the overlay show. */
  let zombieRoom = false;
  /** Ocean Deco Arms, the Free Roam gun store: its counter prompt, buy menu and replies (gun-store-ui.ts). */
  const storeUi = new GunStoreUi((action, item, seq) => connection.sendGunStore(action, item, seq), touchUi, gunStoreCounter(layout), true);
  let wasSeated = false;
  const casinoUi = new CasinoUi((action, arg) => connection.sendCasino(action, arg), detectTouch(location.search));
  /**
   * Each bank branch as the server last described it (everyone gets every branch), by site index; `bank` is Biscayne
   * Mutual's (site 0), for the debug hook. Each branch's interior while we are inside, and bags on backs.
   */
  const bankSites = bankSitesIn(layout.buildings);
  const bankStates: (BankStateMessage | null)[] = BANK_SITES.map(() => null);
  let bank: BankStateMessage | null = null;
  /** Per branch: the keycard holder last seen, and until when the manager is held to the hand-over. */
  const keycardSeen: number[] = BANK_SITES.map(() => 0);
  const managerHandsOverUntil: number[] = BANK_SITES.map(() => 0);
  /** The cash truck's run, as the server last told us (truck-ui.ts). */
  let truckState: TruckStateMessage | null = null;
  /** Fort Boomer's manned guns (FortGunsMessage): who works which, and where it points. */
  let fortGunsManned: MannedGun[] = [];
  const bankViews = new Map<number, BankBuildingView>();
  for (const site of bankSites) {
    const view = new BankBuildingView(haveAssets ? assets : null, { drawDistance: profile.drawDistance, lights: profile.tier === 'low' ? 1 : 3, shadows: profile.tier !== 'low', textureSize: profile.kitTextureSize, site, ...(site.destructible ? { destruction: sim.destruction } : {}) });
    bankViews.set(site.index, view);
    world.scene.add(view.group);
    if (site.destructible) {
      // Its street windows break like any others (shared glass.ts gives the bank its own panes).
      glassView.attach(view.group);
      const bankSkin = { refresh: () => view.refresh() };
      destructionView.addSkin(bankSkin);
      disposers.push(() => { destructionView.removeSkin(bankSkin); glassView.detach(view.group); view.dispose(); });
    } else disposers.push(() => view.dispose());
  }
  const bankView = bankViews.get(0) ?? null;
  /** The branch the prompts follow: the nearest one. */
  let bankSite: BankSite = bankSites[0] ?? BANK_SITES[0]!;
  const bankUi = new BankUi((action, item) => connection.sendBank(action, item, bankSite.index), detectTouch(location.search), (strength, found) => audio.dialTick({ x: VAULT_DOOR.x + bankSite.dx, y: 1.2, z: VAULT_DOOR.z + 0.4 + bankSite.dz }, strength, found));
  const heistBags = new HeistBags();
  // The cash truck: its prompt and whereabouts, the armoured box over its cab, its bags on carriers' backs and on the ground.
  const truckUi = new TruckUi((action) => connection.sendTruck(action), detectTouch(location.search), (text) => hud.say(text));
  const truckView = new ArmoredTruckView();
  world.scene.add(truckView.group);
  const truckBags = new HeistBags();
  const looseTruckBags = new CashBags();
  world.scene.add(looseTruckBags.mesh);
  const truckBody = new THREE.Matrix4();
  /** The truck's car this frame (its drawn pose), when it's out and in the snapshot. */
  let truckCar: CarPose | undefined;
  /** Why the truck's box is or isn't drawn, for tests: its car is among the cars shown, and its cab's model has loaded. */
  const truckWhy = { shown: false, cab: false };
  /** Harbor Key Market: counters, your goods and the server's replies. */
  const marketUi = new MarketUi((action, stall, item) => connection.sendMarket(action, stall, item), detectTouch(location.search));
  /** Gear: the dive desk's scuba set and the quartermaster's jetpack, their switches, and the tank and mask (or the pack) on whoever wears one. */
  const gearUi = new GearUi((action, item) => connection.sendGear(action, item), detectTouch(location.search), hasBase(layout));
  // Tab (or the phone's weapon chip): the weapon grid, numbers or flicks to pick, let go to draw (weapon-select-ui.ts).
  const selectUi = new WeaponSelectUi({ equip: (weapon) => { input.touch.pick = weapon; }, toggleJetpack: () => gearUi.switchItem('jetpack') }, touchUi);
  input.onWeaponMenu = (down) => selectUi.key(down);
  const selectLook = (dx: number, dy: number): void => selectUi.look(dx, dy);
  /** What the selector saw last frame, for the number keys with the menu closed. */
  let selectNow: SelectFrame | null = null;
  /** The last weapon a number key asked for, and when. */
  let numberPick: { weapon: number; at: number } | null = null;
  // A number key: the open menu's column or weapon; in a crewed aircraft a seat (1 is the first); otherwise a weapon
  // column, again to cycle through it (weapon-select.ts).
  input.onNumber = (n) => {
    if (selectUi.number(n)) return undefined;
    const craft = predictor?.vehicle;
    if (craft && seatKeys(craft)) return n - 1;
    if (!selectNow) return undefined;
    // A press before the server has drawn the last pick cycles on from that pick, not from what's still in hand.
    const pending = numberPick && performance.now() - numberPick.at < 1500 && numberPick.weapon !== selectNow.inHand ? numberPick.weapon : selectNow.inHand;
    const weapon = cycleIn(n, selectNow.owned, pending, selectNow.mode);
    if (weapon === null) return undefined;
    numberPick = { weapon, at: performance.now() };
    return weapon;
  };
  const scubaView = new ScubaView();
  /** The diver scooter (shared scooter.ts) in the hands of whoever has one out, posed over the swim clip, and its motor's bubbles. */
  const scooterView = new ScooterView(haveAssets && assets.has(SCOOTER_MODEL) ? () => assets.instantiate(SCOOTER_MODEL) : null);
  scooterView.bubbles = (x, y, z, n, width) => fx.bubbles(x, y, z, n, width);
  /** The jetpack (shared jetpack.ts): the pack and its flames on every wearer, the flying pose's lean, and our fuel gauge. */
  const jetpackView = new JetpackView(profile.water.refraction);
  const jetPose = new JetPose();
  const jetpackHud = new JetpackHud();
  /** Bars: the order prompt and reply, the vignette and blur and the dark of passing out, the glass in hand, and the drinker's own drifting controls. */
  const drunkUi = new DrunkUi((bar) => connection.sendDrink(bar), detectTouch(location.search), renderer.domElement, profile.tier !== 'low');
  const drinkView = new DrinkView(world.scene);
  const drunkInput = new DrunkInput();
  /** The fish market: the fishmonger's stall on the East Quay jetty head, the sale panel and bag chip, and a heavy catch slung on a shoulder. */
  const fishUi = new FishMarketUi((sale) => connection.sendFishSale(sale), detectTouch(location.search));
  const fishStall = layout.lands.some((l) => l.name === 'East Quay jetty head') ? new FishStallView(haveAssets ? assets : null, profile.tier !== 'low') : null;
  if (fishStall) world.scene.add(fishStall.group);
  const haulView = new HaulView(world.scene, fishStall?.fishProps ?? new FishProps(null));
  /** How drunk the screen shows (0..1), eased toward the server's level. */
  let drunkShown = 0;
  let partyAnimsRequested = false;
  let partyAnims: Map<string, THREE.AnimationClip> | null = null;
  let kickAnimsRequested = false;
  /** Someone kicked a dog (the kick clip comes down then, if it hadn't). */
  let kickSeen = false;
  const dogsThrownSeen = new Set<number>();
  let kickAnims: Map<string, THREE.AnimationClip> | null = null;
  /** Players with a dog in their arms this frame, the dogs' carriers last frame, and throws still pushing out (s in). */
  const dogCarriers = new Set<number>();
  const dogHeldBy = new Map<number, number>();
  const dogThrows = new Map<number, number>();
  /** The trigger went to a dog throw: held since, it fires nothing until let go (the server's Dogs.fireInput). */
  let dogTriggerHeld = false;
  // Canopies and wingsuit fabric open in the air in front of the camera: their shaders build at once when first met, so
  // they never wait seconds in the background queue (deferred-builds.ts) behind whatever else came into view.
  const flightGear = new THREE.Group();
  flightGear.name = 'flight-gear';
  world.scene.add(flightGear);
  shaderBuilds.urgent(flightGear);
  disposers.push(() => { world.scene.remove(flightGear); });
  /** Parachutes: the canopy and lines on whoever is under one. */
  const chuteView = new ChuteView(flightGear);
  /** Wingsuits: the flying pose and the fabric on whoever has one spread. */
  const wingsuitView = new WingsuitView(flightGear);
  /** What the wingsuit view needs of someone flying one, or null when they aren't. */
  const wingFlight = (p: PlayerState | PlayerSnapshot | null | undefined) =>
    p && isWing(p) ? { vx: p.vx, vy: p.vy ?? 0, vz: p.vz, wingPitch: p.wingPitch ?? 0, wingBank: p.wingBank ?? 0, move: p.move ?? 0, jet: isJetWing(p) } : null;
  // The jet wing on anyone flying one (and still on their back under the canopy after), built on first sight.
  const jetWingView = new JetWingView(profile.water.refraction);
  /** Who has flown the jet wing this fall: it stays on their back under the canopy until they're on the ground. */
  const jetFlyers = new Set<number>();
  /** Where each flyer last laid display smoke, so it goes down every few metres whatever the frame rate. */
  const jetSmokeAt = new Map<number, THREE.Vector3>();
  const jetTipL = new THREE.Vector3();
  const jetTipR = new THREE.Vector3();
  let jetWingSounds: { id: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; throttle: number; own?: boolean }[] = [];
  /** The jet wing, its sound and its boost smoke on one player (`jumper` is their drawn state; `posed` while clips drive the body, not a ragdoll). */
  const jetWingFor = (id: number, avatar: THREE.Object3D | undefined, jumper: PlayerState | PlayerSnapshot | null | undefined, posed: boolean): void => {
    if (jumper && isJetWing(jumper)) jetFlyers.add(id);
    else if (!jumper || !isFalling(jumper)) jetFlyers.delete(id);
    const jetting = !!jumper && isJetWing(jumper);
    const throttle = jetting ? throttleShare(jumper.wingThrottle ?? 0) : 0;
    if (avatar) jetWingView.update(id, avatar, jetFlyers.has(id) && posed, { running: jetting && (jumper.wingFuel ?? 0) > 0, throttle });
    if (jetting && avatar) {
      jetWingSounds.push({ id, x: avatar.position.x, y: avatar.position.y + 1, z: avatar.position.z, vx: jumper.vx, vy: jumper.vy ?? 0, vz: jumper.vz, throttle, ...(id === playerId ? { own: true } : {}) });
      // Boosting: display smoke streams off both tips, a puff every few metres.
      if ((jumper.wingThrottle ?? 0) > CRUISE_THROTTLE && (jumper.wingFuel ?? 0) > 0 && jetWingView.tips(id, jetTipL, jetTipR)) {
        const last = jetSmokeAt.get(id);
        if (!last || last.distanceTo(jetTipL) > fx.jetWingSmokeStep) {
          fx.jetWingSmoke(jetTipL.x, jetTipL.y, jetTipL.z);
          fx.jetWingSmoke(jetTipR.x, jetTipR.y, jetTipR.z);
          jetSmokeAt.set(id, (last ?? new THREE.Vector3()).copy(jetTipL));
        }
      } else jetSmokeAt.delete(id);
    }
  };
  const chuteLine = new PromptLine();
  disposers.push(() => chuteLine.dispose());
  /** Picking up, throwing and putting down a dog. */
  const dogLine = new PromptLine();
  disposers.push(() => dogLine.dispose());
  /** The smuggler's camp's footlocker: take the stash, or how long until it's full again. */
  const stashLine = new PromptLine();
  disposers.push(() => stashLine.dispose());
  /** Manning, firing and leaving one of Fort Boomer's guns. */
  const fortGunLine = new PromptLine();
  disposers.push(() => fortGunLine.dispose());
  /** The head-stomp finisher (X on foot at a dog): who is stomping and how far in; our own press holds us still until the server confirms. */
  const stomps = new StompDirector();
  disposers.push(() => stomps.clear());
  let stompLock = 0;
  /** How long our own press holds us still waiting for the server to say the stomp began (it was refused after that). */
  const STOMP_LOCK_TICKS = 24;
  /** For tests: the stomps seen start, and the ticks the boot came down. */
  let stompsSeen = 0;
  let stompLandings = 0;
  const stompTemp = { dog: new THREE.Vector3(), eye: new THREE.Vector3(), look: new THREE.Vector3(), quat: new THREE.Quaternion(), cut: new THREE.Quaternion() };
  const marketView = new MarketView(profile.tier !== 'low');
  world.scene.add(marketView.group);
  /** Harbor Key basketball: the court and its ball, and the scoreboard, meter and prompts. */
  const courtView = new CourtView(profile.tier !== 'low');
  world.scene.add(courtView.group);
  // The East Quay rental dock's hire prompt.
  const dockUi = new DockUi(detectTouch(location.search));
  disposers.push(() => dockUi.dispose());
  /** At the seawall looking out: how to get into the bay. */
  const jumpLine = new PromptLine();
  disposers.push(() => jumpLine.dispose());
  // Getting into a vehicle: a boat's helm, or a ride along beside a player at the wheel; then, for a few seconds, how
  // to shoot out of it (vehicle-prompt.ts).
  const vehicleLine = new PromptLine();
  disposers.push(() => vehicleLine.dispose());
  let aboardVid = 0;
  let aboardFor = 0;
  const rentals = rentalBerths(layout.boats);
  const hoops = new Hoops(detectTouch(location.search), (contact, at) => audio.ball(contact, at));
  /** Harbor Key beach volleyball beside it: the net, the ball and its landing marker, the scoreboard and prompts. */
  const volleyView = new VolleyView(profile.tier !== 'low');
  world.scene.add(volleyView.group);
  const volley = new Volley(detectTouch(location.search), (kind, at) => audio.volley(kind, at));
  /** Our timing ring as last drawn, for tests. */
  let volleyCueNow: ReturnType<typeof volley.ring> = null;
  /** Harbor Key Beach Club: the deck, pool, bar, cabanas and DJ stage (its cast are posted pedestrians). */
  const beachClubView = new BeachClubView(profile.tier !== 'low', profile.drawDistance, sim.props.props.filter((p) => isClubKind(p.kind)));
  world.scene.add(beachClubView.group);
  /** Harbor Key beach's sunbeds, umbrellas and dune grass. */
  const beachView = new BeachView(layout, profile, haveAssets ? assets : null);
  world.scene.add(beachView.group);
  /**
   * Knockable props (sunbeds, umbrellas, street lamps, the hoop and the net): the server's knocked list into our
   * prediction, and each knocked prop's tumble or bend, drawn by whichever view owns it.
   */
  const firstLamp = sim.props.props.findIndex((p) => p.kind === PropKind.LampPost);
  const firstSignal = sim.props.props.findIndex((p) => p.kind === PropKind.Signal);
  const firstPalm = sim.props.props.findIndex((p) => p.kind === PropKind.Palm);
  /** Bins, hydrants, meters, benches and café tables on the sidewalks (sourced models, loaded after the first download). */
  const streetFurniture = new StreetFurnitureView(sim.props.props, profile.furnitureRange, profile.propShadows, profile.tier === 'low' ? 1 : 0);
  // Into the scene once its models are in and its pipelines built (StreetFurnitureView.load).
  const showFurniture = async (group: THREE.Group, into: THREE.Object3D = world.scene): Promise<void> => {
    // Ahead of the queued warm-ups: the furniture stays out of the world until it is compiled (compile-queue.ts).
    await compileQueue.urgent(group, camera, world.scene).catch((e: unknown) => console.warn('street furniture warm-up failed', e));
    into.add(group);
  };
  /** The loose chairs and stools in the houses and the bank (built as the camera nears them). */
  const seatsView = new SeatsView(sim.props.props, profile.tier === 'low' ? 1 : 0);
  // Indoor chairs and stools (~90k on Low at once): seen through the cafe's and Casa Luma's glass from the street, and
  // Palazzo Mare's (behind its walls) on the same in-or-out range as the rest of its interior.
  const seatsRoot = new THREE.Group();
  seatsRoot.name = 'seats';
  const palazzoSeats = new THREE.Group();
  palazzoSeats.name = 'seats:palazzo';
  world.scene.add(seatsRoot, palazzoSeats);
  if (profile.tier === 'low') {
    smallCull.addRange(seatsRoot, DETAIL.glassInteriors);
    smallCull.addRange(palazzoSeats, DETAIL.interiorsOutside);
  }
  const showSeats = (group: THREE.Group): Promise<void> => {
    const at = (group.children[0] as THREE.InstancedMesh | undefined)?.boundingSphere?.center;
    const inPalazzo = !!at && !!palazzoEstate && PALAZZO_ROOMS.some((b) => distanceToBounds(b, at.x, at.z) === 0);
    return showFurniture(group, inPalazzo ? palazzoSeats : seatsRoot);
  };
  const propsView = new PropsView(sim, layout.lands, (id, pose) => {
    const prop = sim.props.props[id]!;
    if (isSeatKind(prop.kind)) seatsView.place(id, pose);
    else if (STREET_MODEL[prop.kind]) streetFurniture.place(id, pose);
    else if (prop.kind === PropKind.LampPost) lamps.place(id - firstLamp, pose);
    else if (prop.kind === PropKind.Signal) props?.placeSignal(id - firstSignal, pose);
    else if (prop.kind === PropKind.Palm) props?.placePalm(id - firstPalm, pose);
    else if (prop.kind === PropKind.Hoop) placeRig(courtView.hoop, prop, pose);
    else if (prop.kind === PropKind.VolleyNet) placeRig(volleyView.rig, prop, pose);
    else if (isClubKind(prop.kind)) beachClubView.placeProp(id, pose);
    else beachView.placeProp(id, pose);
  });
  propsView.onSplash = (id, x, z) => fx.waterImpact(x, z, propMass(sim.props.props[id]!.kind), 5);
  /** Harbor Key Skate Park: the pad and its fun boxes and rails, the boards and bikes, and the run's line and calls. */
  const skateParkView = new SkateParkView(kit ? kit.material('concrete') : null);
  world.scene.add(skateParkView.group);
  const ridesView = new RidesView(profile);
  world.scene.add(ridesView.group);
  const skateUi = new SkateUi(detectTouch(location.search));
  /** Per rider: the last speed seen and the push stroke's phase, for the pushing foot. */
  const strokes = new Map<number, { speed: number; phase: number; pushing: number }>();
  const tracers = new Tracers();
  world.scene.add(tracers.mesh);
  /** Aircraft gun rounds: bright streaks muzzle to impact, with dust, water, sparks and chips where they land. */
  const gunRounds = new GunRounds();
  world.scene.add(gunRounds.mesh);
  gunRounds.onLand = (x, y, z, dx, dy, dz) => {
    const hit = sim.physics.raycast(x - dx * 2, y - dy * 2, z - dz * 2, dx, dy, dz, 4);
    fx.gunImpact(x, y, z, dx, dy, dz, sim.physics.carGround(x, z).y, hit?.vehicle !== undefined);
  };
  const burstIndex = new Map<number, number>();
  const blastsSeen: { x: number; y: number; z: number; tick: number }[] = [];
  /** Where a pilot's gun muzzle is on the aircraft as drawn now (null if they aren't flying a gunship). */
  const gunshipOf = (shooter: number, snapshot: { players: readonly { id: number; vehicle?: number; seat?: number }[]; drones?: readonly Drone[] }): { muzzle: [number, number, number]; interval: number; robot?: true } | null => {
    // Walking a robot dog: from the muzzle of its machine gun as it's drawn. Its rounds are rifle-calibre: an ordinary
    // tracer and the ordinary impacts, not an aircraft cannon's streak and burst.
    const robot = snapshot.drones?.find((d) => d.owner === shooter && d.kind === DroneKind.Robot && d.state === DroneState.Flying);
    if (robot && robotsView.muzzle(robot.id, robotMuzzle)) return { muzzle: [robotMuzzle.x, robotMuzzle.y, robotMuzzle.z], interval: ROBOT_GUN.interval, robot: true };
    const who = snapshot.players.find((p) => p.id === shooter);
    const vid = who?.vehicle;
    // A gunner at one of the destroyer's close-in mounts: from the mount, along where its rounds went.
    const ship = vid && who?.seat ? boatPoses.find((b) => b.id === vid && isDestroyer(b)) : undefined;
    const shipGunMount = ship ? shipMount(ship, who!.seat) : null;
    if (ship && shipGunMount) {
      const aim = mountPose(ship.mounts, shipGunMount);
      const r = mountRay(ship, shipGunMount, aim.traverse, aim.elevation);
      return { muzzle: [r.ox, r.oy, r.oz], interval: shipGunMount.weapon.interval };
    }
    const pose = vid ? aircraftPoses.find((a) => a.id === vid) : undefined;
    if (!pose || !who) return null;
    // A Black Hawk's door gunner: from the muzzle of their minigun as it's drawn.
    if (who.seat && doorGun(pose, who.seat)) {
      const m = aircraftView.doorMuzzle(pose.id, who.seat, doorMuzzlePoint);
      return m ? { muzzle: [m.x, m.y, m.z], interval: MINIGUN.interval } : null;
    }
    const gun = who.seat ? null : aircraftGun(pose);
    if (!gun) return null;
    const ray = aircraftGunRay(pose, gun, pose.yaw, 0);
    return { muzzle: [ray.ox, ray.oy, ray.oz], interval: gun.weapon.interval };
  };
  const doorMuzzlePoint = new THREE.Vector3();
  /** When each player last fired, for spinning a door gun's barrels while its gunner holds the trigger. */
  const lastShotAt = new Map<number, number>();
  // Spear shafts in flight; each leaves its diver's speargun muzzle.
  const spears = new Spears();
  world.scene.add(spears.mesh);
  // Spears stuck in a sea animal ride its drawn body.
  spears.mountOf = (id) => seaLife.mount(id);
  const spearMuzzle = new THREE.Vector3();
  const spearFrom = (id: number, fallback: readonly number[]): number[] => (weapons.spearMuzzle(id, spearMuzzle) ? [spearMuzzle.x, spearMuzzle.y, spearMuzzle.z] : [...fallback]);
  const bags = new CashBags();
  world.scene.add(bags.mesh);
  const audio = new GameAudio({ reverb: profile.tier !== 'low', maxVoices: profile.tier === 'low' ? 16 : 28, debug: params.has('audio'), touch: touchUi, footsteps: params.has('footsteps'), layeredCars: profile.tier !== 'low' });
  // The gun store's sounds: a plate cracking when body armor gives out, and the new gun racked as it's handed over.
  storeUi.onArmorBroken = () => {
    const me = predictor?.state;
    if (me) audio.impact('metal', { x: me.x, y: me.y + 1.3, z: me.z }, 1.6);
  };
  storeUi.onBought = (item) => {
    const me = predictor?.state;
    const weapon = GUN_STORE[item]?.weapon ?? -1;
    if (me && weapon >= 0) audio.reload(weapon, { x: me.x, y: me.y + 1.2, z: me.z }, true);
  };
  const fx = new Effects(profile.tier === 'low' ? 0.5 : profile.tier === 'high' ? 1.25 : 1, profile.tier !== 'low', profile.water.refraction);
  octos.onInk = (x, y, z, dx, dy, dz) => fx.ink(x, y, z, dx, dy, dz);
  whales.effects = {
    spout: (x, z, height, lx, lz) => fx.spout(x, z, height, lx, lz),
    splash: (x, z, size) => fx.splash(x, z, size),
    ink: (x, y, z, dx, dy, dz, amount) => fx.ink(x, y, z, dx, dy, dz, amount),
    bubbles: (x, y, z, n, width) => fx.bubbles(x, y, z, n, width),
    call: (kind, x, y, z, size) => {
      if (kind === 'blow') audio.whaleBlow({ x, y, z }, size);
      else if (kind === 'breach') audio.whaleBreach({ x, z });
      else audio.whaleCall({ x, y, z }, kind === 'song' ? 'song' : 'clicks');
    },
  };
  /** A round into a whale or the giant squid: blood where it went in. False when it missed them. */
  const bleedWhale = (from: readonly number[], to: readonly number[]): boolean => {
    const hit = whales.trace(from, to);
    // Blood clouds the water: a hit on a back above the surface bleeds into the sea just under it, not into the air.
    if (!hit) return false;
    fx.blood(hit.x, Math.min(hit.y, WATER_LEVEL - 0.4), hit.z, 1.2);
    // Above the surface a spatter flies back off the skin too.
    if (hit.y > WATER_LEVEL) {
      const dx = from[0]! - hit.x;
      const dz = from[2]! - hit.z;
      const flat = Math.hypot(dx, dz) || 1;
      fx.spray(hit.x, hit.y, hit.z, dx / flat, dz / flat, 1);
    }
    return true;
  };
  /**
   * ?whalefight's spectator camera: orbits the sperm whale (who meets the squid at the fight site) from 34 m off (?whalefight=<m> sets it), kept
   * underwater, until the player presses a key or taps (ignoring the first 2 s, so the click that joined doesn't count).
   */
  const whaleWatch = (() => {
    const focus = new THREE.Vector3();
    const aim = new THREE.Vector3();
    const squidAt = new THREE.Vector3();
    let since = -1;
    let banner: HTMLDivElement | null = null;
    // Orbit radius (m): wide enough for the squid's 24 m; ?whalefight=14 comes in close.
    const orbit = Math.max(6, Number(params.get('whalefight')) || 34);
    const stop = (force?: unknown): void => {
      if (!w.on || (force !== true && performance.now() / 1000 - since < 2)) return;
      w.on = false;
      debug.view = null;
      banner?.remove();
      banner = null;
      removeEventListener('keydown', stop);
      removeEventListener('pointerdown', stop);
    };
    const w = {
      on: params.has('whalefight'),
      frame(now: number): void {
        const bull = whales.where[HUMPBACK_COUNT];
        if (!bull) return;
        if (since < 0) {
          since = now;
          focus.set(bull.x, bull.y, bull.z);
          addEventListener('keydown', stop);
          addEventListener('pointerdown', stop);
          banner = document.createElement('div');
          banner.textContent = 'Watching the whale fight. It starts in a few seconds. Tap or press any key to play.';
          banner.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);padding:8px 14px;border-radius:8px;background:rgba(0,0,0,0.55);color:#fff;font:600 14px system-ui,sans-serif;z-index:20;pointer-events:none;text-align:center;max-width:90vw';
          document.body.appendChild(banner);
        }
        if (banner && whales.where[HUMPBACK_COUNT + 1]?.fight) banner.textContent = 'Watching the whale fight. Tap or press any key to play.';
        // Between the bull and the squid while they fight, on the bull otherwise; eased so the camera never jumps.
        const squid = whales.where[HUMPBACK_COUNT + 1];
        aim.set(bull.x, bull.y, bull.z);
        if (squid?.present && squid.fight > 0) aim.lerp(squidAt.set(squid.x, squid.y, squid.z), 0.3);
        focus.lerp(aim, 0.05);
        const a = (now - since) * 0.06 + 0.8;
        const y = Math.min(WATER_LEVEL - 2, focus.y + 4);
        debug.view = [focus.x + Math.cos(a) * orbit, y, focus.z + Math.sin(a) * orbit, focus.x, focus.y, focus.z];
      },
      dispose(): void {
        stop(true);
      },
    };
    return w;
  })();
  /** ?whalefight: whether to bring the next whale fight on, and when the one brought on ends (room seconds as drawn). */
  let whaleFightDue = true;
  const whaleFightEnds = (): number => nextFight(whales.seconds - FIGHT_FOR - 25) + FIGHT_FOR + 25;
  // White: the heap's vertex colours carry its concrete and the building's paint (collapse-view.ts moundGeometry).
  const moundMaterial = kit ? kit.debrisMaterial(0xffffff) : new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 1 });
  // Each face of the heap its own shade (collapse-view.ts moundGeometry).
  moundMaterial.vertexColors = true;
  // (Miami's polygon buildings' rubble heaps take it too: destruction-view.ts lumpyHeap.)
  destructionView.usePolyRubble(moundMaterial);
  collapseView = new CollapseView(sim.destruction, moundMaterial, {
    dust: (x0, x1, z0, z1, top, floor) => {
      fx.collapseDust(x0, x1, z0, z1, top, floor > 0 ? floor : sim.physics.carGround((x0 + x1) / 2, (z0 + z1) / 2).y);
      // The ground shakes for anyone close enough to feel it.
      const near = Math.hypot(camera.position.x - (x0 + x1) / 2, camera.position.z - (z0 + z1) / 2);
      if (near < 90) fx.jolt(0.5 * (1 - near / 90));
    },
    smoulder: (key, x, y, z, strength, dt) => fx.rubbleSmoke(key, x, y, z, strength, dt),
  });
  collapseView.polyTint = polyTint;
  world.scene.add(collapseView.group);
  const fireCells = new FireCells(sim.destruction);
  sootView = new SootView(fireCells, sim.destruction);
  world.scene.add(sootView.mesh);
  buildingFireView = new BuildingFireView(fireCells, {
    cellFire: (key, x0, x1, y0, y1, z0, z1, heat, dt) => fx.cellFire(key, x0, x1, y0, y1, z0, z1, heat, dt, camera),
    column: (key, x, y, z, strength, spread, dt) => fx.fireColumn(key, x, y, z, strength, spread, dt),
  }, FIRE_BUDGET[profile.tier]);
  /** Which wall piece of cut polygon building `b` a scar at a point lies on (wall-scars.ts polyScarChunk): null if none standing. */
  const polyScar = (b: DestructibleBuilding, x: number, y: number, z: number): number | null | undefined => {
    const c = polyScarChunk(sim.destruction, b, x, y, z);
    return c === undefined || c === null ? c : sim.destruction.isAlive(c) ? c : null;
  };
  /** Bullet pocks and blast soot on walls (wall-scars.ts). */
  const wallScars = new WallScars({
    polyChunk: (x, y, z) => {
      for (const b of sim.destruction.polyBuilt()) {
        const c = polyScar(b, x, y, z);
        if (c !== undefined) return c;
      }
      return undefined;
    },
    surface: (ox, oy, oz, dx, dy, dz, max) => sim.physics.surfaceRay(ox, oy, oz, dx, dy, dz, max),
    hit: (ox, oy, oz, dx, dy, dz, max) => sim.physics.raycast(ox, oy, oz, dx, dy, dz, max),
    inPane: (x, y, z) => {
      const pane = glassMap.paneAt(x, y, z);
      return pane !== null && glassMap.inOpening(pane, x, y, z);
    },
  }, SCAR_BUDGET[profile.tier]);
  world.scene.add(wallScars.group);
  disposers.push(() => wallScars.dispose());
  /** A round from `from` ended at `to`: a pock and a puff of chips if it struck a wall. */
  const roundEnded = (from: readonly number[], to: readonly number[]) => {
    const at = wallScars.round(from, to);
    if (at) fx.wallChip(at.x, at.y, at.z, at.nx, at.ny, at.nz, sim.physics.carGround(at.x, at.z).y);
    return at;
  };
  disposers.push(() => {
    sootView?.dispose();
    buildingFireView?.dispose();
    collapseView?.dispose();
    moundMaterial.dispose();
  });
  // A tyre shot out: the bang from the wheel (the dust and sparks are fx's own).
  fx.onTyrePop = (x, y, z) => audio.tyrePop({ x, y, z });
  fx.onLanding = (x, y, z, impact) => audio.carLanding({ x, y, z }, impact);
  // What the ground is under a round or a casing, for the sound it makes: the sea, a timber pier or a house floor, a lawn or beach, else paving.
  audio.setGround((x, y, z) => {
    if (inSea(x, y, z)) return 'water';
    if (layout.lands.some((l) => l.piled && x >= l.west && x <= l.east && z >= l.north && z <= l.south) || houseAt(x, z, y)) return 'wood';
    return tyreSurface(layout, x, z) === 'hard' ? 'concrete' : 'dirt';
  });
  // Rockets in the air: ours from the moment we fire, others' as the server sends them (with their launch's bang).
  const rocketsView = new RocketsView(fx, () => weapons.rocket, (r) => {
    if (r.kind === RocketKind.Shell || r.kind === RocketKind.Cannonball) {
      // A fort gun's shot is ours too when we fired it (it isn't predicted): the bang is near.
      audio.cannon({ x: r.x, y: r.y, z: r.z }, r.kind === RocketKind.Cannonball && r.shooter === playerId);
      return;
    }
    if (isNavalShell(r.kind)) {
      // Someone else's 5-inch round (ours was heard and seen as we fired): the report, the flash and the ring on the water.
      audio.navalGun({ x: r.x, y: r.y, z: r.z });
      fx.navalMuzzle(r.x, r.y, r.z, r.dx, r.dz, camera);
      return;
    }
    if (isLandMissile(r.kind) || isAirMissile(r.kind)) {
      // One of the destroyer's missiles out of its vertical launch cell (never predicted): the flash and the white
      // exhaust rolling over the deck around the hatch, and the roar.
      fx.cellLaunch(r.x, r.y, r.z, camera);
      audio.vlsLaunch({ x: r.x, y: r.y, z: r.z }, r.shooter === playerId);
      return;
    }
    if (isTorpedo(r.kind)) {
      audio.torpedoLaunch({ x: r.x, y: r.y, z: r.z });
      return;
    }
    if (isHimarsRocket(r.kind)) {
      // A HIMARS rocket out of its pod tube (ours too: they aren't predicted): the flash, the exhaust over the truck, the roar.
      fx.himarsLaunch(r.x, r.y, r.z, r.dx, r.dy, r.dz, r.y - sim.physics.carGround(r.x, r.z).y, camera);
      audio.himarsLaunch({ x: r.x, y: r.y, z: r.z }, r.shooter === playerId);
      return;
    }
    if (isMortar(r.kind)) {
      // Someone's mortar: the report and the blast out of its mouth (from their laid tube where it's drawn).
      const mouth = mortarView.mouth(r.shooter, mortarMouth) ?? mortarMouth.set(r.x, r.y, r.z);
      fx.mortar(mouth.x, mouth.y, mouth.z, r.dx, r.dy, r.dz, mouth.y - (sim.physics.carGround(mouth.x, mouth.z).y), camera);
      audio.mortarFire({ x: mouth.x, y: mouth.y, z: mouth.z });
      return;
    }
    audio.launch({ x: r.x, y: r.y, z: r.z });
    weapons.fire(r.shooter);
  });
  world.scene.add(rocketsView.group);
  rocketsView.wakes.surface = marine.surface;
  // Grenades and Molotovs in the air, the fire on the ground, and the aim preview while a throw is held ready.
  const throwablesView = new ThrowablesView(fx, {
    raycast: (ox, oy, oz, dx, dy, dz, max) => sim.physics.raycast(ox, oy, oz, dx, dy, dz, max),
    surfaceRay: (ox, oy, oz, dx, dy, dz, max) => sim.physics.surfaceRay(ox, oy, oz, dx, dy, dz, max),
    seabed: (x, z) => seabedY(layout.lands, x, z),
  }, weapons.throwModels);
  throwablesView.onBreak = (x, y, z) => audio.carGlass({ x, y: y + 0.3, z }, true);
  world.scene.add(throwablesView.group);
  // Burning buildings' rooms burn with the same flame sheets as the Molotovs' fuel (one draw for both).
  throwablesView.moreFires = (add) => {
    buildingFireView?.flames(add);
    // ...and the fires in the oil drums under the highway on Cayo Pilar.
    campView?.flames(add);
  };
  // F takes out a throw weapon: the grenade, then the Molotov, then round again.
  input.nextThrowable = () => {
    const owned = selfSnap?.owned ?? 0;
    const throws = WEAPONS.map((w, i) => (w.kind === 'throw' && owned & (1 << i) ? i : -1)).filter((i) => i >= 0);
    if (!throws.length) return undefined;
    const at = throws.indexOf(selfSnap?.weapon ?? -1);
    return throws[(at + 1) % throws.length];
  };
  /** Players the server says are winding up a throw, last snapshot: one that stops has thrown (their arm whips through). */
  let windingNow = new Set<number>();
  // Our own magazine counts by weapon (the server sends what changed), for the selector's tiles.
  const ownMags: number[] = [];
  /** Our own throw held ready: the local tick Fire went down (a grenade's fuse is running from then), and which weapon. */
  let localCook: { at: number; weapon: number } | null = null;
  // Mortars laid on the ground, and our own mortar's aim (the landing ring and the arc).
  const mortarView = new MortarView(weapons.mortarParts);
  world.scene.add(mortarView.group);
  const mortarMouth = new THREE.Vector3();
  const mortarCam = new THREE.Vector3();
  const mortarLook = new THREE.Vector3();
  /** Mortar bombs whose incoming whistle has started (by rocket id). */
  const mortarWhistled = new Set<number>();
  /** Our own mortar's aim this frame (null without one out). */
  let mortarAimNow: (MortarAimView & { range: number; clear: boolean; edge: MortarEdge }) | null = null;
  /** When the trigger last went with the mortar laid but it couldn't fire (s): the readout flashes why. */
  let mortarRefused = -Infinity;
  /** A HIMARS's laid pod this frame: the salvo's spot, whether its first second of flight is clear and the pod on its lay. */
  let himarsAimNow: (MortarAimView & { range: number; clear: boolean; laid: boolean }) | null = null;
  /** The local tick our HIMARS's pod is loaded again after a salvo (the server's reload, mirrored). */
  let salvoLoaded = 0;
  /** Rockets left in our HIMARS's pod (the server's count, mirrored). */
  let podRounds = SALVO_ROCKETS;
  /** Our own mortar's set-up and the spot it's aimed at (picked on the ground with the mouse or a drag). */
  const mortarAimer = new MortarAimer();
  /** When each other player's mortar was last set down or picked up (ms), for the set-up animation. */
  const mortarSetAt = new Map<number, { on: boolean; at: number }>();
  const mortarRay = new THREE.Raycaster();
  const mortarNdc = new THREE.Vector2();
  const mortarPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const mortarHit = new THREE.Vector3();
  /** At the roulette rail the pointer is free: the felt box under it lights up, and a click (or tap) puts a chip there. */
  const feltPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -ROULETTE_FELT_Y);
  const feltSpot = (e: PointerEvent): number => {
    const rect = renderer.domElement.getBoundingClientRect();
    mortarNdc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    mortarRay.setFromCamera(mortarNdc, camera);
    return mortarRay.ray.intersectPlane(feltPlane, mortarHit) ? spotAt(mortarHit.x, mortarHit.z) : -1;
  };
  const onFeltMove = (e: PointerEvent): void => {
    if (casinoUi.playingRoulette && e.pointerType === 'mouse') casinoRoom?.roulette.hover(feltSpot(e));
  };
  const onFeltDown = (e: PointerEvent): void => {
    if (!casinoUi.playingRoulette || e.button !== 0) return;
    const spot = feltSpot(e);
    casinoRoom?.roulette.hover(spot);
    casinoUi.chip(spot);
  };
  renderer.domElement.addEventListener('pointermove', onFeltMove);
  renderer.domElement.addEventListener('pointerdown', onFeltDown);
  /** The ground a mortar's spot is on: as the server's (combat.ts mortarGround). */
  const mortarGround = (x: number, z: number): number => Math.max(WATER_LEVEL, sim.physics.carGround(x, z).y);
  /** The outward normal of the surface a shell coming down along (dx, dy, dz) meets at `at`; straight up if it's a vehicle or nothing. */
  const mortarFace = (at: { x: number; y: number; z: number; dx: number; dy: number; dz: number }): { x: number; y: number; z: number } => {
    const h = sim.physics.surfaceRay(at.x - at.dx, at.y - at.dy, at.z - at.dz, at.dx, at.dy, at.dz, 1.5);
    return h && h.t > 0 && h.t < 1.3 ? { x: h.nx, y: h.ny, z: h.nz } : { x: 0, y: 1, z: 0 };
  };
  // Countermeasure flares: salvos the server sends, each with the dispensers' pops where it left the aircraft.
  const flaresView = new FlaresView(fx, (s) => audio.flares({ x: s.x, y: s.y, z: s.z }));
  rocketsView.missileModel = () => weapons.missile;
  // Tank smoke screens: the grenades' arcs and the wall they make, with the dischargers' pops at the turret.
  const smokeView = new SmokeView(fx, profile.tier === 'low' ? 0.5 : 1, (x, z) => sim.physics.carGround(x, z).y, (s) => audio.smokeLaunch({ x: s.x, y: s.y + 2.4, z: s.z }));
  // C4 and landmines: bricks in the air and stuck where they landed, mines in the ground, their lights blinking.
  const chargesView = new ChargesView();
  world.scene.add(chargesView.group);
  // Drones (drones.ts): everyone's, from the snapshot, and our own as predicted; the feed's overlay while we fly one.
  const dronesView = new DronesView();
  world.scene.add(dronesView.group);
  const droneHud = new DroneHud();
  dronesView.onSmoke = (x, y, z) => fx.flareSmoke(x, y, z, 0, 0.6, 0);
  dronesView.onCrash = (x, y, z) => fx.pieceImpact(x, y, z, 0.6);
  dronesView.onHit = (x, y, z) => fx.gunImpact(x, y, z, 0, 1, 0, y - 1, true);
  // Robot dogs (robot.ts): their legs find the ground with the same ray the feet of everything else use.
  const robotsView = new RobotsView();
  world.scene.add(robotsView.group);
  robotsView.ground = (x, z, near) => {
    const hit = sim.physics.raycast(x, near + 0.7, z, 0, -1, 0, 2.6, -1);
    return hit ? near + 0.7 - hit.t : near;
  };
  robotsView.onSmoke = (x, y, z) => fx.flareSmoke(x, y, z, 0, 0.5, 0);
  robotsView.onHit = (x, y, z) => fx.gunImpact(x, y, z, 0, 1, 0, y - 1, true);
  robotsView.onCrash = (x, y, z) => {
    // Its batteries go up: a burst of sparks and debris, then it smokes where it lies.
    fx.pieceImpact(x, y, z, 1.3);
    for (let k = 0; k < 6; k++) fx.gunImpact(x, y + 0.2, z, Math.sin(k * 2.1), 0.8, Math.cos(k * 2.1), y - 0.5, true);
    for (let k = 0; k < 4; k++) fx.flareSmoke(x, y + 0.2, z, Math.sin(k * 1.7) * 0.6, 1.2, Math.cos(k * 1.7) * 0.6);
    fx.jolt(Math.max(0, 0.4 - Math.hypot(x - camera.position.x, z - camera.position.z) * 0.02));
  };
  const robotMuzzle = new THREE.Vector3();
  const robotEye = new THREE.Vector3();
  /** Our drone's predicted position one tick back, to blend between steps like the body. */
  let previousDrone: { x: number; y: number; z: number } | null = null;
  /** Our drone this frame while we fly it: where the camera is (null on foot). */
  let droneSignalNow = 1;
  let touchSlotsKey = '';
  let droneNow: { id: number; kind: DroneKind; x: number; y: number; z: number; yaw: number; roll: number; battery: number; tick: number } | null = null;
  chargesView.onStick = (c) => audio.charge('stick', { x: c.x, y: c.y, z: c.z });
  chargesView.onArm = (c) => audio.charge('arm', { x: c.x, y: c.y, z: c.z });
  /** The server's latest word on who's being locked or chased (homing.ts Threat), and the smoke standing. */
  let threats: readonly Threat[] = [];
  let smokeScreens: readonly SmokeSalvo[] = [];
  // Sharks, dolphins and manatees, and the blood a bite leaves in the water.
  const seaLife = new SeaLife(haveAssets ? assets : null, profile.marine);
  world.scene.add(seaLife.group);
  seaLife.onBlood = (x, y, z, amount) => {
    if (goreSetting !== 'off') fx.blood(x, y, z, amount, BAY_CURRENT);
  };
  seaLife.onBite = (x, y, z, amount) => {
    if (goreSetting === 'off') return;
    fx.biteBlood(x, y, z, goreSetting === 'reduced' ? amount * 0.6 : amount, BAY_CURRENT);
  };
  seaLife.onBreath = (x, z, size) => fx.breath(x, z, size);
  /** The reef's fish schools and the speargun's overlay. */
  // Fish are a few thousand triangles each with no LODs: Low draws a school within 40 m (about 2 px a fish beyond).
  const reefFish = new ReefFish(haveAssets ? assets : null, profile.tier === 'low' ? 40 : Math.min(80, profile.marine.range));
  world.scene.add(reefFish.group);
  const spearUi = new SpearUi(detectTouch(location.search));
  /** Rod fishing: the lines, bobbers and fish on them, and the HUD. */
  const fishingView = new FishingView(haveAssets ? assets : null);
  world.scene.add(fishingView.group);
  fishingView.onSplash = (x, z, size) => fx.splash(x, z, size);
  const fishingUi = new FishingUi((action, power, mode) => connection.sendFishing(action, power, mode), detectTouch(location.search));
  /** The local tick Fire went down to charge a cast (with the rod ready and nothing out), or -1. */
  let castFrom = -1;
  /** Whether we have a rod out where we can fish: Fire is the rod's, not the gun's. */
  const rodReady = (): boolean => {
    const me = predictor?.state;
    if (!me || !gearUi.wears('rod') || (selfSnap?.health ?? 1) <= 0) return false;
    const v = me.vehicle ? sim.vehicles.get(me.vehicle) : undefined;
    return fishable(me, !!v && isBoat(v));
  };
  const fishingPhase = (): FishingPhase => fishingUi.latest?.phase ?? FishingPhase.Idle;
  const speared: FishPose = { x: 0, z: 0, depth: 0, yaw: 0, roll: 0, scale: 1 };
  const spearDir = new THREE.Vector3();
  /** A fish the server says was speared: it hangs on the shaft, rolls over and sinks (`delay` seconds on, when the shaft lands). */
  const spearFish = (shot: { from: readonly number[]; to: readonly number[]; tick: number; target: number }, delay: number): void => {
    const which = fishOf(shot.target);
    const school = which ? SCHOOLS[which.school] : undefined;
    if (!which || !school) return;
    const spec = FISH[school.kind]!;
    fishPose(school, which.fish, shot.tick / SPEAR_TICK_HZ, null, speared);
    const y = SPEAR_WATER_LEVEL - speared.depth;
    const size = { x: spec.width * speared.scale, y: spec.height * speared.scale, z: spec.length * speared.scale };
    spearDir.set(shot.to[0]! - shot.from[0]!, shot.to[1]! - shot.from[1]!, shot.to[2]! - shot.from[2]!);
    const dead = reefFish.spear(school.kind, speared.x, y, speared.z, speared.yaw, size, spearDir, seabedY(layout.lands, speared.x, speared.z), delay);
    if (dead) spears.carry(dead.mount, dead.at.toArray(), dead.dir.toArray(), delay, 24);
  };
  // Gulls over the water: posed from the tick; the server says which were shot (they burst in feathers) and when a flock is scared.
  const birds = new BirdsView(profile.tier === 'low' ? 110 : 170, profile.tier !== 'low', (x, y, z) => fx.spatter(x, y, z));
  birds.onCall = (x, y, z, alarm) => audio.gull({ x, y, z }, alarm);
  if (profile.tier !== 'low') void birds.useModel(assets);
  world.scene.add(birds.group);
  // Sawgrass Island's egrets and herons (shared/birds.ts wader flocks): loaded once the camera nears the island.
  const waders = new WadersView(haveAssets ? assets : null, profile.tier === 'low' ? 140 : 220, profile.tier === 'low' ? 1 : 0, profile.tier !== 'low');
  world.scene.add(waders.group);
  // Sea life downloads when the first animal comes within drawing range, not with the first load: the server sends
  // animals from further out (the bay's edge), and warming up for one that isn't drawn stalls a slow device for nothing.
  // Warm-ups in flight; seaWarm is true once every species is warm (or there are no assets).
  let seaWarming: Promise<void> = Promise.resolve();
  const warmSea = (species?: readonly Species[]): Promise<void> => {
    if (!haveAssets) return seaWarming;
    const next = seaLife.warm(renderer, world.scene, camera, species);
    seaWarming = Promise.all([seaWarming, next]).then(() => undefined);
    return seaWarming;
  };
  /** Bodies a shark has hold of, by ragdoll key, so they're let go when it does. */
  const jawHeld = new Set<string>();
  /** Bodies pinned in an alligator's jaws last frame, and where its teeth are this one. */
  const gripped = new Set<string>();
  const gripAt = new THREE.Matrix4();
  const jaw = new THREE.Vector3();
  world.scene.add(fx.group);
  // Blood: splats where shots hit people and pools under bodies, client-only, per tier (?gore=reduced|off).
  const goreSetting = loadGoreSetting(location.search);
  const goreSettings = goreProfile(profile.tier, goreSetting);
  // Blood lands only on the fixed world (never a car: it drives off and leaves the mark hanging in the air).
  const gore = goreSettings ? new Gore(goreSettings, (ox, oy, oz, dx, dy, dz, max) => sim.physics.surfaceRay(ox, oy, oz, dx, dy, dz, max)) : null;
  if (gore) world.scene.add(gore.group);
  // Bullet holes where each round went in (full gore), bleeding drops that fall and mark the ground, a torn chest from
  // a close shotgun blast; pools spread from the worst wounds and from stumps once the body lies still.
  const wounds = gore && goreSetting === 'full'
    ? new Wounds(WOUNDS[profile.tier], {
        drip: (x, y, z, dx, dy, dz, amount) => {
          const floor = gore.drop(x, y, z, 0.05 + amount * 0.1);
          fx.gush(x, y, z, dx, dy, dz, amount * gore.profile.spray, floor ?? y - 1.3);
        },
      })
    : null;
  if (wounds) {
    world.scene.add(wounds.group);
    ragdolls.onReset = (key) => wounds.forget(key);
  }
  // Anything thrown off a dock or shore by a blast comes down on the water, not on air at street level.
  const overOpenWater = (x: number, y: number, z: number): boolean => !onLandOrWall(layout.lands, x, z) && sim.physics.raycast(x, y + 0.3, z, 0, -1, 0, 60) === null;
  fx.setOverWater(overOpenWater);
  // Splashes (everything that comes down in the bay, from a pellet to a body) make their sound where they land.
  fx.onSplashSound = (x, z, size) => audio.splash({ x, z }, size);
  audio.onCasingWater = (x, z) => fx.waterImpact(x, z, 0.005, 3);
  ragdolls.onSplash = (x, z, mass, speed) => fx.waterImpact(x, z, mass, speed);
  const shotSplash = (from: readonly number[], to: readonly number[]): void => {
    const hit = surfaceCrossing(from, to, WATER_LEVEL);
    if (hit && !onLandOrWall(layout.lands, hit.x, hit.z)) fx.waterImpact(hit.x, hit.z, 0.01, 300);
  };
  destructionView.overWater = overOpenWater;
  destructionView.onSplash = (x, z) => fx.splash(x, z, 0.3);
  // Dismemberment (full gore only): the server says which part a killing round or sword cut took; the limb flies, a
  // head bursts into bone and brain, and the stump pumps blood. Shooting the dead, and blasts, take parts off too.
  const dismember = gore && goreSetting === 'full'
    ? new Dismember(DISMEMBER[profile.tier], (ox, oy, oz, dx, dy, dz, max) => sim.physics.raycast(ox, oy, oz, dx, dy, dz, max)?.t ?? null, {
        gush: (x, y, z, dx, dy, dz, amount, floor) => fx.gush(x, y, z, dx, dy, dz, amount * gore.profile.spray, floor),
        burst: (x, y, z, dx, dz, amount, floor) => fx.burst(x, y, z, dx, dz, amount * gore.profile.spray, floor),
        splat: (x, y, z, nx, ny, nz, size) => gore.mark(x, y, z, nx, ny, nz, size),
        splash: (x, z, size) => fx.splash(x, z, size),
      }, (x, z) => !onLandOrWall(layout.lands, x, z))
    : null;
  if (dismember) {
    world.scene.add(dismember.group);
    ragdolls.stumps = (radius, part) => dismember.stump(radius, part);
    pedView.legless = true;
    dismember.onCut = (key) => gore?.bleedOut(key);
    ragdolls.onBlastDeath = (key, b, tick) => {
      const at = ragdolls.pelvis(key, new THREE.Vector3());
      if (!at) return;
      const dir = new THREE.Vector3(at.x - b.x, 0.6, at.z - b.z).normalize();
      for (const part of blastParts(key, tick, b.strength)) dismember.cut(ragdolls, key, part, [dir.x, dir.y, dir.z], 1.2 + b.strength);
    };
  }
  // Crushed under falling rubble (the server's word, snapshot `squashed`): the head bursts, limbs tear off and fly out
  // from under the weight, blood blows out all round and pools, chunks scatter, and what's left is flattened
  // (ragdolls). With gore off they just fall.
  ragdolls.onCrushDeath = (key) => {
    if (!gore) return;
    const at = ragdolls.pelvis(key, new THREE.Vector3());
    if (!at) return;
    const ground = gore.ground(at.x, at.y + 0.4, at.z, 3)?.y ?? at.y - 0.15;
    crushGore(key, at.x, at.y, at.z, ground, {
      burst: (x, y, z, dx, dz, amount, floor) => fx.burst(x, y, z, dx, dz, amount * gore.profile.spray, floor),
      splat: (x, y, z, size) => gore.mark(x, y, z, 0, 1, 0, size),
      bleedOut: () => gore.bleedOut(key),
      ...(dismember ? { cut: (part: string, dir: readonly [number, number, number], force: number) => dismember.cut(ragdolls, key, part, dir, force) } : {}),
      ...(gibs ? { chunks: (x: number, y: number, z: number, count: number, size: number) => gibs.burst(x, y, z, count, size) } : {}),
    }, profile.tier === 'low');
  };
  // Killed by a fall (snapshot `splatted`): flattened where they land in a burst of blood and a spreading pool.
  ragdolls.onSplatDeath = (key) => {
    if (!gore) return;
    const at = ragdolls.pelvis(key, new THREE.Vector3());
    if (!at) return;
    const ground = gore.ground(at.x, at.y + 0.4, at.z, 3)?.y ?? at.y - 0.15;
    splatGore(key, at.x, at.y, at.z, ground, {
      burst: (x, y, z, dx, dz, amount, floor) => fx.burst(x, y, z, dx, dz, amount * gore.profile.spray, floor),
      splat: (x, y, z, size) => gore.mark(x, y, z, 0, 1, 0, size),
      bleedOut: () => gore.bleedOut(key),
    }, profile.tier === 'low');
  };
  // Shark kills: blood pulses, limbs torn off and gibs drifting down (full gore), the same on every client.
  // A dog thrown to the sharks: its body held in a frenzied shark's jaws, torn apart, the blood spreading.
  const maul = new MaulDirector(goreSetting === 'off' ? null : goreSetting === 'reduced' ? 'reduced' : 'full');
  const kills = new KillDirector(goreSetting === 'off' ? null : goreSetting === 'reduced' ? 'reduced' : 'full');
  // (Room enough for a sea animal blown apart too: its guts float up and lie at the surface.)
  const gibs = goreSetting === 'full' ? new Gibs(profile.tier === 'low' ? 36 : 90, (x, y, z, amount) => fx.blood(x, y, z, amount, BAY_CURRENT)) : null;
  if (gibs) world.scene.add(gibs.mesh);
  /** A boot-crushed head throws more than a round's worth of skull and brain. */
  const STOMP_BURST_FORCE = 2.4;
  /**
   * The mess a head-stomp adds to the burst the dismemberment draws (the skull shards, the brain and the wall behind):
   * blood thrown out low all round the crushed head, and pools spreading under it. The thud and the wet crunch play
   * whatever the gore setting; the blood is the setting's (none when gore is off).
   */
  const stompGore = (x: number, y: number, z: number, dx: number, dz: number): void => {
    audio.bodyCrush({ x, y, z });
    audio.bodySplat({ x, y, z });
    if (!gore) return;
    const ground = gore.ground(x, y + 0.4, z, 3)?.y ?? y - 0.1;
    const away = Math.atan2(dz, dx);
    // Out from under the boot in a ring, weighted away from the stomper.
    for (let i = 0; i < 7; i++) {
      const a = away + (i / 7) * Math.PI * 2;
      fx.burst(x, ground + 0.2, z, Math.cos(a), Math.sin(a), (i === 0 ? 2.2 : 1.3) * gore.profile.spray, ground);
    }
    for (let i = 0; i < 6; i++) {
      const a = away + i * 1.05;
      const r = 0.25 + 0.18 * i;
      gore.mark(x + Math.cos(a) * r, ground, z + Math.sin(a) * r, 0, 1, 0, 0.55 + 0.1 * ((i * 7) % 5));
    }
  };
  // Sharks, dolphins and manatees blown apart by guns and blasts: blood, guts floating up, the same on every client.
  const seaGore = new SeaGore();
  const seaGoreLevel: SeaGoreLevel = goreSetting === 'off' ? null : goreSetting === 'reduced' ? 'reduced' : 'full';
  const seaGoreSinks: SeaGoreSinks = {
    blood: (x, y, z, amount) => fx.blood(x, y, z, amount, BAY_CURRENT),
    chunks: (x, y, z, count, size, look) => gibs?.burst(x, y, z, count, size, look),
    splash: (x, z, size) => fx.splash(x, z, size),
  };
  // A feeding frenzy: white water where a shark thrashes at the surface, and its jaws take what floats in the blood.
  seaLife.onChurn = (x, z, size) => {
    fx.thrash(x, z, size);
    if (goreSetting !== 'off') fx.blood(x, WATER_LEVEL - 0.12, z, size, BAY_CURRENT);
  };
  seaLife.onGatorCall = (at, kind) => audio.gatorCall(at, kind);
  seaLife.onGatorWater = (kind, x, y, z, yaw, size, dt) => {
    if (kind === 'bow') fx.bowWave(x, z, yaw, size, dt);
    else if (kind === 'surge') fx.whitewater(x, z, 0.8);
    else if (kind === 'strike') fx.whitewater(x, z, 1.1);
    else if (kind === 'churn') {
      fx.whitewater(x, z, Math.min(0.75, size));
      // Blood clouding up round it as it rolls (a little each time: it builds up).
      if (goreSetting !== 'off' && Math.random() < 0.3) fx.blood(x, WATER_LEVEL - 0.15, z, 0.25, BAY_CURRENT);
    } else fx.bubbles(x, y, z, size, 0.8);
  };
  seaLife.onSnap = (x, y, z) => {
    if (gibs && gibs.eat(x, y, z, 1.3) > 0) fx.blood(x, y, z, 0.6, BAY_CURRENT);
  };
  // A chunk torn off a floating body: blood and scraps from the jaws that took it.
  seaLife.onTear = (e) => drawTear(e, seaGoreSinks, seaGoreLevel, profile.tier === 'low' ? 10 : 22, goreSettings?.spray ?? 1);
  /** The sea life as last drawn, for bullets the server traced into an animal. */
  let drawnAnimals: readonly MarineSnapshot[] = [];
  const killAt = new THREE.Vector3();
  const tornAt = new THREE.Vector3();
  // Speargun hits bleed into the water for everyone (a trail behind a wounded animal); none with gore off.
  const waterBlood = new WaterBlood((x, y, z, amount) => fx.blood(x, y, z, amount, BAY_CURRENT), goreSettings ? (goreSettings.spray >= 1 ? 1 : 0.6) : null);
  const debugBodies: { key: string; x: number; y: number; z: number }[] = [];
  /** Our last snapshot entry: health, weapon and ammo for the HUD. */
  let selfSnap: PlayerSnapshot | null = null;
  /** At the wheel, aiming the sidearm out of the window (drive-by.ts): right mouse held, or SHOOT held on touch. */
  // Not from an aircraft: its pilot's right mouse button fires its rockets.
  const drivingBy = (): boolean =>
    (predictor?.state?.vehicle ?? 0) !== 0 && !(predictor?.vehicle && (isTank(predictor.vehicle) || isAircraft(predictor.vehicle))) && !!selfSnap && selfSnap.health > 0 && driveByWeapon(selfSnap.weapon, selfSnap.owned ?? 0) !== null && (input.wantsScope || (input.touch.driveBy && input.touch.fire));
  /** Which side of the vehicle a seat is on (1 the right): the window a ready weapon hangs out of. */
  const seatSideOf = (st: { seat: { hip: THREE.Vector3 } }): 1 | -1 => (st.seat.hip.x < -0.05 ? -1 : 1);
  /**
   * Seated in a car or boat (not at a gun, a tank or an aircraft's controls), alive, with a one-handed weapon in hand:
   * it's held out of the window ready (#778). Everyone works this out from the snapshot's weapon, so no wire change.
   */
  const readyAt = (st: { car?: unknown; boat: boolean; dead?: boolean; vid: number; gunner?: number }, p: Pick<PlayerSnapshot, 'weapon' | 'health' | 'down'>): boolean => {
    if (st.dead || st.gunner !== undefined || p.health <= 0 || p.down || !DRIVE_BY_WEAPONS.includes(p.weapon)) return false;
    if (st.car) return true;
    if (!st.boat) return false;
    const v = sim.vehicles.get(st.vid);
    return !!v && !isDestroyer(v) && !isSub(v);
  };
  /** How far in the camera has come for a drive-by (0..1, eased), and the share of its distance it comes in by. */
  let driveByCamK = 0;
  const DRIVE_BY_CAM_PULL = 0.42;
  /** The camera's distance from the shooter's head aiming out of a car, m: just behind it, inside the cabin. */
  const DRIVE_BY_CAM_DISTANCE = 0.6;
  /** The car roof's underside the drive-by camera keeps below (world y; Infinity when not aiming out of a car). */
  let driveByRoof = Infinity;
  const driveByAt = new THREE.Vector3();
  /** Players hit in a car seat, by id: which car, the round's push in its frame and when (seat-reaction.ts, #783). */
  const seatHits = new Map<number, { car: number; push: { x: number; z: number }; at: number }>();
  /** How our own seated avatar held its weapon on the last frame drawn (tests): 'aim', 'ready' or ''. */
  let selfDriveByPose: '' | 'aim' | 'ready' = '';
  /** Local mirror of the fire rate, so our own tracer shows at once instead of a round trip later. */
  let nextLocalShot = 0;
  // Fire held on the last step: a charge goes out once per press, as the server's does.
  let fireWasDown = false;
  let wasFireHeld = false;
  /** The last tick our own flamethrower sprayed (predicted: the fire shows the moment we press). */
  let localFlamed = -Infinity;
  /** Who the server says is spraying fire, and who is on fire, from the latest snapshot. */
  let serverFlaming = new Set<number>();
  let serverBurning = new Set<number>();
  /** Where the fire's sounds are, from the last frame's flames. */
  let flameSounds: RocketSound[] = [];
  let burnSounds: RocketSound[] = [];
  let screamers: Screamer[] = [];
  const flameNozzle = new THREE.Vector3();
  const flameDir = new THREE.Vector3();
  /** This frame's flamethrower streams, by sprayer: nozzle, direction and length (bodies in them catch). */
  const streams = new Map<number, { x: number; y: number; z: number; dx: number; dy: number; dz: number; length: number }>();
  /** Whether a point is in a stream's fire: along it, and within its widening flame. */
  const inStream = (s: { x: number; y: number; z: number; dx: number; dy: number; dz: number; length: number }, x: number, y: number, z: number): boolean => {
    const px = x - s.x;
    const py = y - s.y;
    const pz = z - s.z;
    const along = px * s.dx + py * s.dy + pz * s.dz;
    if (along < 0 || along > s.length + 0.5) return false;
    const off = Math.hypot(px - s.dx * along, py - s.dy * along, pz - s.dz * along);
    return off < 0.5 + along * 0.12;
  };
  /** Someone drawn, for the fire on bodies: a player's avatar or a pedestrian's, officer's or zombie's body, and whether they're dead. */
  const burnBody = (id: number): BurnBody | null => {
    const avatar = avatars.get(id);
    if (avatar) return avatar.visible ? { root: avatar, dead: ragdolls.aliveOf(`p${id}`) === false, female: true } : null;
    const body = pedView.drawnAs(id);
    if (!body?.root.visible) return null;
    return { root: body.root, dead: ragdolls.aliveOf(`n${id}`) === false, female: body.female };
  };
  const burns = new Burns(fx, burnBody);
  pedView.burning = (id) => serverBurning.has(id);
  /** Where a person is drawn (their feet), if they're drawn at all: a player's avatar, or a pedestrian's, officer's or zombie's body. */
  const drawnAt = (id: number): THREE.Vector3 | null => {
    const avatar = avatars.get(id);
    if (avatar) return avatar.visible ? avatar.position : null;
    const body = pedView.drawnAs(id)?.root ?? dogView.drawnAs(id);
    return body?.visible ? body.position : null;
  };
  /** A vehicle as drawn this frame, for a charge riding on it (null if it isn't drawn). */
  const chargeVehicle = (id: number): BodyPose | null => {
    const v = carPoses.find((c) => c.id === id) ?? armorPoses.find((c) => c.id === id) ?? aircraftPoses.find((c) => c.id === id) ?? boatPoses.find((c) => c.id === id);
    return v ? { x: v.x, y: v.y, z: v.z, yaw: v.yaw, pitch: v.pitch ?? 0, roll: v.roll ?? 0 } : null;
  };
  /** A person as drawn this frame, for a charge stuck on them (null if they aren't drawn). */
  const chargePerson = (id: number): DrawnPerson | null => {
    // A dog carries its charge on its flank, in the same frame as a person's (feet, facing).
    const body = avatars.get(id) ?? pedView.drawnAs(id)?.root ?? dogView.drawnAs(id);
    return body?.visible ? { x: body.position.x, y: body.position.y, z: body.position.z, yaw: body.rotation.y } : null;
  };
  /**
   * Where a sprayer's fire goes: from their gun's nozzle at the hip into the crosshair's line (the server burns
   * along that line, flameOrigin), to the first wall or the end of its range. Ours aims where we aim; anyone else's
   * where their gun points. Null if they aren't drawn.
   */
  const flameRange = WEAPONS[Weapon.Flamethrower]!.range;
  const stream = (id: number): { length: number; ground: number } | null => {
    const at = drawnAt(id);
    if (!at || !weapons.muzzle(id, flameNozzle) || !weapons.pointing(id, flameDir)) return null;
    const mine = id === playerId ? predictor?.state : undefined;
    const yaw = mine ? input.yaw : Math.atan2(-flameDir.x, -flameDir.z);
    const pitch = mine ? input.pitch : Math.asin(Math.max(-1, Math.min(1, flameDir.y)));
    const o = flameOrigin(at.x, at.y, at.z, yaw, pitch, mine ? aimHeight(mine) : AIM_HEIGHT);
    const ray = aimRay(at.x, at.y, at.z, yaw, pitch);
    const wall = sim.physics.raycast(o.x, o.y, o.z, ray.dx, ray.dy, ray.dz, flameRange);
    const reach = wall?.t ?? flameRange;
    flameDir.set(o.x + ray.dx * reach - flameNozzle.x, o.y + ray.dy * reach - flameNozzle.y, o.z + ray.dz * reach - flameNozzle.z);
    const length = flameDir.length();
    if (length < 0.1) return null;
    flameDir.divideScalar(length);
    return { length, ground: sim.physics.carGround(flameNozzle.x, flameNozzle.z).y };
  };
  /**
   * This frame's fire: a stream from each flamethrower spraying (ours as predicted, everyone else's as the server
   * says), stopped by the first wall, and flames on everyone burning. Noted for the sounds too.
   */
  /** How close a dog comes before its sounds are fetched (m). */
  const DOG_SOUNDS_NEAR = 25;
  /** A burning dog's fire runs along its back, so it needs the dog's facing. */
  const dogFire = (id: number): { yaw: number } | undefined => (isDogId(id) ? { yaw: dogView.drawnAs(id)?.rotation.y ?? 0 } : undefined);
  const flames = (dt: number): void => {
    const spraying = new Set(serverFlaming);
    spraying.delete(playerId);
    const mine = predictor?.state;
    if (localTick - localFlamed <= 2 && mine && !mine.vehicle && selfSnap?.weapon === Weapon.Flamethrower) spraying.add(playerId);
    flameSounds = [];
    burnSounds = [];
    streams.clear();
    for (const id of spraying) {
      const s = stream(id);
      if (s) streams.set(id, { x: flameNozzle.x, y: flameNozzle.y, z: flameNozzle.z, dx: flameDir.x, dy: flameDir.y, dz: flameDir.z, length: s.length });
      if (!s || flameNozzle.distanceTo(camera.position) > 160) continue;
      fx.flame(id, flameNozzle.x, flameNozzle.y, flameNozzle.z, flameDir.x, flameDir.y, flameDir.z, s.length, s.ground, dt, camera);
      flameSounds.push({ id, x: flameNozzle.x, y: flameNozzle.y, z: flameNozzle.z, dx: 0, dy: 0, dz: 0 });
    }
    const burning = new Set<number>();
    for (const id of serverBurning) {
      const at = drawnAt(id);
      if (!at || at.distanceTo(camera.position) > 120) continue;
      burning.add(id);
      // Someone who just went down burning: their body's fire (burn-view.ts) takes over from here.
      if (burnBody(id)?.dead) continue;
      fx.burnBody(id, at.x, at.y, at.z, dt, dogFire(id));
      burnSounds.push({ id, x: at.x, y: at.y + (isDogId(id) ? 0.4 : 1), z: at.z, dx: 0, dy: 0, dz: 0 });
    }
    for (const f of throwablesView.fireSounds(buffer.latestTick)) if (Math.hypot(f.x - camera.position.x, f.z - camera.position.z) < 60) burnSounds.push({ ...f, dx: 0, dy: 0, dz: 0 });
    for (const f of buildingFireView?.sounds() ?? []) if (Math.hypot(f.x - camera.position.x, f.z - camera.position.z) < 60) burnSounds.push({ ...f, dx: 0, dy: 0, dz: 0 });
    // A body in a flamethrower's stream catches too.
    if (spraying.size) {
      for (const b of ragdolls.bodies()) {
        const id = Number(b.key.slice(1));
        if (burns.burning(id)) continue;
        for (const sprayer of spraying) {
          const s = streams.get(sprayer);
          if (s && inStream(s, b.x, b.y, b.z)) {
            burns.ignite(id);
            break;
          }
        }
      }
    }
    screamers = burns.update(burning, dt);
    for (const c of burns.bodies) {
      const at = burnBody(c.id)?.root.position;
      if (at && c.t < CORPSE_FLAME) burnSounds.push({ id: -1 - c.id, x: at.x, y: at.y + 0.3, z: at.z, dx: 0, dy: 0, dz: 0 });
    }
    // A body lying in a Molotov's fire catches too.
    const pools = throwablesView.fireSpots();
    if (pools.length) {
      for (const b of ragdolls.bodies()) {
        const id = Number(b.key.slice(1));
        if (burns.burning(id)) continue;
        if (pools.some((f) => Math.hypot(b.x - f.x, b.z - f.z) < f.radius && Math.abs(b.y - f.y) < 1.2)) burns.ignite(id);
      }
    }
    fx.keepFlames(spraying, burning);
    debug.flaming = [...spraying];
    debug.burning = [...burning];
  };
  /** In a tank: the local tick the main gun is loaded again (the server's clock, mirrored) and the coax's next round. */
  let cannonLoaded = 0;
  /** The destroyer's 5-inch drum as we fire it (warship-guns.ts), for the readout and our predicted rounds. */
  const mk45Loader = newMk45Loader();
  /** Our battery gun's ready rack, mirrored from the server's rule for the readout and the muzzle flash (coastal-guns.ts). */
  const coastalRack = newCoastalGunRack();
  /** The Phalanx's barrel heat as the server keeps it (warship-mounts.ts), for its gunner's readout and sound. */
  const phalanxHeatLocal = newPhalanxHeat();
  /** The missile station's mode as the server keeps it (warship-missiles.ts): our reload presses there cycle it the same way. */
  let missileModeLocal: number = MissileMode.Land;
  let nextCoax = 0;
  /** The local tick the speargun is loaded again: a shot is drawn at once and the server's shot then says where it stopped. */
  let nextLocalSpear = 0;
  let localTick = 0;
  let shotsSeen = 0;
  /** Recent mispredictions of our own position (see onSnapshot), for test diagnostics. */
  const corrections: { tick: number; ack: number; dx: number; dz: number; pending: number; at: number[] }[] = [];
  /** The server's trace of our latest shot, for test diagnostics. */
  let lastOwnShot: { tick: number; from: number[]; to: number[]; target: number } | null = null;
  let playerId = 0;
  let status = 'connecting';
  let lastSnapshotAt = 0;
  /** Our estimate of the server's current tick (fractional). Knocks are stamped and tumbles timed with it. */
  const serverTick = (): number => buffer.latestTick + (performance.now() - lastSnapshotAt) / 1000 / TICK_DT;
  sim.clock = () => Math.round(serverTick());
  destructionView.tickNow = serverTick;
  landTopples = () => {
    if (!toppleLands.size) return;
    const now = serverTick();
    for (const [index, at] of toppleLands) {
      if (now < at) continue;
      // (One of Miami's that is shelved, the client away from Miami: it lands when it is cut here again.)
      if (index >= POLY_INDEX && !sim.destruction.building(index)) continue;
      toppleLands.delete(index);
      if (!sim.landTopple(index)) continue;
      // Seen as it happens (not caught up on joining): dust along the field and the roar of it.
      const live = now - at < 30;
      collapseView?.landed(index, live);
      const m = sim.destruction.field(sim.destruction.building(index)!);
      if (live && m) audio.masonryBreak({ x: m.x, y: 1, z: m.z }, 40, 1);
    }
  };
  let snapshotCount = 0;

  /** The room we're in and the token that takes our player back after a drop. */
  let roomId = join.room;
  let resume = join.resume ?? '';
  let reconnectTries = 0;
  let reconnectTimer = 0;
  /** Tests: how long the next reconnect waits at least (ms), standing in for a page frozen that long. */
  let holdReconnect = 0;
  let ended = false;
  // The menu button opens the settings card (Resume, Leave room); the police switch there is the same one P flips.
  const settings = new SettingsMenu(() => end());
  const controlsScreen = new ControlsScreen(() => touchUi);
  const badge = new RoomBadge(() => settings.toggle(), () => requestControls());
  if (!loadControlsHintSeen()) {
    saveControlsHintSeen();
    disposers.push(showControlsHint(touchUi));
  }
  settings.addAction({
    id: 'controls',
    title: 'Controls',
    detail: touchUi ? 'Every button, by what you are doing.' : 'Every key and button, by what you are doing. F1 opens it any time.',
    feature: true,
    onClick: () => {
      settings.close();
      controlsScreen.open();
    },
  });
  // Friends (signed-in players): a Friends row in the menu, and invites as a toast whose Join moves us to that room.
  const friendsUi = new InGameFriends({ settings, onJoin: (room) => end(undefined, room), here: () => roomId });
  const policeSwitch = settings.addToggle({
    id: 'police',
    title: 'Police',
    detail: 'Off: officers and patrol cars carry on as bystanders. On: crimes give you a wanted level and they come after you.',
    key: 'P',
    onChange: (on) => {
      if (on === policeOn) return;
      savePolicePreference(on);
      input.pressPolice();
    },
  });
  // The speedometer's unit (speedometer.ts): mph unless switched to km/h, saved in this browser.
  let speedUnit = loadSpeedUnit();
  const unitSwitch = settings.addToggle({
    id: 'speed-unit',
    title: 'Speed in km/h',
    detail: 'The speedometer shows km/h instead of mph.',
    onChange: (on) => {
      speedUnit = on ? 'kmh' : 'mph';
      saveSpeedUnit(speedUnit);
      unitSwitch.set(on);
    },
  });
  unitSwitch.set(speedUnit === 'kmh');
  settings.addAction({
    id: 'credits',
    title: 'Credits',
    detail: 'The artists and projects behind the game’s models, sounds and code.',
    onClick: () => {
      settings.close();
      showCredits();
    },
  });
  // Photo mode (photo-mode.ts): the view freezes, a free camera takes over and the shutter saves what the canvas shows.
  /** The tick the world is held at while photo mode is on, and the health it opened with (a hit ends it). */
  let photoTick = 0;
  let photoHealth = 0;
  /** Set by a shutter press: the next drawn frame is copied to a picture right after it renders, in the same task. */
  let photoShot: ((blob: Blob | null) => void) | null = null;
  const photoEuler = new THREE.Euler();
  const photo = new PhotoMode({
    touch: touchUi,
    blocked: () => {
      if (!selfSnap || !predictor?.state) return 'Photo mode opens once you are in the game';
      if (selfSnap.health <= 0 || selfSnap.down) return 'You can’t take photos while down';
      if (droneNow) return 'Land the drone first';
      const craft = predictor.vehicle;
      if (craft && isAircraft(craft)) return 'Not while flying';
      if (predictor.state.vehicle && Math.abs(predictor.state.speed ?? 0) > 8) return 'Slow down first';
      if (casinoUi.seat >= 0 || casinoUi.playingRoulette) return 'Finish the hand first';
      return null;
    },
    pose: () => {
      photoEuler.setFromQuaternion(camera.quaternion, 'YXZ');
      const at = predictor?.state;
      return {
        camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw: photoEuler.y, pitch: photoEuler.x, fov: camera.fov },
        origin: { x: at?.x ?? camera.position.x, y: at?.y ?? camera.position.y, z: at?.z ?? camera.position.z },
      };
    },
    grabPointer: () => input.grabPointer(),
    changed: (active) => {
      // Nothing the player held goes on under it: let go of every key, and send no movement while it is open.
      input.releaseAll();
      if (active) {
        buffer.hold();
        photoTick = lastEstimatedTick;
        photoHealth = selfSnap?.health ?? 0;
      } else {
        buffer.release();
        photoShot?.(null);
        photoShot = null;
      }
    },
    capture: () => new Promise<Blob | null>((resolve) => {
      photoShot?.(null);
      photoShot = resolve;
    }),
  });
  input.onPhoto = () => photo.toggle();
  settings.addAction({
    id: 'photo',
    title: 'Photo mode',
    detail: 'Freeze your view, fly a camera and take a picture to save or share. The world carries on, so stay somewhere safe.',
    onClick: () => {
      settings.close();
      photo.enter();
    },
  });
  // The kill cam (kill-cam.ts): after a death the last seconds replay from the held snapshot buffer, with who did it.
  const killCam = new KillCam();
  const killUi = new KillCamUi(touchUi);
  /** The replay is on screen (the buffer is held and the HUD hidden): the next frame without one lets go. */
  let killShown = false;
  /** The kill cam is off for everyone until it is reworked (docs/PLAN.md, "Kill cam: parked"): `?killcam` brings it back for testing. */
  const killCamEnabled = killCamAllowed(location.search);
  let killCamOn = killCamEnabled && (loadKillCamPreference() ?? true);
  const killEye = new THREE.Vector3();
  const killLook = new THREE.Vector3();
  const killOut = new THREE.Vector3();
  const killSwitch = killCamEnabled ? settings.addToggle({
    id: 'killcam',
    title: 'Kill cam',
    detail: 'After you die, replay your last seconds from behind you and see who did it.',
    onChange: (on) => {
      killCamOn = on;
      saveKillCamPreference(on);
      killSwitch.set(on);
      if (!on) killCam.cancel();
    },
  }) : { set: () => {} };
  killSwitch.set(killCamOn);
  /** Whether the player has never chosen: a Zombie Survival room (deaths come in bunches) then starts with it off. */
  const killCamUnchosen = killCamEnabled && loadKillCamPreference() === null;
  /** Whether the server has the police against us, as the last snapshot showed (they start off). */
  let policeOn = false;
  /** Whether this player's saved choice has been carried to the server yet (once per join). */
  let policeSynced = false;
  // P is the same switch: remember what it makes of it.
  input.onPolice = () => {
    // Carrying smuggled packages holds the police on (the server ignores the switch): say so, and keep the saved choice.
    if (smuggleCarried(playerId) > 0) {
      hud.say(POLICE_HELD_NOTE.text, POLICE_HELD_NOTE.ms);
      return;
    }
    savePolicePreference(!policeOn);
  };
  const syncPolice = (wanted: { phase: string } | undefined): void => {
    if (!wanted) return;
    const server = wanted.phase !== 'off';
    if (!policeSynced) {
      policeSynced = true;
      // A new player starts with the police off: switch them on again if that is what the player chose last time.
      if (policeSyncPress(loadPolicePreference(), server)) input.pressPolice();
    } else if (server !== policeOn && performance.now() - smuggleSaidAt > 4000) {
      // (Not over a smuggling line: taking a package switches them on, and selling it back off, and that line says so.)
      hud.say(server ? 'POLICE ON' : 'POLICE OFF');
    }
    policeOn = server;
    policeSwitch.set(server);
  };
  const events: ConnectionEvents = {
    onHello(id, _tick, hello) {
      // The CDN client and the server deploy apart: a different Miami data build means different colliders, so take
      // the new page (as for a protocol mismatch), unless we just did and it didn't help.
      if (miamiDataMismatch(hello)) {
        if (sessionStorage.getItem('reloadedForMiamiData')) return end({ kind: 'version' });
        sessionStorage.setItem('reloadedForMiamiData', '1');
        saveRejoin({ room: hello.room });
        location.reload();
        return;
      }
      dayClock = hello.day;
      // Whether Miami's polygon buildings can be destroyed here (the room's option): the prediction does as the server.
      if (!hello.miamiDestruction) dropMiamiPoly();
      miamiDestruction = sim.miamiDestruction = hello.miamiDestruction;
      // A fresh player in a world we were already drawing. If the server restarted (its clock went back), the room's
      // destruction and NPCs reset too: start over from a clean page, straight back into this room. If only our grace
      // ran out (the page was frozen too long to answer), it's the same world: carry on as the new player.
      if (playerId !== 0 && !hello.resumed && hello.tick < buffer.latestTick) {
        saveRejoin({ room: hello.room });
        location.reload();
        return;
      }
      // A new socket: the server forgot what the old one queued, so start prediction over (as the new player, if we
      // got one: the old one is gone from the room).
      if (playerId !== 0) {
        predictor = null;
        if (id !== playerId) sim.removePlayer(playerId);
      }
      playerId = id;
      roomId = hello.room;
      resume = hello.resume;
      reconnectTries = 0;
      badge.joined(hello.roomName, hello.capacity, hello.name);
      settings.setRoom(hello.roomName);
      friendsUi.signedIn(hello.account ? hello.name : null);
      // A new player starts with the police off again: the saved choice is carried over once more.
      policeSynced = false;
      policeOn = false;
      // Zombie notices belong to zombie rooms; a Free Roam room's (an idle game nobody plays) would sit on screen for good.
      zombieRoom = hello.mode === 'zombies';
      storeUi.enabled = !zombieRoom;
      if (killCamUnchosen) {
        killCamOn = !zombieRoom;
        killSwitch.set(killCamOn);
      }
      zombieShop.show(zombieRoom);
      if (!zombieRoom) zombieUi.update(null);
      // ?military starts a fresh character at the base: look the way it faces, across the motor pool to the helipads.
      if (join.mode === 'military' && !hello.resumed) input.yaw = BASE_SPAWN.yaw;
      // A place link (?at=) starts a fresh character facing what's there: look the same way.
      if (join.at && !hello.resumed) {
        const place = resolvePlace(layout, join.at);
        if (place) input.yaw = place.yaw;
        else console.warn(`?at=${join.at}: no such place (try ?at=list); starting at the usual spot`);
      }
      // Remembered for this tab only, so a reload (or iOS discarding the tab) comes back to the same player.
      saveRejoin({ room: hello.room, resume: hello.resume });
      try { sessionStorage.removeItem('reloadedForVersion'); } catch { /* storage off */ }
      // Everyone sees the look this browser saved (the server checks it and sends it round).
      connection.sendLook(myLook);
      status = 'connected';
    },
    onSnapshot(snapshot) {
      snapshotCount++;
      looks.keepOnly(snapshot.players);
      badge.players(snapshot.players.length);
      lastSnapshotAt = performance.now();
      // The smuggling run's buyer stands on his boat's deck, drawn with the pedestrians (he isn't one on the server).
      const buyerPed = smuggleView.buyerPed();
      buffer.push(snapshot.tick, snapshot.players, snapshot.vehicles, buyerPed ? [...snapshot.peds, buyerPed] : snapshot.peds, snapshot.marine, snapshot.helis ?? [], snapshot.dogs ?? []);
      // For tests: every dog seen in flight, straight off the wire (a slow frame can skip a whole throw).
      if (snapshot.dogs) for (const d of snapshot.dogs) if (d.act === DogAct.Thrown) dogsThrownSeen.add(d.id);
      heliSnap = { tick: snapshot.tick, helis: snapshot.helis ?? [] };
      // Traffic that left the map (or a cleared wreck) leaves our prediction's world too.
      if (sim.vehicles.size > snapshot.vehicles.length || snapshot.vehicles.some((v) => !sim.vehicles.has(v.id))) {
        const live = new Set(snapshot.vehicles.map((v) => v.id));
        for (const id of [...sim.vehicles.keys()]) if (!live.has(id)) sim.removeVehicle(id);
      }
      // Chunk losses first, so replaying our inputs sees the same walls the server did.
      const fell = sim.applyDestroyed(snapshot.chunks);
      // Joining late catches up on old damage: mounds, but no dust for floors that fell before we came; a polygon
      // building it cuts is handed over to the prediction at once (PolySession.oldDamage).
      if (fell.length) collapseView?.fell(fell, snapshotCount > 5);
      if (fell.length && snapshotCount <= 5) polySession.oldDamage();
      wallScars.fell(fell);
      // The first few snapshots catch a joiner up on windows broken before they came: no shards or sound for those.
      // Rounds that stopped in a window hole it where they hit; then the panes' levels (holed, webbed, gone, mended).
      glassView.shots(snapshot.shots);
      if (snapshot.glass?.length) {
        const heard = glassView.apply(snapshot.glass, snapshotCount > 5);
        if (snapshot.glass.length) refreshDoorGlass();
        audio.glass(heard.breaks);
        for (const at of heard.cracks.slice(0, 3)) audio.glassHit(at);
      }
      lastVehicles = snapshot.vehicles;
      for (const s of carGlass.sync(snapshot.vehicles.filter((v) => !isBoat(v)), snapshot.shots, snapshotCount > 5)) audio.carGlass(s, s.shattered);
      // A shotgun's pellets in someone's torso from close by tear one bloody mess instead of a pattern of holes.
      const messes = new Map<string, { from: readonly number[]; to: number[]; n: number }>();
      if (wounds) {
        for (const shot of snapshot.shots) {
          if (!shot.target || shot.head || (shot.zone ?? 0) !== 0) continue;
          const id = `${shot.shooter}:${shot.target}`;
          const m = messes.get(id) ?? { from: shot.from, to: [0, 0, 0], n: 0 };
          m.to = [m.to[0]! + shot.to[0], m.to[1]! + shot.to[1], m.to[2]! + shot.to[2]];
          m.n++;
          messes.set(id, m);
        }
        for (const [id, m] of messes) {
          if (m.n < MESS_PELLETS || Math.hypot(m.to[0]! / m.n - m.from[0]!, m.to[2]! / m.n - m.from[2]!) > MESS_RANGE) messes.delete(id);
        }
        for (const [id, m] of messes) {
          const target = Number(id.split(':')[1]);
          wounds.hit(ragdolls, bodyKey(target, snapshot), m.from, [m.to[0]! / m.n, m.to[1]! / m.n, m.to[2]! / m.n], true);
        }
      }
      burstIndex.clear();
      for (const shot of snapshot.shots) {
        shotsSeen++;
        if (shot.target) {
          debug.hits.push({ shooter: shot.shooter, target: shot.target, head: shot.head, zone: shot.zone ?? 0, sever: !!shot.sever });
          if (debug.hits.length > 30) debug.hits.shift();
        }
        ragdolls.shot({ tick: snapshot.tick, target: shot.target, from: shot.from, to: shot.to, head: shot.head });
        const sdx = shot.to[0] - shot.from[0];
        const sdy = shot.to[1] - shot.from[1];
        const sdz = shot.to[2] - shot.from[2];
        const slen = Math.hypot(sdx, sdy, sdz) || 1;
        const dir = [sdx / slen, sdy / slen, sdz / slen] as const;
        const flat = Math.hypot(dir[0], dir[2]) || 1;
        // A player hit in a car seat: their head and chest are thrown the way the round flew (seat-reaction.ts), from this
        // event alone, so everyone who saw it poses them the same (#783).
        if (shot.seated && shot.target && shot.car !== undefined) {
          const hitCar = sim.vehicles.get(shot.car);
          if (hitCar) seatHits.set(shot.target, { car: shot.car, push: pushInCar(dir, hitCar.yaw), at: performance.now() });
        }
        // A round that comes down on the bay (not into a person or a car): a small spout and a plop where it meets the surface.
        if (!shot.target && !shot.seated && shot.car === undefined) shotSplash(shot.from, shot.to);
        if (gore && shot.target) {
          fx.spray(shot.to[0], shot.to[1], shot.to[2], dir[0] / flat, dir[2] / flat, (shot.head ? 1.8 : 1) * gore.profile.spray);
          // Someone hit in their seat bleeds in the cabin (car-glass-view.ts), not on the road under the door (#783).
          if (bleedsOnGround(shot)) gore.hit(shot.to, dir, shot.head);
          if (wounds && !messes.has(`${shot.shooter}:${shot.target}`)) wounds.hit(ragdolls, bodyKey(shot.target, snapshot), shot.from, shot.to);
          // A killing round to a head or a limb: it comes off once the body goes down here.
          const part = shot.sever && shot.zone ? zonePart(shot.zone) : null;
          if (dismember && part) dismember.call(bodyKey(shot.target, snapshot), part, dir, part === 'head' ? 1 : 1.2);
        } else if (gore && shot.seated) {
          // A traffic driver shot through the glass: blood in the cabin, and a head gone with a killing headshot.
          fx.spray(shot.to[0], shot.to[1], shot.to[2], dir[0] / flat, dir[2] / flat, (shot.head ? 1.8 : 1) * gore.profile.spray);
          if (shot.car !== undefined && shot.sever && shot.head) drivers.behead(shot.car);
          // Which way the round was flying in the car's frame: the driver goes down that way.
          const hitCar = shot.car !== undefined ? sim.vehicles.get(shot.car) : undefined;
          if (hitCar) drivers.push(hitCar.id, { x: dir[0] * Math.cos(hitCar.yaw) - dir[2] * Math.sin(hitCar.yaw), z: dir[0] * Math.sin(hitCar.yaw) + dir[2] * Math.cos(hitCar.yaw) });
        } else if (gore && !shot.target && bleedWhale(shot.from, shot.to)) {
          // Into a whale or the giant squid: a puff of blood where it went in, nothing more (they can't be killed).
        } else if (gore && !shot.target && waterBlood.bullet(shot.to[0], shot.to[1], shot.to[2], drawnAnimals)) {
          // Into a shark, dolphin or manatee: blood in the water, and a trail behind it.
        } else if (gore && !shot.target) {
          // The server traces only the living: a round through a body lying in the street is ours to find.
          const dead = ragdolls.traceDead(shot.from, shot.to);
          if (dead) {
            fx.spray(dead.at.x, dead.at.y, dead.at.z, dir[0] / flat, dir[2] / flat, gore.profile.spray);
            gore.hit([dead.at.x, dead.at.y, dead.at.z], dir, dead.part === 'head');
            wounds?.hit(ragdolls, dead.key, shot.from, shot.to);
            if (dismember && !TORSO_PARTS.has(dead.part)) dismember.cut(ragdolls, dead.key, dead.part, dir);
          }
        }
        // A gun on an aircraft: a glowing round streaks out from its muzzle (ours too: nothing draws it before the server's word).
        lastShotAt.set(shot.shooter, performance.now());
        const gunship = gunshipOf(shot.shooter, snapshot);
        if (gunship) {
          const n = burstIndex.get(shot.shooter) ?? 0;
          if (gunship.robot) tracers.add(gunship.muzzle, shot.to);
          else {
            burstIndex.set(shot.shooter, n + 1);
            gunRounds.add(gunship.muzzle, shot.to, Math.min(n * gunship.interval * TICK_DT, 0.1));
          }
          fx.muzzleFlash(gunship.muzzle[0], gunship.muzzle[1], gunship.muzzle[2], dir[0], dir[1], dir[2], gunship.interval >= 3 || (n === 0 && snapshot.tick % 8 < 2));
          if (shot.shooter === playerId) {
            lastOwnShot = { tick: snapshot.tick, from: shot.from, to: shot.to, target: shot.target };
            if (shot.target) hud.marker(shot.head);
          }
        } else if (shot.shooter === playerId) {
          // Our own tracers were drawn when we fired; the server's word only adds the hit marker.
          lastOwnShot = { tick: snapshot.tick, from: shot.from, to: shot.to, target: shot.target };
          if (shot.target) hud.marker(shot.head);
        } else {
          weapons.fire(shot.shooter);
          tracers.add(tracerFrom(shot.shooter, shot.from), shot.to);
          if (!shot.target) roundEnded(shot.from, shot.to);
        }
      }
      rocketsView.sync(snapshot.rockets ?? [], playerId);
      // Screenshots can pin what's thrown and burning (a fire held at one age), so a slow renderer can frame it.
      const pinned = debug.throwPin;
      throwablesView.sync(pinned ? pinned.thrown : snapshot.thrown ?? [], pinned ? pinned.fires.map((f) => ({ ...f, tick: snapshot.tick - f.age })) : snapshot.fires ?? [], playerId, snapshot.tick);
      {
        const winding = new Set(snapshot.winding ?? []);
        for (const id of winding) if (id !== playerId && !windingNow.has(id)) weapons.windUp(id, true);
        for (const id of windingNow) if (id !== playerId && !winding.has(id)) weapons.threw(id);
        windingNow = winding;
      }
      flaresView.sync(snapshot.flares ?? [], snapshot.tick);
      smokeView.sync(snapshot.smoke ?? [], snapshot.tick);
      chargesView.sync(snapshot.charges ?? []);
      for (const m of snapshot.mags ?? []) ownMags[m.weapon] = m.rounds;
      dronesView.sync(snapshot.drones ?? []);
      robotsView.sync(snapshot.drones ?? []);
      threats = snapshot.threats ?? [];
      smokeScreens = snapshot.smoke ?? [];
      serverFlaming = new Set(snapshot.flaming ?? []);
      serverBurning = new Set(snapshot.burning ?? []);
      for (const b of snapshot.blasts) {
        blastsSeen.push({ x: b.x, y: b.y, z: b.z, tick: snapshot.tick });
        if (blastsSeen.length > 16) blastsSeen.shift();
        fx.blast(b.x, b.y, b.z, camera, sim.physics.carGround(b.x, b.z).y);
        wallScars.blast(b.x, b.y, b.z);
        // A HIMARS warhead (one of its rockets came down here): the bigger blast on top.
        if (rocketsView.landed.some((l) => Math.hypot(l.x - b.x, l.z - b.z) < 12)) fx.heavyBlast(b.x, b.y, b.z, camera, sim.physics.carGround(b.x, b.z).y);
        // A torpedo going off under a hull or on the bottom: a tall column of white water over it.
        if (rocketsView.torpedoes.some((l) => Math.hypot(l.x - b.x, l.z - b.z) < 12)) fx.splash(b.x, b.z, 6);
        ragdolls.blast({ tick: snapshot.tick, x: b.x, y: b.y, z: b.z });
      }
      for (const id of snapshot.squashed ?? []) {
        if (gore) ragdolls.crush(id, snapshot.tick);
        const at = whereIs(id, snapshot);
        if (at) audio.bodyCrush(at);
      }
      // Traffic drivers out through the glass: their ragdolls fly with the throw, and the windscreen goes with a crash.
      const nowS = performance.now() / 1000;
      for (const [id, t] of pedThrows) if (nowS - t.at > PED_THROW_SECONDS) pedThrows.delete(id);
      for (const e of snapshot.ejected ?? []) {
        pedThrows.set(e.id, { launch: { vx: e.vx, vz: e.vz, vy: e.vy, eject: true }, at: nowS });
        const at = whereIs(e.id, snapshot);
        if (at) audio.windscreenThrow({ x: at.x, y: at.y + 1, z: at.z });
      }
      for (const id of snapshot.splatted ?? []) {
        if (gore) ragdolls.splat(id, snapshot.tick);
        const at = whereIs(id, snapshot);
        if (at) audio.bodySplat(at);
      }
      bags.set(snapshot.drops ?? []);
      pickupsView.sync(snapshot.pickups ?? [], snapshot.players.find((q) => q.id === playerId)?.owned ?? 0);
      treasureView.sync(snapshot.treasures ?? []);
      // Whoever a punch or a melee blow lands on flinches: a player through their clips, a pedestrian through theirs.
      const flinch = (id: number) => {
        if (snapshot.peds.some((p) => p.id === id)) pedView.flinch(id);
        else locomotion.get(id)?.flinch();
      };
      for (const s of snapshot.swings ?? []) {
        // A dog's bite: its snarl and the snap of its jaws on whoever it caught, who flinches.
        if (isDogId(s.attacker)) {
          const at = s.kind === 'person' ? whereIs(s.target, snapshot) : null;
          if (at) audio.dogBite(at);
          if (s.kind === 'person') flinch(s.target);
          continue;
        }
        // A street fighter's punch: the swing as it's thrown (landing after the server's wind-up), the thud as it lands.
        if (snapshot.peds.some((p) => p.id === s.attacker)) {
          if (s.kind === 'swing') pedView.punch(s.attacker, PUNCH_WINDUP * TICK_DT);
          const at = s.kind === 'person' ? whereIs(s.target, snapshot) : null;
          if (at) audio.punch(at);
          if (s.kind === 'person') flinch(s.target);
          continue;
        }
        // The head-stomp finisher begins: both play the timeline from here (the head bursts when the kill arrives).
        if (s.kind === 'stomp') {
          stomps.start(s.attacker, s.target);
          stompsSeen++;
          if (s.attacker === playerId) stompLock = 0;
          continue;
        }
        const stomped = s.kind === 'person' && s.sever === HitZone.Head && isDogId(s.target) && stomps.has(s.attacker);
        const weapon = snapshot.players.find((p) => p.id === s.attacker)?.weapon ?? 0;
        if (s.kind === 'swing') {
          // Ours started the moment we pressed.
          if (s.attacker === playerId) continue;
          weapons.swing(s.attacker);
          // Bare-handed at a dog, the swing is a kick.
          if (weapon === Weapon.Fists && isDogId(s.target)) {
            kickSeen = true;
            locomotion.get(s.attacker)?.kick(PUNCH_WINDUP * TICK_DT);
          } else if (weapon === Weapon.Fists) locomotion.get(s.attacker)?.punch(PUNCH_WINDUP * TICK_DT);
          const at = whereIs(s.attacker, snapshot);
          if (at) audio.swing(weapon, at, false);
          continue;
        }
        if (s.attacker === playerId && s.kind === 'person') hud.marker(false);
        const at = whereIs(s.target, snapshot, s.kind === 'vehicle');
        // A killing sword cut: off with a head or a limb, swung across from the attacker.
        const cutPart = s.sever !== undefined ? zonePart(s.sever) : null;
        const from = cutPart ? whereIs(s.attacker, snapshot) : null;
        if (dismember && cutPart && at && from) {
          const h = Math.hypot(at.x - from.x, at.z - from.z) || 1;
          dismember.call(bodyKey(s.target, snapshot), cutPart, [(at.x - from.x) / h, stomped ? -0.4 : 0.2, (at.z - from.z) / h], stomped ? STOMP_BURST_FORCE : 0.8);
        }
        if (stomped && at) stompGore(at.x, at.y, at.z, from ? (at.x - from.x) : 0, from ? (at.z - from.z) : 0);
        if (at) audio.meleeHit(weapon, at, s.kind === 'vehicle');
        if (s.kind === 'person') flinch(s.target);
      }
      // Pilots firing an aircraft's gun: their rounds sound like it (and drift with it), not like the carbine in their hands.
      let gunners: Map<number, AircraftGunner> | undefined;
      if (snapshot.shots.length) {
        for (const shot of snapshot.shots) {
          if (gunners?.has(shot.shooter)) continue;
          const who = snapshot.players.find((p) => p.id === shot.shooter);
          const vid = who?.vehicle;
          const craft = vid ? snapshot.vehicles.find((v) => v.id === vid) : undefined;
          // The destroyer's Phalanx is a real Gatling's burst (phalanx), her 25 mm guns a chain gun.
          const shipGunMount = craft && isDestroyer(craft) ? shipMount(craft, who?.seat) : null;
          if (shipGunMount) {
            (gunners ??= new Map()).set(shot.shooter, { id: shot.shooter, gun: shipGunMount === PHALANX ? 'phalanx' : 'chain', vx: 0, vy: 0, vz: 0 });
            continue;
          }
          if (!craft || !isAircraft(craft)) continue;
          const door = !!who?.seat && !!doorGun(craft, who.seat);
          if (!door && (who?.seat || !aircraftGun(craft))) continue;
          const vel = airVelocity(craft);
          (gunners ??= new Map()).set(shot.shooter, { id: shot.shooter, gun: door ? 'minigun' : isJet(craft) ? 'cannon' : 'chain', vx: vel.x, vy: vel.y, vz: vel.z });
        }
      }
      // Robot dogs' pilots firing its gun: a machine gun's sound from the robot, and ours the moment it's confirmed.
      let robotGunners: Set<number> | undefined;
      for (const shot of snapshot.shots) {
        if (gunners?.has(shot.shooter) || robotGunners?.has(shot.shooter)) continue;
        if (!snapshot.drones?.some((d) => d.owner === shot.shooter && d.kind === DroneKind.Robot && d.state === DroneState.Flying)) continue;
        (robotGunners ??= new Set()).add(shot.shooter);
      }
      // Tank crews firing the coax keep its own machine-gun sound, not the carbine's.
      let coaxGunners: Set<number> | undefined;
      for (const shot of snapshot.shots) {
        if (coaxGunners?.has(shot.shooter) || gunners?.has(shot.shooter)) continue;
        const vid = snapshot.players.find((p) => p.id === shot.shooter)?.vehicle;
        const car = vid ? snapshot.vehicles.find((v) => v.id === vid) : undefined;
        if (car && isTank(car)) (coaxGunners ??= new Set()).add(shot.shooter);
      }
      audio.snapshot(gunners || coaxGunners || robotGunners ? { ...snapshot, ...(gunners && { gunners }), ...(coaxGunners && { coaxGunners }), ...(robotGunners && { robotGunners }) } : snapshot, playerId);
      const self = snapshot.players.find((p) => p.id === playerId);
      if (!self) return;
      selfSnap = self;
      predictor ??= new Predictor(sim, playerId);
      const was = predictor.state ? { x: predictor.state.x, z: predictor.state.z } : null;
      predictor.reconcile({ ...self }, snapshot.vehicles, snapshot.ack, snapshot.bridges && { states: snapshot.bridges, tick: snapshot.tick }, snapshot.drones);
      // A reconcile that moves the raw prediction is a misprediction (no input runs in between). Keep the last
      // few over 3 cm for tests: the netcode e2e prints them when the drawn pose jumps back.
      const now = predictor.state;
      if (was && now && Math.hypot(now.x - was.x, now.z - was.z) > 0.03) {
        corrections.push({ tick: snapshot.tick, ack: snapshot.ack, dx: now.x - was.x, dz: now.z - was.z, pending: predictor.pendingCount, at: [now.x, now.z] });
        if (corrections.length > 20) corrections.shift();
      }
    },
    onCasino(state) {
      if (state.inside !== (casino !== null)) {
        fade.flash();
        // Through a door: the view turns the way the server stood them (into the lobby, or out onto the forecourt), so a
        // key still held walks them on into the room instead of the way the camera looked outside.
        input.yaw = state.inside ? CASINO_ARRIVE.yaw : CASINO_DOOR_EXIT.yaw;
      }
      casino = state.inside ? state : null;
      casinoUi.update(state);
      if (state.inside) {
        if (!casinoRoom) {
          casinoRoom = new CasinoRoom(profile.tier !== 'low', haveAssets ? assets : null, profile.kitTextureSize);
          world.scene.add(casinoRoom.group);
          world.setIndoorFill(CASINO_ROOM_FILL);
          world.setIndoors(true);
          // Nothing outside the room can be seen from in it: pull the far plane in so the city isn't drawn behind the walls.
          camera.far = 80;
          camera.updateProjectionMatrix();
          void interiorLight.load('music-hall').then((env) => {
            if (casinoRoom && env) casinoRoom.setEnvironment(env, 0.55);
          });
        }
        casinoRoom.showTable(state);
      } else if (casinoRoom) {
        casinoRoom.dispose();
        casinoRoom = null;
        world.setIndoors(false);
        world.setIndoorFill(null);
        camera.far = profile.drawDistance * 4;
        camera.updateProjectionMatrix();
      }
    },
    onBank(state) {
      // The robber's line as the teller job starts, for anyone in the branch to hear.
      const site = BANK_SITES[state.site];
      if (!site) return;
      const was = bankStates[site.index];
      if (was && was.teller === 'ready' && state.teller === 'alarm' && predictor?.state && inBankRoom(predictor.state.x - site.dx, predictor.state.z - site.dz)) audio.bankRobbery({ x: BANK_DESK.x + site.dx, z: BANK_DESK.z + site.dz });
      bankStates[site.index] = state;
      if (site.index === 0) bank = state;
      if (site === bankSite) bankUi.update(state);
      // The vault door is in our physics too, so prediction walks through it exactly when the server does.
      sim.physics.setVaultOpen(state.vault === 'open', site.index);
      bankViews.get(site.index)?.show(state);
    },
    onFortGuns(state) {
      fortGunsManned = state.guns;
      fortView?.setGuns(state.guns);
    },
    onTruck(state) {
      // The cab is locked on the run: our prediction refuses to get in exactly when the server does.
      if (truckState?.vehicle) sim.locked.delete(truckState.vehicle);
      if (state.vehicle) sim.locked.add(state.vehicle);
      truckState = state;
      // A truck is out: its guards' and driver's bodies load and reach the GPU now, not as a hitch when it comes near.
      if (state.vehicle) void warmGuards();
      truckUi.update(state);
      looseTruckBags.set(state.loose.map((b, i) => ({ id: 0xf000 + i, x: b.x, y: b.y, z: b.z, cash: b.value })));
    },
    onGear(state) {
      gearUi.update(state);
    },
    onGunStore(state) {
      storeUi.update(state);
    },
    onDrink(state) {
      drunkUi.update(state);
    },
    onDeath(message) {
      if (killCamOn) killCam.begin(message, performance.now(), buffer.latestTick);
    },
    onFishMarket(state) {
      fishUi.update(state);
    },
    onFishing(state) {
      fishingUi.update(state);
      fishingView.setMine(playerId, state);
    },
    onFishingLines(message) {
      fishingView.setLines(message);
    },
    onLooks(message) {
      applyLooks(message.looks);
    },
    onMarket(state) {
      marketUi.update(state);
    },
    onEstate(state) {
      estateUi.update(state);
      shipwreck.setStrongboxOpen(state.safes[WRECK_STRONGBOX.index]?.phase === 'empty');
      estateHouses.show(state.safes);
      palazzo?.show(state.safes);
    },
    onZombie(state) {
      if (zombieRoom) zombieUi.update(state);
    },
    onStunt(event) {
      lastStunt = event;
      stuntUi.show(event);
    },
    onRace(state) {
      raceUi.update(state);
      racesView.show(state);
    },
    onSkydive(state) {
      skydiveUi.update(state);
      skydiveView.show(state.you);
    },
    onCourt(state) {
      hoops.update(state, playerId);
    },
    onBirds(state) {
      birds.update(state);
    },
    onProps(state) {
      propsView.update(state, serverTick());
    },
    onWalls(state) {
      latestWalls = state;
      sim.applyWalls(state.broken, serverTick(), WALL_GRACE);
    },
    onBuildingFire(message) {
      buildingFireView?.apply(message);
    },
    onBounty(message) {
      bountyView.apply(message);
    },
    onSmuggleState(message) {
      onSmuggle(message);
    },
    onRebuild(message) {
      // Buildings standing whole again: chunks, collision and furniture back, rubble gone.
      for (const index of message.buildings) rebuild(index);
    },
    onTopple,
    onSpear(state) {
      spearUi.update(state);
      /** Seconds until the shaft of the newest shot at each animal lands there, which is when its stuck spear shows. */
      const landing = new Map<number, number>();
      for (const shot of state.shots) {
        waterBlood.shot(shot);
        if (shot.parry && shot.shooter === playerId) spearUi.parried();
        // Our own shot was drawn when we fired: move that shaft to where the server says it stopped.
        const drawn = shot.shooter === playerId ? spears.pending(playerId, 1) : null;
        let flight = drawn;
        if (drawn) spears.retarget(drawn, shot.to);
        else {
          const [dx, dy, dz] = [shot.to[0] - shot.from[0], shot.to[1] - shot.from[1], shot.to[2] - shot.from[2]];
          if (shot.shooter !== playerId) weapons.spearFired(shot.shooter, Math.atan2(dy, Math.hypot(dx, dz)));
          flight = spears.launch(shot.shooter, spearFrom(shot.shooter, shot.from), shot.to);
        }
        if (!flight || shot.hit === SpearHit.Miss) continue;
        // It ends in a body: the shaft is gone on landing and the stuck one (or the carcass's) takes over there.
        flight.lodged = true;
        const left = Math.max(0, flight.from.distanceTo(flight.to) / SPEAR_SPEED - flight.age);
        if (shot.hit === SpearHit.Animal) landing.set(shot.target, left);
        else spearFish(shot, left);
      }
      spears.syncLodged(state.stuck, (animal) => landing.get(animal) ?? 0);
    },
    onVolley(state) {
      volley.update(state, playerId);
    },
    onRides(message) {
      // The server's word on every ride: our prediction gets on and off them the way it will.
      const live = new Set(message.rides.map((r) => r.id));
      for (const id of [...sim.rides.keys()]) if (!live.has(id)) sim.rides.delete(id);
      for (const r of message.rides) {
        const mine = sim.rides.get(r.id);
        if (mine) Object.assign(mine, r);
        else sim.rides.set(r.id, { ...r });
      }
    },
    onSkateRun(run) {
      skateUi.update(run, performance.now());
    },
    onClose(reason, code) {
      status = `disconnected: ${reason}`;
      if (ended) return;
      // A deploy: the new server is already taking joins. A new build: this page is stale. Either way reload into
      // the same room (the new page loads the new client), unless we just did and it didn't help.
      if (code === CloseCode.Restarting || code === CloseCode.Version) {
        if (code === CloseCode.Version && sessionStorage.getItem('reloadedForVersion')) return end({ kind: 'version' });
        if (code === CloseCode.Version) sessionStorage.setItem('reloadedForVersion', '1');
        saveRejoin({ room: roomId, resume });
        badge.status('Server restarting…');
        window.setTimeout(() => location.reload(), code === CloseCode.Restarting ? 1500 : 0);
        return;
      }
      if (code === CloseCode.Full) return end({ kind: 'full' });
      if (code === CloseCode.NoRoom) return end({ kind: 'gone' });
      if (code === CloseCode.Replaced) return end({ kind: 'replaced' });
      if (code === CloseCode.Unauthorized) return end({ kind: 'signin' });
      if (code === CloseCode.Unavailable) return end({ kind: 'saves' });
      // The saved code was missing or has changed: forget it, and the home screen asks again.
      if (code === ACCESS_CODE_CLOSE) {
        clearAccessCode();
        return end({ kind: 'access' });
      }
      // Anything else is a drop (lost signal, a backgrounded tab): keep trying while the server holds our player.
      if (reconnectTries >= RECONNECT_TRIES) return end({ kind: 'lost' });
      badge.status('Reconnecting…');
      const tries = reconnectTries++;
      const wait = Math.max(holdReconnect, Math.min(4000, 500 + tries * 500));
      holdReconnect = 0;
      reconnectTimer = window.setTimeout(() => {
        if (ended) return;
        connection = new Connection(serverUrl(), events, { room: roomId, mode: join.mode, resume, ticket: joinTicket, ownerCode: loadOwnerCode() });
        connection.connect();
      }, wait);
    },
  };
  // Opened after the first frame (below).
  // A place link (?at=) rides only on this first Join: a reconnect resumes the character wherever it got to.
  let connection = new Connection(serverUrl(), events, { room: roomId, mode: join.mode, resume, ...(join.at ? { at: join.at } : {}), ticket: joinTicket, ownerCode: loadOwnerCode() });
  /** Leaves the room for the home screen, saying why (nothing when the player chose to). */
  const end = (notice?: HomeNotice, next?: string): void => {
    if (ended) return;
    clearRejoin();
    teardown(true);
    join.onExit(notice, next);
  };

  const debug = {
    get playerId() { return playerId; },
    /**
     * Tests: while true, this page draws nothing (its socket still takes snapshots). e2e players share one machine, and
     * on CI's software renderer a page that keeps drawing took the CPU from another page's join: a second player's first
     * snapshot came 5-11 s later than alone (16-22 s vs 11 s on two cores), past the 30 s wait on a slow runner. Real
     * players each have a machine of their own, so the e2e fixture holds every other page while one joins.
     */
    holdFrames: false,
    /** The Arches dive site: built yet, its triangles; archesNow() finishes the build at once (a slow headless renderer). */
    get arches() { return { ready: underwater.arches.ready, triangles: underwater.arches.triangles() }; },
    archesNow() { underwater.arches.finish(); },
    /** Blackwater Caves: built yet, triangles, how dark at the camera, dive lights lit; cavesNow() finishes the build. */
    get caves() { return { ready: underwater.caves.ready, triangles: underwater.caves.triangles(), dark: underwater.caveDark, lights: diveLights.lit }; },
    cavesNow() { underwater.caves.finish(); },
    /** The tropical keys: which keys' full ground is drawn; cayBuild() builds them all now (screenshots). */
    get cays() { return { near: cays?.nearKeys() ?? [], flora: cays?.flora.counts, mangroves: cays?.mangrove ? { ...cays.mangrove.drawn } : null, creek: cays?.mangrove ? { ...cays.mangrove.creek.drawn } : null, sunbreak: cays?.sunbreak ? { ready: cays.sunbreak.ready, triangles: cays.sunbreak.triangles, tiles: cays.sunbreak.tileCounts, detail: cays.sunbreak.detail?.counts, detailTriangles: cays.sunbreak.detail?.triangles } : null }; },
    caysNow() { cays?.buildAll(); northPointWorks?.buildNow(); stripWorks?.buildNow(); stripDressingView?.buildNow(); stripPools?.buildNow(); seaOats?.plantNow(camera.position.x, camera.position.z); },
    /** Holds Mangrove Key's creek life (leaves, mullet, crabs) at a fixed clock for screenshots, or null for the real one. */
    creekFreeze(t: number | null) { if (cays?.mangrove) cays.mangrove.creek.frozen = t; },
    /** Builds Sawgrass Island's ground round the camera now (screenshots). */
    gladesNow() { glades?.buildAll(camera.position.x, camera.position.z, camera.far); gladesFlora?.plantNow(camera.position.x, camera.position.z); gladesWorks?.buildNow(); },
    get glades() { return glades ? { ...glades.drawn(), flora: gladesFlora?.drawn, pads: gladePads?.drawn ?? 0, works: gladesWorks?.triangles } : null; },
    /** Each airboat's engine load (the throttle, spooled) and her fan's speed. */
    get airboatFans() { return marine.airboatFans; },
    /** The destroyers in view: their pose, and whether her model (marine.ts) or her far silhouette (warship-proxy.ts) draws her. */
    get warships() { return [...sim.vehicles.values()].filter(isDestroyer).map((v) => ({ id: v.id, x: v.x, y: v.y, z: v.z, yaw: v.yaw, speed: v.speed, health: v.health, wrecked: !!v.wrecked, pitch: v.pitch, roll: v.roll, dents: v.dents, model: marine.bigShown(v.id), far: warshipProxy.shown().includes(v.id) })); },
    /** The Sunbreak labyrinth's plan (nodes, edges, ways in, the cache), for pilots walking it. */
    sunbreakMaze() { return sunbreakLayout(); },
    /** The debris field: whether the sunken plane is drawn. */
    /** The layers squeezed past the far plane and whether each draws (hidden under water). */
    get farLayers() { return farLayers.list().map((o) => ({ name: o.name, visible: o.visible })); },
    get debrisField() { return { plane: underwater.debris.planeReady }; },
    /** Drones as drawn (shared drones.ts fields plus where each is drawn), and ours while we fly it (null on foot). */
    get drones() { return dronesView.list().map((d) => ({ ...d, drawn: dronesView.drawn(d.id) })); },
    get flyingDrone() { return droneNow ? { ...droneNow } : null; },
    /** Robot dogs as drawn (robots-view.ts): body, turret, feet and gait phase, by drone id. */
    get robots() { return robotsView.list().map((d) => ({ ...d, drawn: robotsView.drawn(d.id) })); },
    /** Our mortar's aim as drawn: the landing ring's place and visibility, the readout's numbers (null when not aiming one). */
    get mortarMarker() { return mortarView.marker(); },
    /** Our mortar: laid, ready, and the spot it's aimed at. Setting `spot` puts it there (pulled into reach), as the mouse would. */
    get mortar() { return { laid: mortarAimer.laid, ready: input.mortarReady, spot: { ...mortarAimer.spot }, heading: mortarAimer.heading }; },
    /** Slows the mortar's set-down animation (screenshots on a slow renderer). */
    set mortarSlow(k: number) { mortarAimer.slow = Math.max(1, k); },
    set mortarSpot(at: { x: number; z: number }) { const me = predictor?.state; if (me) mortarAimer.put(me.x, me.z, at.x, at.z); },
    /** Pans our laid mortar's spot as a mouse movement of (dx, dy) px would. */
    mortarPan(dx: number, dy: number) { const me = predictor?.state; if (me) mortarAimer.pan(me.x, me.z, dx * 0.0025, dy * 0.0025); },
    /** Player bodies dropped and handed back to the renderer so far: a player who left, or our own old body after the grace ran out. */
    get avatarsReleased() { return avatarsReleased; },
    /** Each drawn player's look body as the server sent it, and the model their avatar has on now (tests). */
    bodies: (): { id: number; look: number; model: string | null }[] =>
      [...avatars.keys()].map((id) => ({ id, look: lookOf(id).body, model: ((avatars.get(id)?.userData.body as THREE.Object3D | undefined)?.userData.modelId as string | undefined) ?? null })),
    /** Hides cars, drivers and people (see {@link trafficWorst}). */
    set hideTraffic(on: boolean) { hideTraffic = on; },
    /** Drops every drawn person and the drivers' spare bodies while on (see holdPeople above). */
    set holdPeople(on: boolean) { holdPeople = on; },
    /** Drops home furniture and shows none while on (the perf soak counts GPU resources without it: see VenueProps.holdHomes). */
    set holdHomes(on: boolean) { if (venueProps) venueProps.holdHomes = on; },
    /** People drawn and driver bodies held for reuse: all 0 a frame after holdPeople is set. */
    get peopleHeld() { return pedView.drawn + drivers.drawn + drivers.spares + boatCrewView.drawn + boatCrewView.spares; },
    /**
     * The most triangles traffic can add to a frame on this tier: the cap of cars and people each at the
     * heaviest model they can wear, cars and walkers in both passes. Infinity when cars aren't capped.
     * The perf check adds this to the world counted without traffic, so it doesn't depend on the street.
     */
    trafficWorst: () => {
      if (!Number.isFinite(profile.maxCars) || !haveAssets) return Infinity;
      const heaviest = (models: string[], lod: number) => Math.max(0, ...models.map((m) => assets.triangles(m, lod)));
      const people = [...tierCast(pedCast), ...POLICE_CAST].map((c) => c.model);
      const characterLod = personLod;
      const cars = profile.maxCars * heaviest(stylesFor(profile.carStyles).map((st) => st.model), profile.carLod) * 2;
      return cars + pedLimit * heaviest(people, characterLod) * 2 + driverLimit * heaviest(people, characterLod);
    },
    get status() { return status; },
    /** The room we're in ("bay-1"). */
    get room() { return roomId; },
    /** Drops the socket like a lost signal, to test reconnecting; `holdMs` keeps the page from reconnecting that long. */
    dropConnection: (holdMs = 0) => {
      holdReconnect = holdMs;
      connection.drop();
    },
    /** Leaves for the home screen, as the menu button does. */
    leave: () => end(),
    /** The casino table state while inside the gaming room, else null; and a way to press its buttons. */
    get casino() { return casino; },
    get casinoRoom() { return !!casinoRoom; },
    /** The blackjack table as drawn: cards on the felt (and how many are still being dealt), and our seat. */
    get blackjack() { return casinoRoom ? { cards: casinoRoom.cardStats, seat: casinoUi.seat } : null; },
    /** The key of the tower room being drawn ("maravela:18"), or null. */
    get towerRoom() { return towerRoom?.room.key ?? null; },
    /** The estate house the local player stands in, the interiors built, the doors' openness, the safes as last sent, and the prompt showing. */
    /** How far inside a walk-in building the camera is (0..1) and the light levels it gives (World.setRoomShade). */
    get roomShade() { return { shade: world.roomShadeLevel, ...world.lightLevels }; },
    get estateRoom() { return predictor?.state ? (houseAt(predictor.state.x, predictor.state.z, predictor.state.y)?.house.id ?? null) : null; },
    get estateInteriors() { return estateHouses.builtInteriors; },
    /** The mansions as destructible buildings: chunks down, and the share of each house's own meshes still drawn. */
    get mansions() {
      return sim.destruction.buildings.filter((b) => b.house).map((b) => ({ id: b.house!, down: sim.destruction.downIn(b), chunks: b.count, drawn: b.house === 'palazzo' ? palazzo?.drawn ?? 1 : casaView?.drawn ?? 1 }));
    },
    /** Caffè Lanterna as a destructible building: its index (for rebuild), chunks down, and the share of its meshes drawn. */
    get cafe() {
      const b = sim.destruction.buildings.find((x) => x.bespoke === 'cafe');
      return b ? { index: b.index, down: sim.destruction.downIn(b), chunks: b.count, drawn: lanternCafe?.drawn ?? 1 } : null;
    },
    get bankChunks() {
      const b = sim.destruction.buildings.find((x) => x.bespoke === 'bank');
      return b ? { index: b.index, down: sim.destruction.downIn(b), chunks: b.count, drawn: bankView?.drawn ?? 1 } : null;
    },
    get estateDoors() { return estateHouses.doorsOpen(); },
    get estates() { return estateUi.latest; },
    get estatePrompt() { return estateUi.prompting; },
    get estateDial() { return estateUi.dialing; },
    /** Keys of the tower floors whose window view was captured. */
    get towerViews() { return [...towerViews.keys()]; },
    /** Mean brightness of the top and bottom thirds of a captured window view (sky should be above ground), and its spread. */
    async towerViewStats(key: string) {
      const t = towerViews.get(key);
      if (!t) return null;
      const w = t.width, h = t.height;
      const px = (await renderer.readRenderTargetPixelsAsync(t, 0, 0, w, h)) as ArrayLike<number>;
      // Half floats arrive as Uint16 bits; three's DataUtils decodes them.
      const val = (i: number): number => (px instanceof Uint16Array ? THREE.DataUtils.fromHalfFloat(px[i]!) : Number(px[i]));
      const rowMean = (y0: number, y1: number): number => {
        let sum = 0, n = 0;
        for (let y = y0; y < y1; y += 2) for (let x = 0; x < w; x += 4) { const i = (y * w + x) * 4; sum += val(i) + val(i + 1) + val(i + 2); n += 3; }
        return sum / n;
      };
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < w * h * 4; i += 64) { const v = val(i); min = Math.min(min, v); max = Math.max(max, v); }
      // Row 0 is the bottom of the image in a render target read-back.
      return { firstRows: rowMean(0, Math.floor(h / 3)), lastRows: rowMean(Math.floor((2 * h) / 3), h), min, max, w, h };
    },
    /** Ids of the remote players whose avatars are drawn this frame (same side of the pocket-room walls, on foot). */
    get shownRemotes() { return debug.remotes.filter((p) => avatars.get(p.id)?.visible).map((p) => p.id); },
    casinoAction: (action: number, arg = 0) => connection.sendCasino(action, arg),
    get roulettePlaying() { return casinoUi.playingRoulette; },
    /** Steps up to (or away from) the roulette table, as the Use button beside it does. */
    playRoulette: (on: boolean) => casinoUi.setRoulette(on),
    /** Where some roulette spots are on screen, in CSS pixels (screenshots click them). */
    feltPoints: () => {
      const rect = renderer.domElement.getBoundingClientRect();
      const named: Record<string, number> = { '0': 0, '17': 17, '36': 36, red: 37, black: 38, odd: 39, dozen2: 44 };
      return Object.fromEntries(Object.entries(named).map(([k, spot]) => {
        const [x, z] = spotPoint(spot);
        const v = new THREE.Vector3(x, ROULETTE_FELT_Y, z).project(camera);
        return [k, [rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height]];
      }));
    },
    /** The bank as the server last sent it, whether its interior is built, the prompt where we stand, and its buttons. */
    get bank() { return bank; },
    get bankRoom() { return !!bankView?.near; },
    /** Club Lucero's interior: built, how many people, the doors' openness; and whether the camera is inside it. */
    get clubInterior() { return clubInterior ? { ...clubInterior.debug, inside: inClub } : null; },
    get bankPrompt() { return bankUi.prompting; },
    get bankDial() { return bankUi.dialing; },
    bankAction: (action: number, item = 0) => connection.sendBank(action, item, bankSite.index),
    /** Presses the cash truck's grab, as its button does (tests: headless pages can't always reach it by key). */
    truckGrab: () => connection.sendTruck(TruckActionCode.Grab),
    /** For screenshots: draws the bank as if the server sent this (the vault open, say), until the next real update. */
    showBank: (patch: Partial<BankStateMessage>) => { if (bank) bankView?.show({ ...bank, ...patch }); },
    get heistBags() { return heistBags.count; },
    /** The cash truck as this client has it: the server's state, the prompt where we stand, how open its doors are drawn. */
    get truck() { return { state: truckState, prompt: truckUi.prompting, doors: truckView.doors, drawn: truckView.group.visible, why: { ...truckWhy }, carriers: truckBags.count, loose: looseTruckBags.count, car: truckCar ? { x: truckCar.x, y: truckCar.y, z: truckCar.z, yaw: truckCar.yaw } : null }; },
    /** The market as the server last sent it (counters, your goods), the counter panel where we stand, the reply on screen, and its buttons. */
    get market() { return marketUi.latest; },
    get marketPanel() { return marketUi.prompting; },
    get marketNotice() { return marketUi.notice; },
    /** The fish market: the bag, the stall panel where we stand, the stall's reply and the last receipt, who is hauling. */
    get fishMarket() { return { bag: fishUi.catchBag, panel: fishUi.prompting, notice: fishUi.notice, receipt: fishUi.lastReceipt, hauling: fishUi.hauling, haulers: fishUi.haulers, drawnHauls: haulView.holders, stallBuilt: !!fishStall, stallFish: fishStall?.drawn ?? 0 }; },
    sellFish: (sale: number) => connection.sendFishSale(sale as 0 | 1),
    get drink() { return { shown: drunkShown, level: selfSnap?.drunk ?? 0, drinking: !!selfSnap?.drinking, prompt: drunkUi.prompting, notice: drunkUi.notice, glasses: drinkView.holders }; },
    /** Parachutes drawn, and the prompt line on screen. */
    get chutes() { return { open: chuteView.open, prompt: chuteLine.text }; },
    /** Wingsuits spread and drawn, and our own flight (sink rate, pitch, bank) for tests. */
    get wingsuits() {
      const me = predictor?.state;
      return { flying: wingsuitView.flying, own: me && isWing(me) ? { x: me.x, y: me.y, z: me.z, vx: me.vx, vy: me.vy ?? 0, vz: me.vz, pitch: me.wingPitch ?? 0, bank: me.wingBank ?? 0 } : null };
    },
    /** Skydiving: this player's run as the server last sent it, and the overlay's text, for tests. */
    get skydive() { return { you: skydiveUi.latest?.you ?? null, board: skydiveUi.latest?.board ?? [], text: skydiveUi.text }; },
    /** Jet wings drawn (on anyone), and our own flight: throttle steps, fuel ticks, height and speed. */
    get jetWings() {
      const me = predictor?.state;
      return { drawn: jetWingView.wearers, sounding: jetWingSounds.length, own: me && isJetWing(me) ? { y: me.y, vy: me.vy ?? 0, speed: Math.hypot(me.vx, me.vz), throttle: me.wingThrottle ?? 0, fuel: me.wingFuel ?? 0 } : null };
    },
    get dogPrompt() { return dogLine.text; },
    get stashPrompt() { return stashLine.text; },
    /** The smuggler's camp's models placed so far. */
    get camp() { return { placed: gladesCamp?.placed.slice() ?? [], shown: !!gladesCamp?.group.visible }; },
    get fortGunPrompt() { return fortGunLine.text; },
    get fortGuns() { return fortGunsManned; },
    /** Holds every stomp at this many seconds in (null lets them run): for frame-by-frame screenshots. */
    stompHold: (t: number | null) => { stomps.hold = t; },
    /** The head-stomp finisher: stomps under way (player, dog, seconds in), started and landed since the page loaded, and our hold. */
    get stomp() { return { active: [...stomps.players].map((id) => ({ player: id, dog: stomps.dogOf(id), t: stomps.timeOf(id) })), started: stompsSeen, landed: stompLandings, lock: stompLock }; },
    get dogsThrownSeen() { return [...dogsThrownSeen]; },
    /** Zombie Survival: the room's and our own state, the buy offer showing, and the reply to the last buy. */
    /** Checkpoint races: the room's state for us, the overlay's wording, and the rings drawn. Quit or reset as the buttons do. */
    get race() { return { state: raceUi.latest, hud: raceUi.showing, rings: racesView.count }; },
    raceAction: (action: number) => connection.sendRaceAction(action),
    get zombies() { return { state: zombieUi.latest, prompt: zombieUi.prompting, notice: zombieUi.notice }; },
    /** Use a buy point (an index into ZOMBIE_SHOP), as E or the BUY button does. */
    zombieBuy: (spot: number) => connection.sendZombieBuy(spot),
    get gear() { return { state: gearUi.latest, desk: gearUi.prompting, notice: gearUi.notice, wearers: scubaView.wearers }; },
    /** The gun store: its state, whether the counter prompt or the menu is up, the reply on screen, and the menu's cards. */
    get gunStore() { return { state: storeUi.latest, prompt: storeUi.prompting, open: storeUi.isOpen, notice: storeUi.notice, cards: storeUi.cards }; },
    gunStoreOpen: () => storeUi.open(),
    gunStoreClose: () => storeUi.close(),
    /** Press a card's buy button in the menu (an index into GUN_STORE), as a tap and its confirm would. */
    gunStoreBuy: (item: number, action?: number) => storeUi.press(item, action),
    set gunStoreConfirmMs(ms: number) { storeUi.confirmMs = ms; },
    /** The weapon selector: open, and what's highlighted. `selectStep` moves the highlight as a mouse flick would (headless has no pointer lock). */
    get weaponSelect() { return { open: selectUi.open, ...selectUi.picked }; },
    selectStep: (dx: number, dy: number) => selectUi.move(dx, dy),
    /** Draws a weapon we carry, as a tap on its tile does (tests that just need a weapon in hand). */
    drawWeapon: (weapon: number) => { input.touch.pick = weapon; },
    /** The jetpack: ours (worn, flying, fuel units, exhaust thrust), the gauge on screen, and how many packs are drawn. */
    get jetpack() {
      const me = predictor?.state;
      return { wearing: !!me?.jetpack, flying: !!me && isJetting(me), fuel: me ? jetFuelOf(me) : 0, thrust: me?.jetThrust ?? 0, gauge: jetpackHud.current, wearers: jetpackView.wearers };
    },
    marketAction: (action: number, stall: number, item: number) => connection.sendMarket(action, stall, item),
    /** Basketball: the court as the server last sent it, our predicted charge, the prompt and toast on screen, and where the ball is drawn. */
    get court() { return hoops.latest; },
    get courtCharge() { return hoops.localCharge; },
    get courtPrompt() { return hoops.prompting; },
    get divePrompt() { return divePromptLine.text; },
    get dive() { const s = predictor?.state; return s ? { mode: s.mode ?? 0, phase: s.side ?? 0, y: s.y } : null; },
    get courtToast() { return hoops.toast; },
    get ball() { const b = courtView.ball.position; return { x: b.x, y: b.y, z: b.z }; },
    /** Beach volleyball: the court as the server last sent it, the prompt and status line on screen, and the ball as drawn. */
    get volley() { return volley.latest; },
    get volleyPrompt() { return volley.prompting; },
    /** Skateboards and bicycles: every ride as this client has it, ours, the run and the prompt and call on screen. */
    get rides() { return [...sim.rides.values()].map((r) => ({ ...r })); },
    get riding() { const p = predictor?.state; return p?.ride ? { ride: p.ride, x: p.x, y: p.y, z: p.z, yaw: p.yaw, speed: p.speed ?? 0, airborne: !!p.airborne, grind: p.grind ?? 0, trick: p.trick ?? 0 } : null; },
    get skateRun() { return skateUi.latest; },
    get skatePrompt() { return skateUi.prompting; },
    get skateCall() { return skateUi.calling; },
    /** Our avatar as drawn: where, whether it shows, and its heading. */
    get avatar() { const a = avatars.get(playerId); return a ? { x: a.position.x, y: a.position.y, z: a.position.z, yaw: a.rotation.y, visible: a.visible, loaded: a.children.length > 0 } : null; },
    get volleyDetail() { return volley.detail; },
    /** The call on our last touch (PERFECT SET...), the banner (CHANGE ENDS...) and our serve's charge on the meter. */
    get volleyCall() { return volley.call; },
    holdVolleyPose: (pose: VolleyPose | null) => { heldVolleyPose = pose; },
    get volleyClipsIn() { return locomotion.get(playerId)?.hasVolley ?? false; },
    /** Who is mid-move on the volleyball court (clip and time), players and athletes alike. */
    get volleyMoves() { const s = volley.latest; if (!s) return []; const t = input.viewTick; return [...s.players, ...s.athletes].filter((id) => id).map((id) => ({ id, move: volley.motionFor(id, t) })).filter((m) => m.move); },
    get volleyBanner() { return volley.banner; },
    get volleyCharge() { return volley.charge; },
    get volleyCue() { return volleyCueNow; },
    get volleyBall() { const b = volleyView.ball.position; return volleyView.ball.visible ? { x: b.x, y: b.y, z: b.z } : null; },
    get snapshots() { return snapshotCount; },
    get pending() { return predictor?.pendingCount ?? 0; },
    get self() { return predictor?.state ? { ...predictor.state } : null; },
    /** The local player's drawn position: the prediction plus the reconcile error still being blended out. */
    get visual() { return predictor?.state ? predictor.visual : null; },
    get driving() { return predictor?.state?.vehicle ?? 0; },
    /** For tests: the last stunt jump the server judged, and whether the camera is swinging out for one. */
    get stunt() { return { last: lastStunt, k: stuntCam.k }; },
    get health() { return selfSnap?.health ?? 0; },
    /** The predicted tank of the car we drive, 0..100, or null on foot. */
    get fuel() { const id = predictor?.state?.vehicle ?? 0; const v = id ? sim.vehicles.get(id) : undefined; return v ? fuelOf(v) : null; },
    get wanted() { return selfSnap?.wanted ?? null; },
    get cash() { return selfSnap?.cash ?? 0; },
    /** Cash bags this client is drawing. */
    get bags() { return bags.count; },
    get drops() { return bags.list; },
    get ammo() { return selfSnap?.ammo ?? 0; },
    /** For test diagnostics: what the server says we hold, and the local fire-rate gate. */
    get arms() { return selfSnap ? { weapon: selfSnap.weapon, ammo: selfSnap.ammo, reloading: selfSnap.reloading, health: selfSnap.health, owned: selfSnap.owned, localTick, nextLocalShot } : null; },
    get weapon() { return selfSnap?.weapon ?? 0; },
    /** Whether our own body is drawn this frame. */
    get selfShown() { return !!avatars.get(playerId)?.visible; },
    /** Screenshots: holds every seated hit reaction this many seconds in (null: as they play). */
    seatHitAge: null as number | null,
    /** Players hit in a car seat, and the round's push in that car's frame (tests). */
    get seatHits() { return [...seatHits].map(([id, h]) => ({ id, car: h.car, x: h.push.x, z: h.push.z })); },
    /** Drive-by state for tests: aiming out of the vehicle, seated, and the gun held ready (#778). */
    get driveByState() { return { aiming: drivingBy(), pose: selfDriveByPose }; },
    /** Where a player's gun muzzle is and which way it points (world), or null with no gun drawn (drive-by checks). */
    gunOf(id: number) {
      const at = weapons.muzzle(id, new THREE.Vector3());
      const dir = weapons.pointing(id, new THREE.Vector3());
      return at && dir ? { x: at.x, y: at.y, z: at.z, dx: dir.x, dy: dir.y, dz: dir.z } : null;
    },
    /** Where a drive-by round from our seat would leave from along `yaw`/`pitch` (driveByRay), or null on foot. */
    driveByFrom(yaw: number, pitch = 0) {
      const me = predictor?.state;
      const car = me?.vehicle ? sim.vehicles.get(me.vehicle) : undefined;
      if (!me || !car) return null;
      const r = driveByRay(me.x, me.y, me.z, car, yaw, pitch, me.seat ?? 0);
      return { x: r.ox, y: r.oy, z: r.oz };
    },
    get owned() { return selfSnap?.owned ?? 0; },
    /** Weapon pickups drawn on the ground, by id. */
    get pickups() { return pickupsView.ids; },
    get treasures() { return treasureView.ids; },
    /** The smuggling run as this client has it: the phase, packages drawn, whether the plane is loaded and where, what we carry. */
    get smuggle() { return { tick: serverTick(), phase: smuggleView.state?.phase ?? 0, packages: smuggleView.state?.packages ?? [], carriers: smuggleView.state?.carriers ?? [], drawn: smuggleView.drawn, planeLoaded: smuggleView.planeLoaded, plane: smuggleView.planePose, carried: smuggleCarried(playerId), buyer: smuggleView.buyer, zone: smuggleView.state?.zone ?? null, live: mapUi.live }; },
    get fov() { return camera.fov; },
    /** Photo mode, for tests: whether it is open, and the free camera's pose. */
    get photo() { return { active: photo.active, shots: photo.shots, notice: photo.noticeText, tick: photoTick, x: photo.camera.x, y: photo.camera.y, z: photo.camera.z, yaw: photo.camera.yaw, pitch: photo.camera.pitch, roll: photo.camera.roll, fov: photo.camera.fov, holding: buffer.holding }; },
    openPhoto() { return photo.enter(); },
    /** Screenshots: pins the camera at a pose (yaw and pitch as the game camera's), or null to give it back. */
    pinCamera(pose: { x: number; y: number; z: number; yaw: number; pitch: number } | null) { pinnedCamera = pose; },
    closePhoto() { photo.exit(); },
    /** Takes a picture and returns its size in bytes and pixels (0 when none could be made). */
    async takePhoto() {
      await photo.shoot();
      const img = photo.root.querySelector<HTMLImageElement>('.pm-card img');
      return { bytes: await fetch(img?.src ?? '').then((r) => r.blob()).then((b) => b.size).catch(() => 0), w: img?.naturalWidth ?? 0, h: img?.naturalHeight ?? 0 };
    },
    /** The kill cam, for tests: queued, playing, and its caption. */
    get killCam() { return { on: killCamOn, pending: killCam.pending, playing: killCam.playing, shown: killUi.shown, caption: killUi.text, held: buffer.holding }; },
    skipKillCam() { killCam.cancel(); },
    pinKillCam(progress: number | null) { killCam.pinAt = progress; },
    /** Slows melee swings (e.g. 0.05) so a slow headless renderer can catch one mid-swing. */
    set swingSpeed(k: number) { weapons.timeScale = k; },
    /** For tests and screenshots: a scope with no sway, so a long shot lands where it was aimed at a frame a second. */
    set steadyScope(on: boolean) { scope.steady = on; },
    /** Holds the right mouse button down (at the wheel, the drive-by's aim). */
    set aiming(on: boolean) { input.aiming = on; },
    /** Aims down the sights of the gun in hand, as a right-click toggles on foot. */
    set sights(on: boolean) { input.sightsOn = on; },
    /** How far the view is down the sights (0 the usual camera, 1 at the eye). */
    get adsView() { return adsCam; },
    get shots() { return shotsSeen; },
    get corrections() { return corrections; },
    get lastOwnShot() { return lastOwnShot; },
    get blasts() { return fx.blasts; },
    /** The server's last 16 blasts as this client got them (where and at which tick), for two-client e2e checks. */
    get serverBlasts() { return blastsSeen; },
    /** Camera shake, 0..1 (fx.ts shakeCamera). */
    get trauma() { return fx.trauma; },
    get rockets() { return rocketsView.count; },
    /** Torpedoes running under the sea as drawn this frame (id, where, heading), and wakes on the water (torpedo-wake.ts). */
    get torpedoRuns() { return rocketsView.torpedoRuns; },
    get torpedoWakes() { return rocketsView.wakes.count; },
    get thrown() { return throwablesView.positions(); },
    get thrownServed() { return throwablesView.served; },
    get fires() { return throwablesView.fireCount; },
    /** For screenshots: draw these thrown things and fires (each held at `age` ticks) instead of the server's, or null. */
    throwPin: null as { thrown: Thrown[]; fires: (Omit<FirePool, 'tick'> & { age: number })[] } | null,
    get fireSpots() { return throwablesView.fireSpots(); },
    get bottlesBroken() { return throwablesView.breaks; },
    get cooking() { return localCook ? localTick - localCook.at : null; },
    /** C4 and mines out, as drawn this frame: id, where, and what it's on (shared charges.ts ChargeHold). */
    get charges() { return chargesView.list().map((c) => ({ id: c.id, owner: c.owner, kind: c.kind, hold: c.hold, target: c.target, armed: c.armed, ...(chargesView.drawn.get(c.id) ?? { x: c.x, y: c.y, z: c.z }) })); },
    get rocketsServed() { return rocketsView.served; },
    get flaresServed() { return flaresView.served; },
    get flaresBurning() { return flaresView.count; },
    get puffs() { return fx.puffs; },
    /** Who is spraying fire and who is drawn burning this frame. */
    flaming: [] as number[],
    burning: [] as number[],
    /** Bodies on the ground burning, smouldering or charred: id, seconds since they caught, how charred (0..1). */
    get burnt() { return burns.bodies; },
    /** Sets a dead body alight (as a flamethrower's stream would): for screenshots and tests. */
    igniteBody: (id: number) => burns.ignite(id),
    /** Puts a burning body `t` s into its fire (burning, smouldering, cold and charred): for screenshots. */
    burnAge: (id: number, t: number) => burns.age(id, t),
    /**
     * Steps the fire on people for `seconds` in sixtieths (flames on everyone burning, bodies burning and smouldering),
     * frame-exact: for screenshots with fxSpeed 0, which holds it there.
     */
    burnFx: (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        for (const id of serverBurning) {
          const at = drawnAt(id);
          if (at && !burnBody(id)?.dead) fx.burnBody(id, at.x, at.y, at.z, 1 / 60);
        }
        burns.update(serverBurning, 1 / 60);
        fx.update(1 / 60, camera, 0.35 + 0.65 * (1 - world.night), world.night);
      }
    },
    /**
     * Sprays our flamethrower's fire locally for `seconds` (no damage), stepped in sixtieths, and sets anyone in
     * `burning` alight for the look: for screenshots and tuning. Hold it there with fxSpeed 0. `spray` false leaves the
     * stream out (only the people burning).
     */
    flameFx: (seconds: number, burning: number[] = [], spray = true) => {
      const s = stream(playerId);
      if (!s && spray) return false;
      for (let t = 0; t < seconds; t += 1 / 60) {
        if (s && spray) fx.flame(playerId, flameNozzle.x, flameNozzle.y, flameNozzle.z, flameDir.x, flameDir.y, flameDir.z, s.length, s.ground, 1 / 60, camera);
        for (const id of burning) {
          const at = drawnAt(id);
          if (at) fx.burnBody(id, at.x, at.y, at.z, 1 / 60, dogFire(id));
        }
        fx.update(1 / 60, camera, 0.35 + 0.65 * (1 - world.night), world.night);
      }
      return true;
    },
    /**
     * Plays a salvo of flares locally from (x, y, z) heading `yaw` at `speed` m/s (no server, no decoying), stepped in
     * sixtieths for `seconds`: for frame-exact screenshots with fxSpeed 0. Returns the flares still burning.
     */
    flareFx: (x: number, y: number, z: number, yaw: number, speed: number, seconds: number) => {
      const local = new FlaresView(fx, () => undefined);
      const vel = { x: -Math.sin(yaw) * speed, y: 0, z: -Math.cos(yaw) * speed };
      local.sync([flareSalvo(1, { id: 0, x, y, z, yaw }, vel, 0)], 0);
      for (let t = 0; t <= seconds; t += 1 / 60) {
        local.update(t / TICK_DT);
        fx.update(1 / 60, camera, 0.35 + 0.65 * (1 - world.night), world.night);
      }
      return local.count;
    },
    /** Steps the fires on the ground (throwPin's, held at their ages) and the effects on by `seconds` in sixtieths: frame-exact screenshots with fxSpeed 0. */
    fireFx: (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        throwablesView.update(buffer.latestTick, 0, 1 / 60, camera);
        fx.update(1 / 60, camera, 0.35 + 0.65 * (1 - world.night), world.night);
      }
    },
    /** Plays an explosion effect locally (no damage): for screenshots and tuning. */
    /** Drops something of `mass` kg at `speed` m/s onto the bay at (x, z): the same splash and sound a falling body or a shot makes. */
    splash: (x: number, z: number, mass: number, speed: number) => fx.waterImpact(x, z, mass, speed),
    blastFx: (x: number, y: number, z: number) => fx.blast(x, y, z, camera, sim.physics.carGround(x, z).y),
    /** Slows effects down (e.g. 0.05) so a slow headless renderer can catch a fireball. */
    fxSpeed: 1,
    /** Aircraft gun rounds in flight, for tests; and a round fired between two world points, for screenshots. */
    gunRoundsActive: () => gunRounds.active,
    gunRound: (from: number[], to: number[], delay = 0) => gunRounds.add(from, to, delay),
    /** Steps the effects on by `seconds` in sixtieths (with fxSpeed 0 to hold them there), for frame-exact screenshots. */
    fxAdvance: (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        collapseView?.update(1 / 60);
        buildingFireView?.update(serverTick(), camera.position.x, camera.position.y, camera.position.z, 1 / 60);
        fx.update(1 / 60, camera, 0.35 + 0.65 * (1 - world.night), world.night);
      }
    },
    /**
     * Steps the aircraft (wrecks breaking up, their pieces flying and burning) and the effects on by `seconds` in
     * sixtieths, with fxSpeed 0 to hold them there between: frame-exact screenshots of an aircraft going up.
     */
    airView: aircraftView,
    airAdvance: (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        const poses = aircraftPoses.map((a) => ({ ...a, ...debug.aircraftPose[a.id] }));
        aircraftView.update(poses, 1 / 60);
        for (const piece of aircraftView.pieces(wreckPieces)) fx.burningPiece(piece, 1 / 60);
        for (const a of poses) {
          const spec = aircraftSpec(a);
          fx.aircraft({ id: a.id, x: a.x, y: a.y + spec.centre, z: a.z, yaw: a.yaw, health: a.health, wrecked: a.wrecked, half: spec.halfLength, engine: isJet(a) ? spec.halfLength * 0.8 : 1, ground: groundUnder(a.x, a.y + 1, a.z, a.id), falling: !!a.wrecked && (a.vy ?? 0) < -1, afloat: inSea(a.x, a.y, a.z) }, 1 / 60);
          fx.ditch(a.id, a.x, a.y, a.z, a.yaw, spec.halfLength, spec.halfWidth, !onLandOrWall(layout.lands, a.x, a.z), 1 / 60);
        }
        fx.update(1 / 60, camera, 0.35 + 0.65 * (1 - world.night), world.night);
      }
    },
    /** The vehicles and people the last frame drew, sampled at viewTick (a frame's worth old when read between frames). */
    vehicles: [] as VehicleSnapshot[],
    peds: [] as PedSnapshot[],
    /** The server tick the last frame drew the world at (interpolated, INTERP_DELAY_TICKS behind the estimated server tick). */
    viewTick: 0,
    /** The server ticks the snapshot buffer spans. */
    get bufferTicks() { return { oldest: buffer.oldestTick, latest: buffer.latestTick }; },
    /**
     * The vehicles and people of the snapshot of this server tick, as a frame drawing that tick shows them (null if the
     * buffer doesn't hold it). Tests compare two clients here: each page's last drawn frame is at a tick of its own.
     */
    worldAt: (tick: number) => (buffer.hasTick(tick) ? { vehicles: buffer.sampleVehicles(tick, TICK_DT), peds: buffer.samplePeds(tick, TICK_DT) } : null),
    get pedsDrawn() { return pedView.drawn; },
    /** Quads of the march's placards and banner drawn this frame (pilar-march-view.ts). */
    get marchSigns() { return marchView.shown; },
    dogs: [] as DogSnapshot[],
    get dogsDrawn() { return dogView.drawn; },
    /** A drawn dog's root (screenshots and tests). */
    dogRoot: (id: number) => dogView.drawnAs(id),
    get driversDrawn() { return drivers.drawn; },
    /** For tests and screenshots: where the head of whoever sits at car `id`'s wheel is, as this client last heard of the car. */
    seatHead(id: number): [number, number, number] | null {
      const v = sim.vehicles.get(id) ?? lastVehicles.find((o) => o.id === id);
      if (!v) return null;
      const c = cabinFor(styleFor(id, !!v.police, profile.carStyles));
      return fromCarFrame(v, ...cabinHead(c));
    },
    /** Car windows: marks on the glass and pebbles in the road. */
    get carGlass() { return { marks: carGlass.markCount, pebbles: carGlass.livePebbles }; },
    get boatCrewDrawn() { return boatCrewView.drawn; },
    /** Police helicopters as drawn (interpolated), and how many have a model in the scene. */
    get helis() { return helis; },
    get helisDrawn() { return heliView.count; },
    get armorDrawn() { return armorView.count; },
    get armorPoses() { return armorPoses; },
    get heliSnap() { return heliSnap; },
    /** Ragdolls: limp bodies drawn, how many of them simulate, and how many have gone limp since load. */
    get seaLife() { return { drawn: seaLife.drawn, bites: seaLife.bites }; },
    /** The reef: fish drawn, its last state, the speargun's line and the last catch banner. */
    get birds() { return { drawn: birds.drawn, state: birds.latest, feathers: birds.feathersFlying }; },
    /** Sawgrass Island's egrets and herons drawn last frame. */
    get waders() { return { drawn: waders.drawn, tick: waders.tick }; },
    /** The audio's state: what loaded and played, and how far the marsh has taken over from the town's hum. */
    get audio() { return audio.stats; },
    waderNear: (flying: boolean) => { const me = predictor?.state; return me ? waders.nearest(waders.tick, me.x, me.z, birds.latest, flying) : null; },
    /** Rod fishing: our state, whether the rod is ready, the prompt and the landing banner. */
    get fishing() { return { state: fishingUi.latest, ready: rodReady(), prompt: fishingUi.promptText, banner: fishingUi.bannerText, anglers: fishingView.anglers(), rodTip: weapons.rodTip(playerId)?.toArray() ?? null }; },
    /** Whether a street lamp is drawn standing at (x, z). */
    lampStanding: (x: number, z: number) => lamps.uprightNear(x, z),
    signalStanding: (i: number) => props?.signalStanding(i) ?? false,
    palmStanding: (i: number) => props?.palmStanding(i) ?? false,
    propIds: () => ({ signal: firstSignal, palm: firstPalm }),
    propAt: (id: number) => sim.props.props[id],
    get walls() { return { broken: [...sim.walls.broken.keys()], panels: sim.walls.panels.length, views: wallViews.map((w) => w.counts) }; },
    knockProp: (id: number, vx: number, vz: number) => propsView.knock(id, vx, vz, serverTick()),
    get compileInFlight() { return compileQueue.inFlight; },
    get props() { return { ...propsView.counts, furnitureMeshes: streetFurniture.group.children.length, furnitureReady: streetFurniture.ready, seatsReady: seatsView.ready, seatsBuilt: seatsView.built, knocked: [...sim.props.knocked.keys()], standing: sim.props.props.length - sim.props.knocked.size }; },
    /** For screenshots: the nearest gull to the player as drawn now, resting or flying. */
    birdNear: (flying: boolean) => { const me = predictor?.state; return me ? birds.nearest(input.viewTick, me.x, me.y, me.z, flying) : null; },
    /** The seabed critters (crabs, lobsters, turtles...): how many animals are drawn now and in the world. */
    get groupers() { return { drawn: groupers.drawn, all: groupers.all, stateOf: (i: number) => groupers.stateOf(i), place: (i: number, x: number, y: number, z: number, yaw: number) => groupers.place(i, x, y, z, yaw), minds: groupers.minds, freeze: (on: boolean) => { groupers.frozen = on; } }; },
    get octopuses() { return { drawn: octos.drawn, all: octos.all, stateOf: (i: number) => octos.stateOf(i), scare: (i: number) => octos.scare(i), minds: octos.minds, freeze: (t: number | null) => { octos.frozen = t; } }; },
    get morays() { return { drawn: morays.drawn, dens: morays.densDrawn, all: morays.dens, eelOf: (i: number) => morays.eelOf(i), lunge: (i: number) => morays.lunge(i), pose: (i: number, p: { out: number; gape: number; yaw: number; pitch: number } | null) => morays.pose(i, p), freeze: (t: number | null) => { morays.frozen = t; } }; },
    get whales() { return { drawn: whales.drawn, squidPushed: whales.squidPushed, where: whales.where, seconds: whales.seconds, site: fightSite(), fightIn: (lead: number) => whales.fightIn(lead, serverTick() * TICK_DT), freeze: (t: number | null) => { whales.frozen = t; }, spout: (x: number, z: number, h: number) => fx.spout(x, z, h, 0, 0), shoot: (from: number[], to: number[]) => bleedWhale(from, to) }; },
    get whaleShark() { return { drawn: whaleShark.drawn, sculpted: whaleShark.sculpted, where: whaleShark.where, freeze: (t: number | null) => { whaleShark.frozen = t; } }; },
    get jellies() { return { drawn: seaJellies.drawn, total: seaJellies.jellies.length, group: seaJellies.group.visible, poseOf: (kind: number, n = 0) => seaJellies.poseOf(kind as JellyKind, n), freeze: (t: number | null) => { seaJellies.frozen = t; } }; },
    get rays() { return { drawn: seaRays.drawn, total: seaRays.rays.length, group: seaRays.group.visible, poseOf: (kind: number, n = 0) => seaRays.poseOf(kind as RayKind, n), freeze: (t: number | null) => { seaRays.frozen = t; } }; },
    get seabed() { return { drawn: seabedLife.drawn, total: seabedLife.critters.length, group: seabedLife.group.visible, meshes: seabedLife.group.children.map((c) => c.name), poseOf: (kind: number, n = 0) => seabedLife.poseOf(kind as CritterKind, n), freeze: (t: number | null) => { seabedLife.frozen = t; } }; },
    get reef() { return { drawn: reefFish.drawn, loaded: reefFish.loaded, dead: reefFish.dead, stuck: spears.stuck, spearsDrawn: spears.mesh.count, state: spearUi.latest, prompt: spearUi.prompting, lastCatch: spearUi.lastCatch }; },
    marine: [] as MarineSnapshot[],
    /** The tick `marine` was sampled at (what this client was drawing then). */
    marineTick: 0,
    /** Sea life interpolated at a chosen server tick, so two clients can be compared at the same tick. */
    marineAt: (tick: number) => buffer.sampleMarine(tick, TICK_DT).map((a) => ({ id: a.id, species: a.species, x: a.x, y: a.y, z: a.z })),
    /** The server ticks this client's snapshot buffer spans now, oldest and newest: `marineAt` interpolates only inside them. */
    snapshotSpan: () => [buffer.oldestTick, buffer.latestTick] as [number, number],
    get ragdolls() { return { limp: ragdolls.limp, active: ragdolls.active, spawned: ragdolls.spawned, bodies: ragdolls.bodies() }; },
    get pedsWarm() { return pedsWarm; },
    /** Ids of the people drawn now: the nearest few, with the infected first. */
    drawnPeople: () => pedView.drawnIds(),
    get seaWarm() { return !haveAssets || seaLife.allWarm; },
    /** Warms sea life up now (tests that count GPU resources), resolving once it's done. */
    warmSea: () => warmSea().then(() => (haveAssets ? seaLife.upload(renderer, world.scene, camera, shaderBuilds.hurry) : undefined)),
    /** Where each sea-life warm-up's time went (load, compile, herd), for the perf soak's log. */
    get seaWarmTimes() { return seaLife.warmTimes; },
    /** Loads the cash truck guards' bodies onto the GPU (done when the first truck sets out; the soak does it up front). */
    warmGuards: () => warmGuards(),
    /** Draws every accessory the street cast can wear once, so it is on the GPU (tests that count GPU resources; a game uploads each on first sight). */
    warmAccessories: () => pedsWarmed.then(() => (haveAssets ? pedView.warmAccessories(renderer, world.scene, camera, shaderBuilds.hurry) : undefined)),
    get backend() { return (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2'; },
    get tier() { return profile.tier; },
    get assets() { return haveAssets; },
    /** True when buildings are drawn from the kit, false when they fell back to grey boxes. */
    get kit() { return !!kit; },
    get destroyed() { return sim.destruction.destroyedCount; },
    get debris() { return destructionView.debrisCount; },
    /** Broken windows, live shards. */
    get glass() { return { broken: glassView.brokenCount, shards: glassView.liveShards, panes: glassMap.count, ...glassView.drawn }; },
    /** Breaks panes on this client only (screenshots): every pane within `r` of a point. `level` 1 holes, 2 webs, 0 mends. */
    /** For screenshots: breaks this client's chunks within `r` of a point, as a blast would (the server never hears of it). */
    breakAt(x: number, y: number, z: number, r = 3.2) {
      const fell = sim.breakChunks(sim.destruction.near(x, y, z, r, true));
      // A storey that failed lopsided topples, here as the server would start it (topples.ts).
      for (const index of sim.destruction.takeTopples()) {
        const t = sim.destruction.topples.get(index)!;
        const b = sim.destruction.building(index)!;
        const block = toppleBlockOf(b, t.storey, t.dir);
        const { stop } = toppleStop(block, toppleObstacles(sim.destruction, layout.buildings, index, block.y0 + TOPPLE_SOFT * block.height).obstacles);
        onTopple({ type: MessageType.Topple, topples: [{ building: index, storey: t.storey, dir: t.dir, seed: index * 7919, start: Math.round(serverTick()), stop }] });
      }
      collapseView?.fell(fell, true);
      wallScars.fell(fell);
      return fell.length;
    },
    get mounds() { return collapseView?.count ?? 0; },
    /** Lazy destruction districts (destruction.ts): which are built here, and their chunks down. */
    get districts() { return sim.destruction.districts.map((d) => ({ name: d.name, built: sim.destruction.built(d.name), down: [...sim.destruction.loadedBuildings()].filter((b) => b.district === d.name).reduce((n, b) => n + sim.destruction.downIn(b), 0) })); },
    /** Building fire cells burning now (building-fire-view.ts). */
    get buildingFires() { return buildingFireView?.burning ?? 0; },
    /** Soot shells laid on burnt rooms (soot-view.ts). */
    get soot() { return sootView?.count ?? 0; },
    /** Scars on walls (wall-scars.ts): pocks and blast soot showing. */
    get scars() { return wallScars.counts; },
    /** For screenshots: a round fired from one world point toward another, as far as it goes (pock and chips where it strikes). */
    scarRound: (from: number[], toward: number[]) => {
      const [dx, dy, dz] = [toward[0]! - from[0]!, toward[1]! - from[1]!, toward[2]! - from[2]!];
      const d = Math.hypot(dx, dy, dz) || 1;
      const t = sim.physics.raycast(from[0]!, from[1]!, from[2]!, dx / d, dy / d, dz / d, 80)?.t;
      return { t, at: t === undefined ? null : roundEnded(from, [from[0]! + (dx / d) * t, from[1]! + (dy / d) * t, from[2]! + (dz / d) * t]) };
    },
    /** For screenshots: soot on the walls round a blast here (this client only). */
    scarBlast: (x: number, y: number, z: number) => wallScars.blast(x, y, z),
    get smouldering() { return collapseView?.smouldering ?? 0; },
    /** For screenshots: stands a destructible building up again here, as its rebuild does. */
    rebuild(index: number) { rebuild(index); },
    /** The walk-in buildings: where they stand, their doors, rooms and how much of each is down. */
    get walkIns() { return sim.destruction.buildings.map((b) => ({ id: b.id, index: b.index, x: b.footprint.x, z: b.footprint.z, w: b.footprint.w, d: b.footprint.d, h: b.footprint.h, doors: b.plan.doors, rooms: b.plan.rooms.length, furniture: b.plan.furniture.length, chunks: b.count, down: sim.destruction.downIn(b) })); },
    get skins() { return skins.size; },
    get homeModels() { return venueProps ? [...venueProps.homesShown] : null; },
    /** The towers (destructible upper floors): how much of each is down, and whether its cell draws it chunked. */
    /** Buildings the far city draws as shell boxes now (their cells not loaded, kit/far-city.ts). */
    get farBuildings() { return farCity?.city.drawn ?? 0; },
    get towers() { return { list: towerState(), reloads: towerReloads.count, reloadMs: towerReloads.ms, skins: skinStore ? { ...skinStore.counts, ...skinStore.cached } : null }; },
    breakGlass(x: number, y: number, z: number, r = 2, level = PANE_GONE) { const ids = glassMap.panesNear(x, y, z, r); glassView.apply(ids.map((id) => glassEntry(id, level))); refreshDoorGlass(); return ids.length; },
    /** A round landing at a point, on this client only (screenshots): a hole if it's on a standing pane. */
    shootGlass(x: number, y: number, z: number) { return glassView.shots([{ to: [x, y, z], target: 0 }]); },
    /** Panes with their middle within `r` of a point, with where they sit and which are broken (tests aim at them). */
    panes(x: number, y: number, z: number, r: number) { return glassMap.panesNear(x, y, z, r).map((id) => ({ id, ...glassMap.rect(id)!, broken: glassView.isBroken(id), level: glassView.level(id), glass: glassView.glassOf(id) })); },
    /** Local avatar's animated speed (m/s), or null without baked animations. */
    /** Gore marks alive (splats, pools) and hits seen; null with ?gore=off. */
    /** For screenshots and tuning: a bullet hit at a point (spray and splats), and a still body to pool under. */
    goreHit: (x: number, y: number, z: number, dx: number, dz: number, head = false) => {
      if (!gore) return;
      fx.spray(x, y, z, dx, dz, (head ? 1.8 : 1) * gore.profile.spray);
      gore.hit([x, y, z], [dx, 0, dz], head);
    },
    /** For screenshots: a splat of `size` m at a point on a surface facing (nx, ny, nz). */
    goreMark: (x: number, y: number, z: number, nx: number, ny: number, nz: number, size = 1) => gore?.mark(x, y, z, nx, ny, nz, size),
    /** Bullet wounds drawn (null below full gore), and the wounds on one body by part. */
    get wounds() { return wounds?.count ?? null; },
    woundsOn: (key: string) => wounds?.on(key) ?? [],
    /** Shoot a wound onto a drawn body from `from` to `to` (big: a shotgun mess), as a server hit would. */
    goreWound: (key: string, from: number[], to: number[], big = false) => wounds?.hit(ragdolls, key, from, to, big) ?? false,
    goreBody: (x: number, y: number, z: number, on = true) => {
      debugBodies.length = 0;
      if (on) debugBodies.push({ key: 'debug', x, y, z });
    },
    get gore() { return gore ? { ...gore.marks, hits: gore.hits } : null; },
    /** Dismemberment counts (limbs lying about, chunks, bleeding stumps, heads burst, limbs cut); null below full gore. */
    get dismember() { return dismember?.counts ?? null; },
    /** Parts cut off a body by ragdoll key ('p1003'), for tests. */
    severed: (key: string) => ragdolls.severed(key),
    /** The part of a dead body a round from `from` to `to` would pass through, for tests. */
    traceDead: (from: number[], to: number[]) => { const hit = ragdolls.traceDead(from, to); return hit && { key: hit.key, part: hit.part }; },
    /** For screenshots: cut a part off a dead body now (a 'head' bursts), hit along (dx, dz). */
    goreCut: (key: string, part: string, dx = 0, dz = -1) => dismember?.cut(ragdolls, key, part, [dx, 0, dz]) ?? false,
    get gaitSpeed() { return locomotion.get(playerId)?.speed ?? null; },
    get strafeWeights() { return locomotion.get(playerId)?.strafeWeights ?? null; },
    /** The local body's drawn heading, and its head's facing in the world (yaw, rad), for tests of turning. */
    get bodyYaw() {
      const avatar = avatars.get(playerId);
      const head = avatar?.getObjectByName('Bip01_Head');
      if (!avatar) return null;
      const f = head ? new THREE.Vector3(0, 0, 1).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion())) : null;
      return { body: avatar.rotation.y, head: f ? Math.atan2(f.x, f.z) : null };
    },
    remotes: [] as PlayerSnapshot[],
    /** The seat panel's rows while in a multi-seat aircraft (null otherwise). */
    seats: null as SeatRow[] | null,
    /** The getting-in or shooting-out line by a vehicle (vehicle-prompt.ts), null when none shows. */
    vehiclePrompt: null as string | null,
    press: (code: string, down: boolean) => input.press(code, down),
    /** The on-screen controls' state, for tests that drive the phone layouts. */
    touch: input.touch,
    /** The vehicle a Use press would get into now (0 for none). */
    get boardable() { return predictor?.state ? sim.boardableVehicle(predictor.state)?.id ?? 0 : -1; },
    renderInfo: () => ({ ...renderer.info.render, ...renderer.info.memory }),
    /**
     * Of renderInfo()'s geometries and textures, how many are shared, load-once resources on the GPU: the loaded models'
     * (AssetLibrary.modelResources) and the accessories' cache. Both are bounded, so the perf soak takes them out of its
     * growth check: which of them the laps happened to draw first moved the totals with no leak.
     */
    sharedOnGpu: () => {
      const r = renderer as unknown as { _geometries?: { has(g: object): boolean }; info: { memoryMap?: WeakMap<object, unknown> } };
      const { geometries, textures } = haveAssets ? assets.modelResources() : { geometries: new Set<THREE.BufferGeometry>(), textures: new Set<THREE.Texture>() };
      for (const g of accessoryGeometries()) geometries.add(g);
      let geo = 0;
      let tex = 0;
      for (const g of geometries) if (r._geometries?.has(g)) geo++;
      for (const t of textures) if (r.info.memoryMap?.has(t)) tex++;
      return { geometries: geo, textures: tex };
    },
    /** Isla Larga's dressing: triangles drawn per mesh (visible meshes only) and the draws. */
    islaDressing: () => islaDressingView?.stats() ?? null,
    /** Hides Isla Larga's dressing (A/B measurements). */
    hideIslaDressing: (hide: boolean) => {
      if (islaDressingView) islaDressingView.hidden = hide;
    },
    /** Debug: every texture on the GPU with the bytes the memory count gives it, largest first. */
    textures: () => textureLedger.list(world.scene),
    /** Debug: each texture-set map's load time (download plus KTX2 transcode), in load order. */
    mapLoads: () => assets.mapLoads,
    /** Debug: KTX2 transcodes still queued, and how long the finished ones took (wait plus transcode, ms). */
    transcodes: () => assets.transcodes,
    /** The scene, for draw-call profiling in perf scripts. */
    get scene() { return world.scene; },
    /** Meshes small-feature culling hides right now; `setMinFeatureSize(0)` turns it off. */
    get smallCulled() { return smallCull.hidden; },
    setMinFeatureSize: (ratio: number) => smallCull.reset(ratio),
    /** Loaded streaming cells, and a way to change the radius that loads or unloads at once (a negative radius unloads them all). */
    get cells() { return streamer?.loaded ?? []; },
    setStreamRadius: (r: number) => { if (!streamer) return; streamer.radius = r; streamer.settle(); },
    /**
     * Debug: draws the scene once with frustum culling off, so everything loaded is on the GPU whichever way the camera
     * faces. The renderer counts only what it has drawn, so without this a mesh at the edge of the view made counts differ.
     */
    async drawAll(): Promise<void> {
      const culled: THREE.Object3D[] = [];
      world.scene.traverse((o) => {
        if (o.frustumCulled) {
          o.frustumCulled = false;
          culled.push(o);
        }
      });
      try {
        // A shader met mid-game builds in the background and its mesh skips drawing (and isn't counted) until it's done
        // (deferred-builds.ts): build everything this frame meets at once, so every loaded mesh is on the GPU when this
        // returns. Counting while builds waited read a late first draw as a leak.
        await shaderBuilds.hurry(() => renderer.renderAsync(world.scene, camera));
      } finally {
        for (const o of culled) o.frustumCulled = true;
      }
    },
    /**
     * Debug: builds real Miami's view whole now (its ground, bay bed, blockout and far proxy, normally a few ms a frame,
     * minutes of SwiftShader frames), once the camera has brought it in and its blockout is attached. True once built.
     */
    buildMiami: () => {
      if (!miamiView?.blockout) return false;
      miamiView.buildAll();
      return true;
    },
    /** Debug: draws the view once with every shader in it built at once (deferred-builds.ts), so counts taken next see it whole. */
    buildView: () => shaderBuilds.hurry(() => renderer.renderAsync(world.scene, camera)),
    /** Moves the kit/shell switch distance (metres), e.g. 0 to see every cell as shells. */
    setLodDistance: (d: number) => { lod.distance = d; },
    /** Pins the hour (0..24) for screenshots and tests; null goes back to the room's clock. */
    /** Pins the hour (null follows the room's clock). `settle` bakes the sky light at once, as a jump in time does. */
    setTime: (h: number | null, settle = true) => { pinnedHour = h; if (h !== null) { hour = h; world.setTimeOfDay(h, settle); } },
    get hour() { return hour; },
    /** Sky bakes into image lighting so far. */
    get envBakes() { return world.envBakes; },
    /** Whether the bay is in sight and its planar reflection drawn (null on tiers without one). */
    get waterInSight() { return waterSight ? waterSight.seen : null; },
    get renderer() { return renderer; },
    get dayClock() { return dayClock; },
    /** Screenshots only (with swingSpeed 0): freezes every melee swing at this many seconds in. */
    set swingAge(a: number) { for (const id of avatars.keys()) weapons.swingTo(id, a); },
    /** Screenshots only (with swingSpeed 0): holds every draw from the holster at this many seconds in. */
    set drawAge(a: number) { for (const id of avatars.keys()) weapons.drawTo(id, a); },
    set photoYaw(a: number) { photoYaw = a; },
    setYaw: (yaw: number) => { input.yaw = yaw; input.noteLook(); },
    /** The camera's heading (the orbit yaw), for tests of the free-look camera. */
    get yaw() { return input.yaw; },
    setPitch: (pitch: number) => { input.pitch = pitch; },
    /** For screenshots: where a world point is drawn now, in CSS pixels from the canvas's top left (null behind the camera). */
    screenOf: (x: number, y: number, z: number): { x: number; y: number } | null => {
      const p = new THREE.Vector3(x, y, z).project(camera);
      if (p.z > 1) return null;
      const r = renderer.domElement.getBoundingClientRect();
      return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
    },
    /** Where the camera is and the point it orbits (after walls and ceilings pull it in), for tests and screenshots. */
    get camera() { return { x: camera.position.x, y: camera.position.y, z: camera.position.z, tx: camTarget.x, ty: camTarget.y, tz: camTarget.z }; },
    /** For tests and screenshots: hold the jet's stick at this deflection (-1 push .. 1 pull), or null to let the mouse have it. */
    holdStick: (stick: number | null) => { input.stickHold = stick; },
    /**
     * For tests: aims at a point (over the shoulder, as the server traces the shot) and reports
     * whether the shot would get there: no wall, car or other player in the way.
     */
    aim: (x: number, y: number, z: number): boolean => {
      const me = predictor?.state;
      if (!me) return false;
      let yaw = Math.atan2(-(x - me.x), -(z - me.z));
      for (let k = 0; k < 3; k++) yaw = Math.atan2(-(x - (me.x + Math.cos(yaw) * SHOULDER_OFFSET)), -(z - (me.z - Math.sin(yaw) * SHOULDER_OFFSET)));
      const flat = Math.hypot(x - (me.x + Math.cos(yaw) * SHOULDER_OFFSET), z - (me.z - Math.sin(yaw) * SHOULDER_OFFSET));
      const ray0 = aimRay(me.x, me.y, me.z, yaw, 0, aimHeight(me));
      const pitch = Math.atan2(y - ray0.oy, flat);
      input.yaw = yaw;
      input.pitch = pitch;
      const ray = aimRay(me.x, me.y, me.z, yaw, pitch, aimHeight(me));
      const dist = Math.hypot(x - ray.ox, y - ray.oy, z - ray.oz);
      const wall = sim.physics.raycast(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, dist)?.t ?? Infinity;
      if (wall < dist - 0.3) return false;
      return debug.remotes.every((r) => {
        const t = (r.x - ray.ox) * ray.dx + (r.z - ray.oz) * ray.dz;
        return t < 0 || t > dist || Math.hypot(ray.ox + ray.dx * t - r.x, ray.oz + ray.dz * t - r.z) > 1.2;
      });
    },
    /** For tests: aims the gun at the nearest flying gull as this client draws it, and returns how far away it is (Infinity for none). */
    aimBird: (): number => {
      const me = predictor?.state;
      if (!me) return Infinity;
      const b = birds.nearest(input.viewTick, me.x, me.y + 1.4, me.z);
      if (!b) return Infinity;
      debug.aim(b.x, b.y, b.z);
      return Math.hypot(b.x - me.x, b.y - me.y, b.z - me.z);
    },
    /** For tests: aims the speargun from the chest at the nearest fish as drawn, and returns how far off it is (Infinity for none). */
    aimFish: (): number => {
      const me = predictor?.state;
      if (!me) return Infinity;
      const y = me.y + SPEAR_HEIGHT;
      // The tick this client draws the world at, which the server rewinds the fish to.
      const f = nearestFish(me.x, y, me.z, input.viewTick, spearUi.latest);
      if (!f) return Infinity;
      // The spear runs through the crosshair from over the right shoulder, so turn until that line meets the fish.
      let yaw = input.yaw;
      for (let k = 0; k < 4; k++) {
        const o = spearRay(me.x, me.y, me.z, yaw, 0);
        yaw = Math.atan2(-(f.x - o.ox), -(f.z - o.oz));
      }
      const o = spearRay(me.x, me.y, me.z, yaw, 0);
      input.yaw = yaw;
      input.pitch = Math.atan2(f.y - o.oy, Math.hypot(f.x - o.ox, f.z - o.oz));
      return f.distance;
    },
    /** For tests and screenshots: where each fish of species `kind` (a FishKind) is as drawn now. */
    fishOfKind: (kind: number) => fishOfKind(kind, input.viewTick, spearUi.latest),
    /** Screenshots: a round flying along (x, z) in car `id`'s frame went through its driver (the next slump goes that way); `forgetDriver` seats a fresh one. */
    pushDriver: (id: number, x: number, z: number) => drivers.push(id, { x, z }),
    forgetDriver: (id: number) => drivers.forget(id),
    /** Screenshots: a round from `from` to `to` through the driver of car `id` (the blood and the push), as the server would report it. */
    seatedShot: (id: number, from: number[], to: number[]) => {
      const v = sim.vehicles.get(id);
      if (!v) return;
      carGlass.sync([v], [{ shooter: 0, from: from as [number, number, number], to: to as [number, number, number], target: 0, head: false, car: id, seated: true }], true);
    },
    /** Screenshots: a small-arms hit now, `metal` (a car's body: pale sparks) or a wall's (dust and chips), at a point struck along (dx, dy, dz). */
    bulletHit(x: number, y: number, z: number, dx: number, dy: number, dz: number, metal: boolean) {
      if (metal) fx.gunImpact(x, y, z, dx, dy, dz, y - 1, true);
      else fx.wallChip(x, y, z, -dx, -dy, -dz, y - 1.5);
    },
    /** Screenshot camera: [x, y, z, targetX, targetY, targetZ], or null to follow the player again. */
    view: null as number[] | null,
    /** Screenshot camera following our own body: [right, up, back] (m) in its heading's frame, or null. */
    follow: null as number[] | null,
    /** The last hits on people the server reported (who, which part, whether it came off), for tests. */
    hits: [] as { shooter: number; target: number; head: boolean; zone: number; sever: boolean }[],
    /** For screenshots: seat a street-cast driver (1 + look) in a car by id. */
    occupants: {} as Record<number, number>,
    /** For screenshots: draws these cars at these poses instead of where the server has them (replaying a recorded tumble frame by frame). */
    /** Poses forced onto aircraft by id, for screenshots (a recorded fall replayed frame by frame). */
    aircraftPose: {} as Record<number, Partial<VehicleSnapshot>>,
    /** Overrides on a boat's pose as drawn (e.g. `{ wrecked: true, wreckAge: 0 }` blows it up locally), for screenshots. */
    boatPose: {} as Record<number, Partial<VehicleSnapshot>>,
    /** How many boat-wreck fires burn this frame (deck fires, slicks, pieces), for tests. */
    boatFires: () => ({ deck: deckFires.length, slicks: slicks.length, pieces: boatPieces.length }),
    /** Steps the boats (a wreck breaking up, its pieces flying, floating and burning) and the effects on by `seconds` in sixtieths. */
    boatAdvance: (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        marine.update(withBoatPose(boatPoses), 1 / 60, debug.view ? { x: debug.view[3]!, z: debug.view[5]! } : { x: camera.position.x, z: camera.position.z });
        burnBoats(1 / 60);
        fx.update(1 / 60, camera, 0.35 + 0.65 * (1 - world.night), world.night);
      }
    },
    carPose: {} as Record<number, { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; wrecked?: boolean; vy?: number; slumped?: boolean }>,
    get roof() { return fleet.roof; },
    /** Each fleet's roof top in its car's frame (road at y = 0), for checking that seated heads clear it. */
    get carRoofs() { return fleets.map((f) => ({ id: f.style.id, y: f.roof.y, loaded: f.loaded, onGpu: f.loaded && !f.warming })); },
    get carsDrawn() { return fleets.reduce((n, f) => n + f.drawn, 0); },
    /** Loads every car style this tier draws now instead of on first sight (perf soak: a police cruiser that turned up mid-soak read as growth). */
    loadCarStyles() { fleets.forEach((_, i) => loadFleet(i)); },
    /** Loads the street furniture now instead of after eight seconds of play (which under SwiftShader is a minute on the clock). */
    loadFurniture() { if (haveAssets) void streetFurniture.load(assets, showFurniture).catch((e: unknown) => console.warn('street furniture failed to load', e)); },
    get policeBars() { return policeLights.drawn; },
    get boatBars() { return boatLights.drawn; },
    /** Who sat at the controls of something last frame, and where their body was drawn (tests). */
    get seated() { return [...seatedLast].map((id) => { const a = avatars.get(id); return { id, visible: !!a?.visible, at: a ? [a.position.x, a.position.y, a.position.z] : null, scale: a?.scale.x }; }); },
    /** The military aircraft as drawn this frame, ours where prediction puts it (screenshots and tests). */
    get aircraft() { return aircraftPoses; },
    /** Our missile seeker (the F-35's, or a Stinger aimed down): what it's on, 0 searching, 1 acquiring, 2 locked; and the warning we're under (lock-hud.ts WarnLevel). */
    get seeker() { return { target: lockHud.target, state: lockHud.state, incoming: lockHud.incoming, warning: lockHud.warning }; },
    /** Tank smoke screens standing, as drawn. */
    get smokeScreens() { return smokeView.count; },
    /** Screenshots: draw us carjacking car `car` (an extra car, say) at progress `u` (0..1), or null. */
    jack: null as { car: number; u: number } | null,
    /** Cars whose driver is being hauled out this frame (tests). */
    get hauling() { return drivers.hauling; },
    /** Carjack throws waiting for someone to go down near them. */
    get jackThrows() { return jackThrows.size; },
    /** Where person `id` is drawn (feet), or null. */
    drawnAt: (id: number) => { const v = drawnAt(id); return v ? { x: v.x, y: v.y, z: v.z } : null; },
    /** Extra cars drawn as if from a snapshot (for visual checks of liveries, light bars and drivers). */
    extraCars: [] as CarPose[],
    /** For screenshots and tests: holds a car's brake and reversing lamps (0..1) whatever its speed says, by car id. */
    lampHold: {} as Record<number, { brake?: number; reverse?: number }>,
    /** Tail lamp halos drawn last frame (after dark). */
    get tailHalos() { return carLights.halos; },
    /** Tests and screenshots: hold every drawbridge open in this client's drawing and physics (the server's schedule aside). */
    openBridges: false,
    /** Shader builds moved off the frame that first drew them: still pending, and the last ones' materials and costs. */
    /** The fixed light pool: the point lights holding a slot this frame, and every point light it met (by name or parent's name). */
    get lightPool() {
      const name = (l: THREE.Object3D): string => l.name || l.parent?.name || '';
      return { lit: pointLights.lit.map(name), seen: [...pointLights.seen].map(name) };
    },
    /** Times the world scene's light set changed mid-game (each rebuilt every lit shader in view); should stay 0. */
    get lightKeyChanges() { return pointLights.keyChanges; },
    /** Real Miami's lazy view is built, and how many of its colliders the prediction world holds (docs/MIAMI-ISLAND.md). */
    /**
     * Miami's polygon buildings here (F6 #1574): whether the room allows their destruction, whether the prediction has
     * their source (`on`), each building cut into chunks (its id, chunks and how many are down), what the simulation
     * holds for them, and their meshes (drawn, still to build, triangles, build times in ms).
     */
    get miamiPoly() {
      return {
        destruction: miamiDestruction,
        source: miamiPoly !== null,
        on: sim.miamiPolyOn,
        cut: sim.destruction.polyBuilt().map((b) => ({ id: b.id, index: b.index, chunks: b.count, down: sim.destruction.downIn(b), handingOver: sim.polyHandingOver(b.index), toppled: sim.destruction.topples.has(b.index) })),
        held: { ...sim.destruction.polyCounts, colliderWait: sim.polyPending, excluded: miamiColliders?.excludedCount ?? 0 },
        pendingTopples: [...polySession.pending.keys()],
        meshes: miamiView?.poly?.counts ?? null,
        list: miamiView?.poly?.list() ?? [],
        timing: miamiView?.poly ? { ...miamiView.poly.timing } : null,
        massingCut: miamiView?.blockout?.cutCount ?? 0,
      };
    },
    /** Measuring: hides (or shows again) the cut buildings' meshes, so a frame's draws and triangles can be read with and without them. */
    showMiamiPoly(on: boolean): void {
      if (miamiView?.poly) miamiView.poly.group.visible = on;
    },
    get miami() { return { view: miamiView !== null, coast: miamiCoastReady(), hold: miamiHold, holdGaveUp: miamiHoldTimer.gaveUp, tiles: sim.physics.zoneTiles('miami'), buildingTilesLoaded: miamiColliders?.tileCounts ?? null, blockoutLoaded: miamiView?.blockout?.loaded ?? 0, building: miamiView?.building ?? false, colliders: sim.physics.zoneBuilt('miami'), buildingTiles: sim.physics.zoneMeshCount('miami'), blockout: miamiView?.blockout ? { ...miamiView.blockout.counts, pending: miamiView.blockout.pending } : null, far: miamiView?.far ? { ...miamiView.far.counts } : null, tables: miamiView?.tables?.counts ?? null }; },
    get shaderBuilds() { return { pending: shaderBuilds.pending, redraws: shaderBuilds.redraws, log: shaderBuilds.log }; },
    /** Screenshots: a fixed frame time (s) instead of the real one, so a slow software renderer still steps in 60 fps frames. */
    fixedDt: null as number | null,
    /**
     * Screenshots: draws the world from this server tick, moving on by each frame's time (with fixedDt, in even steps
     * however slow the renderer), so a software-rendered page can film a few seconds of play frame by frame. Needs
     * `?buffer=` big enough to keep the snapshots it lags behind; null draws live again.
     */
    replayTick: null as number | null,
    /** Screenshots: frames left to run before the loop idles (null runs freely). */
    frameBudget: null as number | null,
    /** Frames the renderer has drawn (moves only while the loop reaches its draw). */
    get framesDrawn() { return renderer.info.frame; },
    /** Errors the frame loop caught and skipped (frame-guard.ts), and a message to throw from every frame (tests). */
    frameErrors: [] as FrameError[],
    throwInFrame: null as string | null,
    /** Set when the GPU device was lost (the page then reloads into the same room). */
    deviceLost: null as string | null,
    /** The WebGPU device, for perf scripts that listen for its errors (null on WebGL2). */
    gpuDevice: () => (renderer.backend as { device?: GPUDevice }).device ?? null,
    /** The map: open state, waypoint and route (e2e and screenshots). */
    map: mapUi,
  };

  const target = new THREE.Vector3();
  /** On foot, the head the shoulder point sits beside this frame (shoulderCam), and the camera's walls and ceilings. */
  const headPoint = new THREE.Vector3();
  let shoulderCam = false;
  const cameraCollision = new CameraCollision();
  const camTarget = new THREE.Vector3();
  const camWanted = new THREE.Vector3();
  // On foot the destroyer's deck and superstructure keep the camera out (walking her deck); aboard, her stations' views pass through her.
  const sphereCast: SphereCast = (ox, oy, oz, dx, dy, dz, max, radius) => sim.physics.sphereCast(ox, oy, oz, dx, dy, dz, max, radius, !predictor?.state?.vehicle);
  /** In Blackwater Caves the sweeps also stop at the tunnels' stone as its formula has it (camera-collision.ts). */
  const caveSphereCast = withCaveStone(sphereCast);
  /** The camera's distance as drawn while swimming: it glides between the open water's and the tunnels' (cave zoom). */
  let swimBase = 0;
  /** The walk-in buildings' storeys as the camera sees them (as the bank's): closer in, and under the ceiling. */
  const walkInPlans = sim.destruction.buildings.map((b) => b.plan);
  /** How far inside a walk-in building the camera is, eased (World.setRoomShade). */
  let roomShade = 0;
  const walkInIndoors = (x: number, z: number, y: number): { room: { ceiling: number } } | null => {
    const room = walkInRoomAt(walkInPlans, x, z, y);
    return room ? { room } : null;
  };
  /** How far over the waterline the swimming camera looks from: the head, or 0 (the spear's line) when diving armed. */
  const SWIM_HEAD = 0.45;
  let headLift = SWIM_HEAD;
  /** The on-foot camera's height over the feet: eases down to a crouch or prone aim height (stance.ts) and back. */
  let eyeHeight = 1.5;
  /** How far the camera has moved to the eye aiming down the sights (0..1, before easing), and where the eye is. */
  let adsCam = 0;
  /** The sniper scope's zoom step, sway, breath and kick (scope.ts). */
  const scope = new Scope();
  const adsEye = new THREE.Vector3();
  let accumulator = 0;
  /** The estimated server tick of the last frame (photo mode holds the world at it). */
  let lastEstimatedTick = 0;
  /** The local player's drawn pose before the latest tick; frames between ticks blend from it. */
  let previous: { x: number; z: number; yaw: number } | null = null;
  /** The driven car's body attitude before the last predicted step, blended like `previous`. */
  let previousBody = { pitch: 0, roll: 0, air: false };
  /** The local player's height before the latest tick (a rider in the air rises and falls between ticks). */
  let previousY = 0;
  /** Riders seen in the air last frame, by player id, for the clack when their wheels come down. */
  const aloft = new Map<number, number>();
  const chaseYaw = new ChaseYaw();
  const jetCamera = new JetCamera();
  const cameraZoom = new CameraZoom();
  let last = performance.now();

  // `?stats`: frame-time readout for checking the budget on a real device.
  const frameStats = new FrameStats();
  const unmountStats = params.has('stats')
    ? mountStatsOverlay(frameStats, () => {
        const i = renderer.info.render;
        return `${profile.tier} ${debug.backend}  ${i.drawCalls} draws  ${(i.triangles / 1000).toFixed(0)}k tris`;
      })
    : undefined;

  /** Shader builds go to the background (deferred-builds.ts) once the loading screen is done. */
  let buildsDeferred = false;
  // WebGPU starts the handshake alongside the initial shader draw. On WebGL, keep the original pre-join draw: synchronous shader
  // compilation on a slow device can otherwise hold the first input past the server's handshake deadline.
  (window as unknown as { __game: typeof debug }).__game = debug;
  loading.step('shaders');
  /** Frames drawn since the first snapshot, and when it came: the loading screen waits for the view's shaders. */
  let framesSinceSnapshot = 0;
  let firstSnapshotAt = 0;
  let completeSpawnFrames = 0;
  // A subsystem that throws is logged and skipped for that frame; the frame is still drawn (frame-guard.ts).
  const frameGuard = new FrameGuard();
  debug.frameErrors = frameGuard.errors;
  renderer.setAnimationLoop(() => {
    if (debug.holdFrames) return;
    frameGuard.run(gameFrame, () => frame.render());
    // A shutter press: copy the canvas now, in the same task as the render (a WebGPU canvas is cleared once presented).
    if (photoShot) {
      const done = photoShot;
      photoShot = null;
      grabFrame(renderer.domElement).then(done, () => done(null));
    }
  });
  // The GPU process can drop the WebGPU device (a driver reset, the GPU out of memory). Nothing draws after that and
  // three only logs it, so the picture froze with the sound still playing. Reload into the same room instead: the
  // character waits 30 s for us. Once only per few minutes, so a device that keeps failing lands on the home screen.
  renderer.onDeviceLost = (info: { api: string; message: string; reason: string | null }) => {
    console.error(`GPU device lost (${info.api}, ${info.reason ?? 'unknown'}): ${info.message}`);
    debug.deviceLost = info.message || 'lost';
    if (ended) return;
    let last = 0;
    try { last = Number(sessionStorage.getItem('reloadedForDeviceLoss') ?? 0); } catch { /* storage off */ }
    if (Date.now() - last < 5 * 60_000) {
      badge.status('Graphics stopped: reload the page');
      return;
    }
    try { sessionStorage.setItem('reloadedForDeviceLoss', String(Date.now())); } catch { /* storage off */ }
    saveRejoin({ room: roomId, resume });
    badge.status('Graphics reset, reloading…');
    window.setTimeout(() => location.reload(), 500);
  };
  function gameFrame(render: () => void): void {
    // Joining: the first frame has drawn (every shader in view compiled) and the Join is out, but no snapshot has come
    // yet. Nothing changes under the loading screen until one does, so draw nothing: each step of the handshake (the
    // socket opening, the Hello, the first snapshots) waits for the page to be free, and a slow device's frame took
    // seconds (four on CI's software renderer at Medium), which made the join take three frames longer.
    if (!loading.finished && snapshotCount === 0) {
      if (!connection.started && debug.backend === 'webgpu') {
        loading.step('join');
        connection.connect();
      } else if (connection.started) return;
    }
    // Screenshots: with a frame budget set, only that many more frames run (a film steps one frame per picture).
    if (debug.frameBudget !== null) {
      if (debug.frameBudget <= 0) return;
      debug.frameBudget--;
    }
    const now = performance.now();
    // The isles' ground stands well before anyone predicted (or a ragdoll near the camera) can reach it: a jet covers
    // ISLE_REACH in about three seconds, and a key's ground is ready the frame its box comes in reach. Only once we're
    // in the world: before the first snapshot the camera sits at the origin, not where we'll be.
    if (predictor?.state) {
      sim.physics.buildIslesNear(predictor.state.x, predictor.state.z, ISLE_REACH);
      sim.physics.buildIslesNear(camera.position.x, camera.position.z, ISLE_REACH);
      // Real Miami's colliders, as the server's zone has them: built near the player, freed once well clear.
      const miami = miamiDistance(predictor.state.x, predictor.state.z, MIAMI_ZONE_REACH + MIAMI_RANGE_SLACK + 1);
      miamiPlayerNear = miami <= MIAMI_ZONE_REACH;
      miamiZoneHeld = miami <= MIAMI_ZONE_REACH + MIAMI_RANGE_SLACK;
      // (Not before the coast's rings are in: until then its lands are stand-in hulls, miami/coast.ts.)
      const miamiCoast = miamiCoastReady() && miamiCrossings !== null;
      if (miamiPlayerNear && !miamiCoast) loadMiamiCoast();
      // Until its coast and buildings are in round us, the player stands (miamiHold): a place link straight into Miami.
      // A hold that outlasts 15 s (the coast or blockout failed to load, and keeps failing) gives up and says
      // so, rather than standing the player there for good.
      // So does the hand-over of old damage to the prediction (PolySession.catchUp): a hole the server has is open here.
      miamiHold = miamiHoldTimer.update(miamiPlayerNear && (!miamiCoast || !miamiColliders || polySession.catchingUp), now);
      if (miamiPlayerNear && miamiCoast) {
        // Its ground, seawalls and crossings, then its buildings once the data is in: a share a frame, nearest the player first
        // (all at once within 40 m), in the tiles within MIAMI_PREDICT_REACH of the player, freed a tile's width past it
        // (residency.ts: only the player and their vehicle are predicted here; the server's zone holds more).
        sim.physics.openZone('miami', miamiCrossings!);
        sim.physics.fillZone('miami', [predictor.state], 80, 40, MIAMI_PREDICT_REACH);
        sim.physics.trimZone('miami', [predictor.state], MIAMI_PREDICT_REACH + MIAMI_TILE_SLACK, 2);
        miamiColliders?.build(sim.physics, [predictor.state], 600, 40, MIAMI_PREDICT_REACH);
        miamiColliders?.trim(sim.physics, [predictor.state], MIAMI_PREDICT_REACH + MIAMI_TILE_SLACK, 2);
      } else if (miami > MIAMI_ZONE_REACH + MIAMI_RANGE_SLACK) sim.physics.freeZone('miami');
      // Lazy destruction districts, as the server's: built near the player or the camera, freed once well clear and whole
      // (one with damage stays until the server's rebuild stands it up).
      for (const d of sim.destruction.districts) {
        const away = Math.min(districtDistance(d, predictor.state.x, predictor.state.z), districtDistance(d, camera.position.x, camera.position.z));
        if (away <= DISTRICT_REACH) sim.wakeDistrict(d.name);
        else if (away > DISTRICT_REACH + DISTRICT_SLACK && sim.destruction.built(d.name)) sim.freeDistrict(d.name);
      }
    }
    frameStats.push(now, now - last);
    if (debug.throwInFrame) throw new Error(debug.throwInFrame);
    // Under the loading screen every shader in view builds at once, as fast as possible; once it's gone, a shader met
    // mid-game builds in the background a few ms a frame (deferred-builds.ts). `?builds=sync` keeps every build in its
    // frame (to compare); `?builds=now` defers from the first frame (to debug).
    if (!buildsDeferred && params.get('builds') !== 'sync' && (loading.finished || params.get('builds') === 'now')) {
      buildsDeferred = true;
      shaderBuilds.enable(world.scene);
    }
    // Allow catching up a few input samples after a slow frame, but not a long stall (tab in background).
    const realDt = debug.fixedDt ?? Math.min(0.25, (now - last) / 1000);
    // Photo mode stops the world's clock (every system moves by frameDt) but not the input loop's, which keeps the
    // character standing still and acknowledged.
    const frameDt = photo.active ? 0 : realDt;
    last = now;

    // Remote players are drawn in the past; the server rewinds them to this tick when our shots arrive.
    // The kill cam: once the snapshot showing us dead has come in, the world is drawn from the buffer, held at the replay's tick.
    const killFrame = killCam.pending ? killCam.update(now, selfSnap?.health ?? 100, buffer.oldestTick, buffer.latestTick) : null;
    if (killFrame?.started) {
      buffer.hold();
      cameraCollision.reset();
      killUi.show(killCam.death!, () => killCam.cancel());
      killShown = true;
    } else if (killShown && !killFrame) {
      buffer.release();
      killUi.hide();
      killShown = false;
    }
    if (debug.replayTick !== null) debug.replayTick += frameDt / TICK_DT;
    const estimatedTick = debug.replayTick ?? (killFrame ? killFrame.tick + INTERP_DELAY_TICKS : photo.active ? photoTick : buffer.latestTick + (now - lastSnapshotAt) / 1000 / TICK_DT);
    lastEstimatedTick = estimatedTick;
    debug.viewTick = estimatedTick - INTERP_DELAY_TICKS;
    input.viewTick = Math.max(0, Math.round(estimatedTick - INTERP_DELAY_TICKS));

    // A door gunner looks out of their door: the view turns only as far as the gun does (so the camera never swings
    // round into the cabin), and taking the gun faces it straight out.
    {
      const craft = predictor?.vehicle;
      const seat = predictor?.state?.seat;
      const gun = craft && seat ? doorGun(craft, seat) : null;
      if (craft && gun) {
        const fresh = gunnedSeat !== seat;
        input.yaw = gunnerViewYaw(craft.yaw, gun, input.yaw, fresh);
        // Counts as a look, so the ride-along camera doesn't swing it round behind the nose.
        if (fresh) input.noteLook();
      }
      gunnedSeat = gun ? seat : undefined;
    }

    // Fixed-rate input: each sample is one simulation step on both client and server.
    accumulator += realDt;
    input.touch.driving = (predictor?.state?.vehicle ?? 0) !== 0;
    // A toggled drive-by aim ends on exit, death or a seat change.
    input.aimContext = input.touch.driving && (selfSnap?.health ?? 0) > 0 ? (predictor?.state?.vehicle ?? 0) * 16 + (predictor?.state?.seat ?? 0) + 1 : 0;
    // The pilot's controls (a passenger has none).
    const flyingIn = predictor?.vehicle && isAircraft(predictor.vehicle) && !predictor.state?.seat ? predictor.vehicle : null;
    input.touch.flying = !!flyingIn;
    input.touch.jet = !!flyingIn && isJet(flyingIn);
    // Touch: SHOOT and ROCKETS show for any armed aircraft (the Black Hawk's pilot has only the missiles).
    input.touch.gun = !!flyingIn && (!!aircraftGun(flyingIn) || !!aircraftLauncher(flyingIn));
    // The jet on its wings (or rolling down the runway, nozzle aft): the mouse's vertical movement is its stick.
    // The jet wing is flown the same way: the mouse's vertical movement is its stick (shared/jet-wing.ts).
    input.stickMode = (!!flyingIn && isJet(flyingIn) && !hoverSet(flyingIn) && !flyingIn.wrecked && (flyingIn.health ?? 1) > 0) || (!!predictor?.state && isJetWing(predictor.state));
    input.touch.tank = input.touch.driving && !!predictor?.vehicle && isTank(predictor.vehicle);
    input.touch.himars = input.touch.driving && !!predictor?.vehicle && isHimars(predictor.vehicle);
    input.touch.sub = input.touch.driving && !!predictor?.vehicle && isSub(predictor.vehicle) && !predictor.state?.seat;
    input.touch.ship = input.touch.driving && !!predictor?.vehicle && isDestroyer(predictor.vehicle) && !predictor.state?.seat;
    // A Black Hawk's door gunner fires the minigun with the same SHOOT button.
    const touchGunner = !!predictor?.vehicle && (!!doorGun(predictor.vehicle, predictor.state?.seat) || isDestroyerGunner(predictor.vehicle, predictor.state?.seat) || !!shipMount(predictor.vehicle, predictor.state?.seat) || isCoastalGun(predictor.vehicle));
    input.touch.aboard = input.touch.driving && !!predictor?.vehicle && isDestroyer(predictor.vehicle);
    input.touch.station = input.touch.aboard && !input.touch.ship;
    input.touch.missile = input.touch.station && isMissileStation(predictor?.vehicle, predictor?.state?.seat);
    input.touch.driveBy = input.touch.driving && !input.touch.tank && !input.touch.himars && !!selfSnap && (touchGunner || driveByWeapon(selfSnap.weapon, selfSnap.owned ?? 0) !== null);
    input.touch.swimming = !!predictor?.state && inWater(predictor.state);
    input.touch.stance = predictor?.state ? stanceOf(predictor.state) : 0;
    const myRide = predictor?.state?.ride ? sim.rides.get(predictor.state.ride) : undefined;
    input.touch.riding = !!predictor?.state?.ride;
    input.touch.gliding = !!predictor?.state && isWing(predictor.state);
    input.touch.stomp = !stomps.has(playerId) && !!selfSnap && selfSnap.health > 0 && !selfSnap.down && stompable(predictor?.state, debug.dogs, playerId);
    input.touch.jetWing = !predictor?.state ? 0 : isJetWing(predictor.state) ? 2 : wantsJetWing(predictor.state, { buttons: Buttons.Flare }) ? 1 : 0;
    input.touch.board = (myRide?.kind ?? RideKind.Board) === RideKind.Board;
    input.touch.drone = droneNow ? (droneNow.kind === DroneKind.Robot ? 3 : droneNow.kind === DroneKind.Bomb ? 2 : 1) : 0;
    input.touch.jetpack = !!predictor?.state?.jetpack && !input.touch.driving;
    while (accumulator >= TICK_DT) {
      accumulator -= TICK_DT;
      if (!predictor || !connection.open) continue;
      const bent = drunkInput.bend(input.sample(), drunkShown, localTick, predictor.state?.vehicle !== 0 && !!predictor.state?.vehicle);
      // A fish heavier than the bag is carried at half pace, with no sprint and no diving (the server sees only this input).
      const raw = fishUi.hauling && !predictor.state?.vehicle ? haulInput(bent) : bent;
      // X beside a dog starts the head-stomp: the press goes to the server, and from then we stand still (as the server holds us) until it's over.
      if ((raw.buttons & Buttons.Flare) !== 0 && !stomps.has(playerId) && selfSnap && selfSnap.health > 0 && !selfSnap.down && stompable(predictor.state, debug.dogs, playerId)) stompLock = STOMP_LOCK_TICKS;
      else if (stompLock > 0 || stomps.has(playerId)) {
        raw.moveX = 0;
        raw.moveZ = 0;
        raw.buttons = 0;
        if (stompLock > 0) stompLock--;
      }
      if (miamiHold) {
        raw.moveX = 0;
        raw.moveZ = 0;
        raw.buttons &= ~(Buttons.Jump | Buttons.Rise | Buttons.Sprint);
      }
      // Browsing the gun store's menu: standing at the counter, hands off the trigger.
      if (storeUi.isOpen) {
        raw.moveX = 0;
        raw.moveZ = 0;
        raw.buttons = 0;
      }
      // On the gaming floor nobody fires; at the table you stay put (the server holds the seat too).
      // Playing roulette at the rail holds the player there too: E steps up to the table and away again.
      const seated = casinoUi.seat >= 0 || casinoUi.playingRoulette;
      if (casino && casinoUi.seat < 0 && (raw.buttons & Buttons.Use) && (casinoUi.playingRoulette || casinoUi.nearRoulette)) {
        casinoUi.setRoulette(!casinoUi.playingRoulette);
        raw.buttons &= ~Buttons.Use;
      }
      // In the water guns stay quiet; with the head under, Fire is the speargun's (the server decides what it hits).
      const unarmed = predictor.state && inWater(predictor.state) && !canSpearfish(predictor.state) ? { ...raw, buttons: raw.buttons & ~Buttons.Fire } : raw;
      // A rod out: Fire charges a cast (counted here for the power bar as the server counts it) and reels.
      const angling = rodReady();
      if (angling && fishingPhase() === FishingPhase.Idle && raw.buttons & Buttons.Fire) {
        if (castFrom < 0 && !fireWasDown) castFrom = localTick;
      } else castFrom = -1;
      const cmd = quantizeInput(casino ? { ...unarmed, moveX: seated ? 0 : raw.moveX, moveZ: seated ? 0 : raw.moveZ, buttons: unarmed.buttons & ~(Buttons.Fire | Buttons.Aim | (seated ? Buttons.Sprint : 0)) } : unarmed);
      // In the Black Hawk a number key is a seat: a taken one isn't asked for (we'd predict the move and snap back).
      const craft = predictor.vehicle;
      if (cmd.select !== undefined && craft && seatKeys(craft) && !seatFree(crew, cmd.select, playerId)) delete cmd.select;
      // At a casino table L leaves it (casino-ui.ts): it doesn't also walk the robot dog out.
      if (seated && cmd.select === Weapon.RobotDog) delete cmd.select;
      previous = predictor.visual;
      previousY = predictor.state?.y ?? 0;
      const body = predictor.vehicle;
      previousBody = { pitch: body?.pitch ?? 0, roll: body?.roll ?? 0, air: body?.vy !== undefined };
      previousDrone = predictor.drone ? { x: predictor.drone.x, y: predictor.drone.y, z: predictor.drone.z } : null;
      predictor.apply(cmd);
      driveThrottle = -cmd.moveZ;
      connection.sendInput(cmd);
      localTick++;
      // On the court Fire is the shot: count its charge as the server will, and draw no gunfire.
      hoops.sample(playerId, (cmd.buttons & Buttons.Fire) !== 0, (cmd.buttons & Buttons.Reload) !== 0, predictor?.state ?? null);
      volley.sample(playerId, (cmd.buttons & Buttons.Fire) !== 0);
      const hooping = hoops.isPlaying(playerId) || volley.isPlaying(playerId);
      const me = predictor.state;
      const weapon = WEAPONS[selfSnap?.weapon ?? 0]!;
      // In the water Fire is the speargun (or nothing): the server's shot draws it.
      const armed = (cmd.buttons & Buttons.Fire) !== 0 && localTick >= nextLocalShot && !(predictor.state && inWater(predictor.state)) && !angling;
      const firePress = (cmd.buttons & Buttons.Fire) !== 0 && !fireWasDown;
      fireWasDown = (cmd.buttons & Buttons.Fire) !== 0;
      // A click on the laid mortar that can't fire (under cover, the last round just gone, the next still loading):
      // the ring and the readout flash red with why, so it never just does nothing.
      if (firePress && weapon.mortar && mortarAimNow && (!mortarAimNow.clear || localTick < nextLocalShot || !!selfSnap?.reloading || (selfSnap?.ammo ?? 0) <= 0)) mortarRefused = performance.now() / 1000;
      // Pulling the trigger with nothing to fire (reloading or out of rounds) clicks, once per press.
      const fireHeld = (cmd.buttons & Buttons.Fire) !== 0;
      // Working one of the fort's guns: Fire is the gun's (the server's cannonball draws it, with its bang).
      const myFortGun = fortGunsManned.find((g) => g.gunner === playerId)?.gun ?? -1;
      if (fireHeld && !wasFireHeld && myFortGun < 0 && me && selfSnap && selfSnap.health > 0 && !me.vehicle && !hooping && !angling && (weapon.kind === 'gun' || weapon.kind === 'launcher') && (selfSnap.reloading || selfSnap.ammo <= 0) && !stanceBusy(me) && !inWater(me)) audio.dryFire(selfSnap.weapon);
      wasFireHeld = fireHeld;
      if ((cmd.buttons & Buttons.Fire) !== 0 && me && !me.vehicle && canSpearfish(me) && localTick >= nextLocalSpear) {
        // The speargun fires as the server will (it reloads on the same clock): kick, and a shaft out along the aim.
        nextLocalSpear = localTick + SPEAR_RELOAD_TICKS;
        const pitch = cmd.pitch ?? 0;
        const ray = spearRay(me.x, me.y, me.z, cmd.yaw, pitch);
        const t = sim.physics.raycast(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, SPEAR_RANGE)?.t ?? SPEAR_RANGE;
        weapons.spearFired(playerId, pitch);
        spears.launch(playerId, spearFrom(playerId, [ray.ox, ray.oy, ray.oz]), [ray.ox + ray.dx * t, ray.oy + ray.dy * t, ray.oz + ray.dz * t]);
      }
      const myTank = me?.vehicle ? sim.vehicles.get(me.vehicle) : undefined;
      const myAircraft = myTank && isAircraft(myTank) ? myTank : undefined;
      if (myFortGun >= 0) {
        // Nothing here: the gun's shot isn't predicted (its reload and arc are the server's).
      } else if (myTank && isTank(myTank) && !myTank.wrecked && selfSnap && selfSnap.health > 0) {
        // The tank's guns: Fire is the main gun, Aim the coax beside it. Both leave from the barrel as the server fires them.
        if ((cmd.buttons & Buttons.Fire) !== 0 && localTick >= cannonLoaded) {
          cannonLoaded = localTick + CANNON_RELOAD_TICKS;
          rocketsView.predictShell(playerId, myTank, localTick);
          audio.cannon({ x: myTank.x, y: myTank.y + 2, z: myTank.z }, true);
        }
        if ((cmd.buttons & Buttons.Aim) !== 0 && localTick >= nextCoax) {
          nextCoax = localTick + COAX_INTERVAL;
          const m = coaxMuzzle(myTank);
          const t = sim.physics.raycast(m.x, m.y, m.z, m.dx, m.dy, m.dz, 220, myTank.id)?.t ?? 220;
          audio.localCoax();
          tracers.add([m.x, m.y, m.z], [m.x + m.dx * t, m.y + m.dy * t, m.z + m.dz * t]);
        }
      } else if (myTank && isHimars(myTank) && myTank.driver === playerId) {
        // A HIMARS's trigger: the server looses the salvo (its rockets aren't predicted); we mirror its reload for the readout.
        const pitch = cmd.pitch ?? 0;
        if ((cmd.buttons & Buttons.Fire) !== 0 && (cmd.buttons & Buttons.Sights) !== 0 && !myTank.wrecked && localTick >= salvoLoaded && himarsAimNow?.clear && podLaid(myTank, cmd.yaw, himarsElevation(pitch))) {
          const left = podRounds || SALVO_ROCKETS;
          podRounds = left - 1;
          salvoLoaded = localTick + (left > 1 ? SALVO_RIPPLE_TICKS : HIMARS_RELOAD_TICKS);
        }
      } else if (myTank && isCoastalGun(myTank) && myTank.driver === playerId && selfSnap && selfSnap.health > 0 && !selfSnap.down) {
        // A Turtle Rocks battery gun: the shell leaves the muzzle at once, on the ready rack's clock as the server keeps it.
        if ((cmd.buttons & Buttons.Fire) !== 0 && coastalGunReady(coastalRack, localTick)) {
          coastalGunFire(coastalRack, localTick);
          const m = coastalGunMuzzle(myTank);
          rocketsView.predictNavalShell(playerId, myTank, localTick, m);
          audio.navalGun({ x: m.x, y: m.y, z: m.z }, true);
          fx.navalMuzzle(m.x, m.y, m.z, m.dx, m.dz, camera);
        }
      } else if (myTank && isDestroyerGunner(myTank, me?.seat) && !myTank.wrecked && selfSnap && selfSnap.health > 0 && !selfSnap.down) {
        // The destroyer's 5-inch: the shell leaves the muzzle at once, on the drum's clock as the server keeps it.
        if ((cmd.buttons & Buttons.Fire) !== 0 && mk45Ready(mk45Loader, localTick)) {
          mk45Fire(mk45Loader, localTick);
          rocketsView.predictNavalShell(playerId, myTank, localTick);
          const m = mk45Muzzle(myTank);
          audio.navalGun({ x: m.x, y: m.y, z: m.z }, true);
          fx.navalMuzzle(m.x, m.y, m.z, m.dx, m.dz, camera);
        }
      } else if (myTank && isMissileStation(myTank, me?.seat)) {
        // The missile station: the reload control cycles its mode, as the server does; launches come with the server's word.
        if (cmd.buttons & Buttons.Reload) missileModeLocal = (missileModeLocal + 1) % MISSILE_MODES;
      } else if (myTank && shipMount(myTank, me?.seat) && !myTank.wrecked && selfSnap && selfSnap.health > 0 && !selfSnap.down) {
        // A close-in mount: its burst is heard at once (the Phalanx's while its barrels aren't locked out, mirrored
        // from the server's heat rule); the rounds come with the server's word.
        const mount = shipMount(myTank, me?.seat)!;
        const firing = (cmd.buttons & Buttons.Fire) !== 0 && localTick >= nextLocalShot;
        const phalanx = mount === PHALANX;
        if (phalanx ? phalanxTick(phalanxHeatLocal, firing) : firing) {
          nextLocalShot = localTick + mount.weapon.interval;
          audio.localAircraftShot(phalanx ? 'phalanx' : 'chain');
        }
      } else if (myAircraft && doorGun(myAircraft, me?.seat) && myAircraft.health !== 0 && !myAircraft.wrecked && selfSnap && selfSnap.health > 0 && !selfSnap.down && (cmd.buttons & Buttons.Fire) !== 0 && localTick >= nextLocalShot) {
        // A door gunner's minigun: its burst is heard at once; the rounds come with the server's word.
        nextLocalShot = localTick + MINIGUN.interval;
        audio.localAircraftShot('minigun');
      } else if (myAircraft && me?.seat) {
        // Riding in an aircraft's cabin: no gun to fire.
      } else if (myAircraft && aircraftGun(myAircraft) && myAircraft.health !== 0 && !myAircraft.wrecked && selfSnap && selfSnap.health > 0 && (cmd.buttons & Buttons.Fire) !== 0 && localTick >= nextLocalShot) {
        // The pilot's gun: one round every few ticks, as the server fires them. The sound is ours at once.
        nextLocalShot = localTick + aircraftGun(myAircraft)!.weapon.interval;
        audio.localAircraftShot(isJet(myAircraft) ? 'cannon' : 'chain');
      } else if (dogTriggerHeld || (me && !me.vehicle && dogCarriers.has(playerId))) {
        // A dog in our arms: the trigger throws it (the server's arc draws it), and stays the dog's until let go.
        dogTriggerHeld = fireHeld;
      } else if (hooping) {
        // Nothing: the ball's flight comes from the server.
      } else if (me?.ride) {
        // On a board Fire is the kickflip; nobody shoots from a ride.
      } else if (weapon.kind === 'throw' && me && selfSnap) {
        // A throw: Fire held gets it ready (the arm cocks back), let go throws it, as the server does; ours flies at once.
        const fire = (cmd.buttons & Buttons.Fire) !== 0;
        const seated = me.vehicle ? sim.vehicles.get(me.vehicle) : undefined;
        // At the wheel only while aiming out of the window, and never through the windscreen.
        const able = selfSnap.health > 0 && !selfSnap.down && !inWater(me) && (!me.vehicle || (!!seated && selfSnap.driveBy !== undefined && (cmd.buttons & Buttons.Aim) !== 0 && driveByThrowFrom(me.x, me.y, me.z, seated, cmd.yaw, cmd.pitch ?? 0) !== null));
        if (localCook && (!able || localCook.weapon !== selfSnap.weapon)) {
          localCook = null;
          weapons.windUp(playerId, false);
        } else if (!localCook && fire && able && localTick >= nextLocalShot && !stanceBusy(me) && !onLedge(me) && !selfSnap.reloading && selfSnap.ammo > 0) {
          localCook = { at: localTick, weapon: selfSnap.weapon };
          weapons.windUp(playerId, true);
        } else if (localCook && !fire) {
          const kind = (WEAPONS[localCook.weapon]!.throws ?? 0) as ThrownKind;
          const pitch = cmd.pitch ?? 0;
          throwablesView.predict({ kind, thrower: playerId, ...((seated && driveByThrowFrom(me.x, me.y, me.z, seated, cmd.yaw, pitch)) || throwOrigin(me.x, me.y, me.z, cmd.yaw, pitch, aimHeight(me))), ...throwVelocity(kind, cmd.yaw, pitch, me.vx, me.vz), ...(seated ? { clear: seated.id } : {}) }, localTick);
          weapons.threw(playerId);
          nextLocalShot = localTick + WEAPONS[localCook.weapon]!.interval;
          localCook = null;
        } else if (localCook && WEAPONS[localCook.weapon]!.throws === ThrownKind.Grenade && localTick - localCook.at >= GRENADE_FUSE_TICKS) {
          // Held too long: it goes off in the hand (the server's blast shows it).
          localCook = null;
          weapons.windUp(playerId, false);
        }
      } else if (armed && me && selfSnap && selfSnap.health > 0 && !me.vehicle && weapon.kind === 'melee') {
        // The swing starts at once; the server lands it after the same wind-up.
        nextLocalShot = localTick + weapon.interval;
        weapons.swing(playerId);
        // A dog in front of us: it's a kick (as the server will make it).
        const kicking = selfSnap.weapon === Weapon.Fists && meleeTarget(me.x, me.y, me.z, cmd.yaw, weapon, debug.dogs.filter((d) => d.health > 0 && !d.down && d.act !== DogAct.Carried && d.act !== DogAct.Thrown)) !== null;
        if (kicking) locomotion.get(playerId)?.kick((weapon.windup ?? 0) * TICK_DT);
        else if (selfSnap.weapon === Weapon.Fists) locomotion.get(playerId)?.punch((weapon.windup ?? 0) * TICK_DT);
        audio.swing(selfSnap.weapon, { x: me.x, y: me.y + 1.2, z: me.z }, true);
      } else if (armed && me && selfSnap && selfSnap.health > 0 && !me.vehicle && weapon.kind === 'charge') {
        // The throw (or the lay) starts at once; the server's charge arrives a round trip later. C4 waits for a free
        // one (MAX_C4 out); a mine always goes (the oldest is taken up).
        if (firePress && !stanceBusy(me) && !onLedge(me) && !inWater(me) && (selfSnap.weapon === Weapon.Mine || selfSnap.ammo > 0)) {
          nextLocalShot = localTick + weapon.interval;
          weapons.swing(playerId);
          audio.charge('throw', { x: me.x, y: me.y + 1.2, z: me.z }, true);
        }
      } else if (armed && me && selfSnap && selfSnap.health > 0 && !me.vehicle && weapon.kind === 'flame') {
        // Fire comes out the moment we press, as the server's does, while there's fuel and we're dry.
        if (!stanceBusy(me) && !onLedge(me) && !selfSnap.reloading && selfSnap.ammo > 0 && !inWater(me)) {
          nextLocalShot = localTick + weapon.interval;
          localFlamed = localTick;
        }
      } else if (armed && me && !me.vehicle && weapon.mortar && (!mortarAimNow?.clear || !!selfSnap?.reloading || (selfSnap?.ammo ?? 0) <= 0)) {
        // Under cover, or the next round not yet down the tube, it won't fire (the server refuses too): no sound and no
        // muzzle flash (the readout says why, above).
      } else if (armed && me && selfSnap && selfSnap.health > 0 && !me.vehicle && !stanceBusy(me) && !onLedge(me) && !selfSnap.reloading && selfSnap.ammo > 0) {
        nextLocalShot = localTick + weapon.interval;
        const aim = aimRay(me.x, me.y, me.z, cmd.yaw, cmd.pitch ?? 0, aimHeight(me), (cmd.buttons & Buttons.Sights) !== 0 && sightsAtEye(selfSnap.weapon));
        weapons.fire(playerId);
        if (selfSnap.weapon === Weapon.Rifle) scope.shot();
        audio.localShot(selfSnap.weapon);
        // A rocket: ours flies at once, and the server's takes it over when it arrives. No tracers.
        if (weapon.mortar) {
          // The bomb goes down the tube now, on the launch the server works out from the same aim.
          const aim = mortarAim(me.x, me.y, me.z, cmd.yaw, cmd.pitch ?? 0, mortarGround);
          rocketsView.predictMortar(playerId, aim.tube, cmd.yaw, aim.pitch, aim.kind, localTick);
          const mouth = mortarView.mouth(playerId, mortarMouth) ?? mortarMouth.set(aim.tube.x, aim.tube.y, aim.tube.z);
          const dir = rocketDirection(cmd.yaw, aim.pitch);
          fx.mortar(mouth.x, mouth.y, mouth.z, dir.dx, dir.dy, dir.dz, mouth.y - me.y, camera);
        } else if (weapon.kind === 'launcher') rocketsView.predict(playerId, me.x, me.y, me.z, cmd.yaw, cmd.pitch ?? 0, localTick, me, weapon.seeker ? RocketKind.Stinger : RocketKind.Rpg);
        else {
          const from = tracerFrom(playerId, [me.x + Math.cos(cmd.yaw) * 0.25, me.y + aimHeight(me) - 0.15, me.z - Math.sin(cmd.yaw) * 0.25]);
          // A shotgun's pellets each get a tracer, in the server's pattern (its seed differs, so the spread does too).
          for (const ray of weapon.pellets ? pelletRays(aim, weapon.pellets, weapon.spread ?? 0, localTick) : [aim]) {
            const t = sim.physics.raycast(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, weapon.range)?.t ?? weapon.range;
            const end = [ray.ox + ray.dx * t, ray.oy + ray.dy * t, ray.oz + ray.dz * t];
            tracers.add(from, end);
            if (t < weapon.range) roundEnded([ray.ox, ray.oy, ray.oz], end);
          }
        }
      } else if (armed && me?.vehicle && selfSnap && selfSnap.driveBy !== undefined && (cmd.buttons & Buttons.Aim) !== 0 && !selfSnap.reloading && selfSnap.ammo > 0) {
        // Out of the car window: the same ray the server fires, through the car's own body and never out of its windscreen.
        const car = sim.vehicles.get(me.vehicle);
        // Only within the seat's arc, as the server allows it (drive-by.ts): no tracer for a round it refuses.
        const taken = car ? [...(car.driver ? [0] : []), ...debug.remotes.filter((r) => r.vehicle === car.id && r.seat).map((r) => r.seat!)] : [];
        const ray = car && !driveByExit(car, me.seat ?? 0, cmd.yaw, cmd.pitch ?? 0, taken).blocked ? driveByRay(me.x, me.y, me.z, car, cmd.yaw, cmd.pitch ?? 0, me.seat ?? 0) : null;
        if (ray) {
          nextLocalShot = localTick + weapon.interval;
          const t = sim.physics.raycast(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, weapon.range, me.vehicle)?.t ?? weapon.range;
          weapons.fire(playerId);
          audio.localShot(selfSnap.weapon);
          tracers.add(tracerFrom(playerId, [ray.ox, ray.oy, ray.oz]), [ray.ox + ray.dx * t, ray.oy + ray.dy * t, ray.oz + ray.dz * t]);
        }
      }
    }
    const sampled = buffer.sample(estimatedTick - INTERP_DELAY_TICKS, TICK_DT);
    const remotes = sampled.filter((p) => p.id !== playerId);
    // The replay shows us too: the buffer's pose of our own body, as another player (the real body is dead where it fell).
    const killMe = killFrame ? sampled.find((p) => p.id === playerId) : undefined;
    if (killMe) remotes.push({ ...killMe, id: killGhostId() });
    debug.remotes = remotes;
    // The seat panel: who's where in the aircraft we're in (our own seat as predicted, the pilot from the vehicle).
    {
      const craft = predictor?.vehicle;
      const me = predictor?.state;
      crew = craft && me && seatKeys(craft) ? crewOf(craft, [...remotes, { id: playerId, vehicle: me.vehicle, seat: me.seat }]) : new Map();
      const rows = craft && seatKeys(craft) && !craft.wrecked ? seatRows(craft, crew, playerId) : null;
      seatHud.update(rows);
      debug.seats = rows;
    }
    const seen = new Set<number>();
    for (const p of remotes) {
      seen.add(p.id);
      const avatar = avatarFor(p.id);
      avatar.position.set(p.x, p.y + swimLift(p), p.z);
      avatar.rotation.y = bodyTurn.yaw(p.id, p.yaw, frameDt, p.vehicle !== 0);
      tipSwimmer(p.id, avatar, frameDt, p.mode === MoveMode.Swim && !p.vehicle);
      // A drunk on foot sways and lurches a little; sober or down (a ragdoll owns the body then) they stand true.
      const sway = p.drunk && !p.down && !p.vehicle ? bodySway(p.drunk / 100, personal(p.id), estimatedTick * TICK_DT) : null;
      avatar.rotation.z = sway ? sway.lean : 0;
      if (sway) avatar.rotation.y += sway.turn;
    }
    for (const id of [...avatars.keys()]) if (id !== playerId && !castMember(id) && !seen.has(id)) removeAvatar(id);
    // The dealer, croupier, pit boss and a few guests stand in their places while the gaming room is loaded.
    if (casinoRoom) {
      casinoRoom.update(frameDt);
      if (predictor?.state) casinoRoom.standAt(predictor.state.x, predictor.state.z);
      for (const c of CASINO_CAST) {
        const who = avatarFor(c.id);
        who.position.set(c.x, 0, c.z);
        who.rotation.y = c.yaw;
      }
    } else for (const c of CASINO_CAST) if (avatars.has(c.id)) removeAvatar(c.id);
    // The gaming room, the bank and the tower rooms are pockets south of the map: only people on the same side of the walls are drawn.
    const selfSpace = predictor?.state ? spaceOf(predictor.state.x, predictor.state.z) : '';
    const inTower = predictor?.state ? towerRoomAt(predictor.state.x, predictor.state.z) : null;
    if (inTower !== (towerRoom?.room ?? null)) {
      const wasTower = towerRoom?.room.tower;
      towerRoom?.dispose();
      if (inTower?.tower !== wasTower) {
        for (const t of towerViews.values()) t.dispose();
        // Synchronous pipelines: the plain sea is a new material, and an async build would leave it undrawn in the one render.
        const capture = (): Map<string, THREE.RenderTarget> => withSyncPipelines(renderer, () => captureTowerViews(renderer, world.scene, inTower!.tower, profile.towerView));
        towerViews = inTower && profile.towerView > 0 ? (bay ? bay.withPlainSurface(capture) : capture()) : new Map();
      }
      const view = (face: ViewFace): THREE.Texture | undefined => (inTower ? towerViews.get(viewKey(inTower, face))?.texture : undefined);
      towerRoom = !inTower ? null : inTower.tower === 'maravela' ? new HotelFloorView(inTower, haveAssets ? assets : null, { lights: profile.tier !== 'low', textureSize: profile.kitTextureSize, environment: { load: () => interiorLight.load('music-hall'), intensity: HOTEL_ENV } }, view) : new TowerRoomView(inTower, profile.tier !== 'low', view('south'));
      if (towerRoom) world.scene.add(towerRoom.group);
    }

    // Vehicles: the one we drive comes from prediction, the rest are interpolated.
    // At the wheel the vehicle is ours to predict; riding along in someone else's, it's drawn interpolated like theirs.
    const inside = predictor?.state?.vehicle ?? 0;
    const driving = predictor?.state?.seat ? 0 : inside;
    const riding = predictor?.state?.seat ? inside : 0;
    const vehicles = buffer.sampleVehicles(estimatedTick - INTERP_DELAY_TICKS, TICK_DT);
    debug.vehicles = vehicles;
    carPoses.length = 0;
    boatPoses.length = 0;
    aircraftPoses.length = 0;
    armorPoses.length = 0;
    const seenCars = new Set<number>();
    // Carjacks under way: each car being pulled open, by whom and how far (ours from prediction, so it starts on time).
    const jackTargets = new Map<number, { thief: number; u: number }>();
    for (const p of remotes) {
      const u = jackPull(p);
      if (u !== null && p.jack) jackTargets.set(p.jack, { thief: p.id, u });
    }
    const ownJack = predictor?.state ? jackPull(predictor.state) : null;
    if (ownJack !== null && predictor?.state?.jack) jackTargets.set(predictor.state.jack, { thief: playerId, u: ownJack });
    if (debug.jack) jackTargets.set(debug.jack.car, { thief: playerId, u: debug.jack.u });
    jackClock.update(jackTargets, frameDt);
    // The driver is thrown as a jack passes JACK_EJECT: whoever the server puts there tumbles out with the shove.
    for (const j of jackClock.live()) {
      if ((jackWas.get(j.car) ?? 1) < JACK_EJECT && j.u >= JACK_EJECT) {
        const v = vehicles.find((c) => c.id === j.car) ?? debug.extraCars.find((c) => c.id === j.car);
        if (v) {
          const e = jackEject({ x: v.x, z: v.z, yaw: v.yaw, speed: v.speed ?? 0 });
          jackThrows.add(j.car, e.x, e.z, e.vx, e.vz, now / 1000);
        }
      }
      jackWas.set(j.car, j.u);
    }
    for (const id of jackWas.keys()) if (!jackClock.get(id)) jackWas.delete(id);
    for (const v of vehicles) {
      seenCars.add(v.id);
      const predicted = v.id === driving ? sim.vehicles.get(driving) : undefined;
      // Our own car is drawn where prediction puts it (set below), and its smoke starts there too.
      // A boat gets no wheel spray or tyre smoke: those drew white puffs up over its deck.
      const boat = isBoat(v);
      // A Turtle Rocks battery gun (coastal-guns.ts): the scanned gun in its pit (cays-battery.ts) turns to its aim
      // (ours from prediction); it has no car body of its own.
      if (isCoastalGun(v)) {
        const aimed = predicted ?? v;
        cays?.battery.aim(v.id - COASTAL_GUN_ID_BASE, aimed.turret ?? 0, aimed.gun ?? 0);
        continue;
      }
      if (isAircraft(v)) {
        const pose: AircraftPose = { ...v, ...debug.aircraftPose[v.id] };
        // Smoke and fire when hit, at the airframe's engines, and the wreck burning along its length.
        const spec = aircraftSpec(v);
        const ax = predicted?.x ?? pose.x;
        const ay = predicted?.y ?? pose.y;
        const az = predicted?.z ?? pose.z;
        fx.aircraft({ id: v.id, x: ax, y: ay + spec.centre, z: az, yaw: predicted?.yaw ?? pose.yaw, health: v.health, wrecked: pose.wrecked, half: spec.halfLength, engine: isJet(v) ? spec.halfLength * 0.8 : 1, ground: groundUnder(ax, ay + 1, az, v.id), falling: !!pose.wrecked && (pose.vy ?? 0) < -1 }, frameDt * debug.fxSpeed);
        // Its door guns: each where its gunner aims (ours from the mouse this frame), spinning while they fire.
        if (doorGuns(v).length) {
          const guns = new Map<number, DoorGunAim>();
          const recent = now - 160;
          for (const r of remotes) {
            const gun = r.vehicle === v.id && r.seat ? doorGun(v, r.seat) : null;
            if (gun && r.health > 0) guns.set(r.seat!, { ...doorGunAim(pose, gun, r.yaw, r.aim ?? 0), firing: (lastShotAt.get(r.id) ?? -Infinity) > recent });
          }
          const mySeat = inside === v.id ? predictor?.state?.seat : undefined;
          const myGun = mySeat ? doorGun(v, mySeat) : null;
          if (myGun && (selfSnap?.health ?? 0) > 0) guns.set(mySeat!, { ...doorGunAim(pose, myGun, input.yaw, input.pitch), firing: input.firing || (lastShotAt.get(playerId) ?? -Infinity) > recent });
          if (guns.size) pose.guns = guns;
        }
        fx.aircraft({ id: v.id, x: ax, y: ay + spec.centre, z: az, yaw: predicted?.yaw ?? pose.yaw, health: v.health, wrecked: pose.wrecked, half: spec.halfLength, engine: isJet(v) ? spec.halfLength * 0.8 : 1, ground: groundUnder(ax, ay + 1, az, v.id), falling: !!pose.wrecked && (pose.vy ?? 0) < -1, afloat: inSea(ax, ay, az) }, frameDt * debug.fxSpeed);
        // Into the bay: a splash as big and hard as it hit, white water while it wallows, bubbles as it sinks.
        fx.ditch(v.id, ax, ay, az, predicted?.yaw ?? pose.yaw, spec.halfLength, spec.halfWidth, !onLandOrWall(layout.lands, ax, az), frameDt * debug.fxSpeed);
        // Going up is the aircraft view's to see (it breaks the airframe up and calls onBreakup for the blast).
        aircraftPoses.push(pose);
        continue;
      }
      fx.car(predicted ? { ...v, x: predicted.x, y: predicted.y, z: predicted.z, yaw: predicted.yaw, speed: predicted.speed, vy: predicted.vy, lateral: predicted.lateral, wheelspin: predicted.wheelspin, surface: tyreSurface(layout, predicted.x, predicted.z), boat, own: true } : { ...v, surface: tyreSurface(layout, v.x, v.z), y: boat && v.wrecked ? (v.y ?? WATER_LEVEL) - marine.sunk(v.id) : v.y, boat }, frameDt);
      if (boat) {
        boatPoses.push(v);
        continue;
      }
      if (isLandModel(v)) {
        armorPoses.push({ id: v.id, model: v.model ?? 0, x: v.x, y: v.y, z: v.z, yaw: v.yaw, pitch: v.pitch, roll: v.roll, speed: v.speed, spin: v.spin, wheel: wheelAngle(v), wrecked: v.wrecked, ...(v.turret !== undefined ? { turret: v.turret } : {}), ...(v.gun !== undefined ? { gun: v.gun } : {}), ...(v.bags !== undefined ? { bags: v.bags } : {}) });
        continue;
      }
      carPoses.push({ id: v.id, x: v.x, y: v.y, z: v.z, yaw: v.yaw, pitch: v.pitch, roll: v.roll, wheel: wheelAngle(v), speed: v.speed, wrecked: v.wrecked, ...(v.crushed ? { crushed: true, crush: v.crush ?? 0 } : {}), driven: !!v.driver, occupant: v.driver ? 0 : (debug.occupants[v.id] ?? v.occupant), police: v.police, siren: v.siren, ...(v.dents ? { dents: v.dents } : {}), ...(v.flats ? { flats: v.flats } : {}), ...(v.vy !== undefined ? { vy: v.vy } : {}), ...(v.glass ? { glass: v.glass } : {}), ...(v.slumped ? { slumped: true } : {}), ...(jackClock.door(v.id) > 0 ? { door: jackClock.door(v.id) } : {}), ...(jackClock.get(v.id) ? { jack: jackClock.get(v.id)!.u } : {}), ...debug.carPose[v.id] });
    }
    // The smuggling run's buyer waits in his speedboat (client-drawn: the server has no boat there).
    const buyerBoat = smuggleView.buyerBoat();
    if (buyerBoat) boatPoses.push(buyerBoat);
    // Drawn test cars play a debug jack too (door and driver), unless the test sets them itself.
    for (const c of debug.extraCars) carPoses.push(jackClock.get(c.id) && c.door === undefined ? { ...c, door: jackClock.door(c.id), jack: jackClock.get(c.id)!.u } : c);
    for (const id of fxSeen) if (!seenCars.has(id)) {
      fx.forget(id);
    }
    fxSeen.clear();
    for (const id of seenCars) fxSeen.add(id);
    // Drivers are drawn at the controls once the seated clips are in (until then they're hidden inside). The dead and knocked down lie as ragdolls.
    const canSit = (id: number): boolean => !haveAssets || !locomotion.has(id) || locomotion.get(id)!.hasSeat;
    // Pilots sit in the cockpit where the model has room for one; the Black Hawk's model has its own pilots, but its
    // door gunners and the passengers on its bench show in the open cabin.
    const flownModel = new Map(aircraftPoses.map((a) => [a.id, a.model]));
    const hiddenAboard = (vid: number, seat?: number): boolean => flownModel.has(vid) && !aircraftSeatShown(flownModel.get(vid), seat ?? 0);
    for (const p of remotes) avatars.get(p.id)!.visible = (p.vehicle === 0 || (canSit(p.id) && !hiddenAboard(p.vehicle, p.seat))) && spaceOf(p.x, p.z) === selfSpace;

    // Flying our drone: where it is this frame (blended between prediction steps, like the body), for the camera.
    const flyingDrone = predictor?.drone && predictor.state?.pilot === predictor.drone.id ? predictor.drone : null;
    if (flyingDrone) {
      const t = Math.min(1, accumulator / TICK_DT);
      const from = previousDrone ?? flyingDrone;
      const x = from.x + (flyingDrone.x - from.x) * t;
      const y = from.y + (flyingDrone.y - from.y) * t;
      const z = from.z + (flyingDrone.z - from.z) * t;
      if (flyingDrone.kind === DroneKind.Robot) {
        const heading = flyingDrone.heading ?? flyingDrone.yaw;
        robotsView.setOwn({ id: flyingDrone.id, x, y, z, heading, yaw: input.yaw, aim: Math.max(ROBOT_PITCH_MIN, Math.min(ROBOT_PITCH_MAX, input.pitch)), vx: flyingDrone.vx, vz: flyingDrone.vz });
      } else dronesView.setOwn({ id: flyingDrone.id, x, y, z, yaw: input.yaw, vx: flyingDrone.vx, vz: flyingDrone.vz });
      droneNow = { id: flyingDrone.id, kind: flyingDrone.kind, x, y, z, yaw: input.yaw, roll: dronesView.drawn(flyingDrone.id)?.roll ?? 0, battery: flyingDrone.battery, tick: flyingDrone.tick };
    } else {
      dronesView.setOwn(null);
      robotsView.setOwn(null);
      droneNow = null;
    }
    input.droneKey = flyingDrone ? DRONE_REMOTES[flyingDrone.kind]! : null;

    // Local player: prediction plus smoothed correction.
    const self = predictor?.state;
    input.submerged = !!self && isSwimming(self) && swimDepth(self) > UNDERWATER + 0.1;
    if (predictor && self) {
      predictor.decay(frameDt);
      // Prediction steps at 30 Hz; blend between the last two steps so motion is smooth at any refresh rate.
      const visual = blendPose(previous, predictor.visual, accumulator / TICK_DT);
      const avatar = avatarFor(playerId);
      avatar.visible = !inside || (canSit(playerId) && !hiddenAboard(inside, self.seat));
      avatar.position.set(visual.x, self.y + swimLift(self), visual.z);
      avatar.rotation.y = bodyTurn.yaw(playerId, visual.yaw, frameDt, !!inside);
      tipSwimmer(playerId, avatar, frameDt, self.mode === MoveMode.Swim && !inside);
      drunkShown = easeStrength(drunkShown, selfSnap?.health ? (selfSnap.drunk ?? 0) : 0, frameDt);
      const mySway = drunkShown > 0 && !self.down && !inside ? bodySway(drunkShown, 0.37, estimatedTick * TICK_DT) : null;
      avatar.rotation.z = mySway ? mySway.lean : 0;
      if (mySway) avatar.rotation.y += mySway.turn * 0.5;
      // Down the sights the body (and the gun in its hands) turns exactly with the view, so the sights never drift off it.
      if (adsCam > 0 && !inside) avatar.rotation.y = input.yaw;
      // Our own boat: where prediction puts it, its trim and heel from the predicted hull.
      const ownBoat = driving ? boatPoses.findIndex((b) => b.id === driving) : -1;
      const hull = predictor.vehicle;
      if (ownBoat >= 0 && hull) {
        const t = Math.min(1, accumulator / TICK_DT);
        boatPoses[ownBoat] = { ...boatPoses[ownBoat]!, x: visual.x, y: hull.y, z: visual.z, yaw: visual.yaw, speed: hull.speed, lateral: hull.lateral, pitch: previousBody.pitch + (hull.pitch - previousBody.pitch) * t, roll: previousBody.roll + (hull.roll - previousBody.roll) * t };
      }
      // Our own aircraft: where prediction puts it, its height and attitude blended between the last two steps.
      const ownAir = driving ? aircraftPoses.findIndex((a) => a.id === driving) : -1;
      if (ownAir >= 0 && hull) {
        const t = Math.min(1, accumulator / TICK_DT);
        // The short way round (a roll passes ±π); over the top of a loop the angles flip (yaw and roll by π), so no blend.
        const flip = Math.abs(wrapAngle(hull.roll - previousBody.roll)) > 2;
        const pitch = flip ? hull.pitch : previousBody.pitch + wrapAngle(hull.pitch - previousBody.pitch) * t;
        const roll = flip ? hull.roll : previousBody.roll + wrapAngle(hull.roll - previousBody.roll) * t;
        aircraftPoses[ownAir] = { ...aircraftPoses[ownAir]!, x: visual.x, y: previousY + (hull.y - previousY) * t, z: visual.z, yaw: visual.yaw, pitch, roll, steer: hull.steer, shift: hull.shift, siren: !!hull.siren, vy: hull.vy };
      }
      // Our own Humvee or tank: where prediction puts it, with the predicted turret so it follows the mouse at once.
      const ownArmor = driving ? armorPoses.find((a) => a.id === driving) : undefined;
      const tracked = predictor.vehicle;
      if (ownArmor && tracked) {
        const t = Math.min(1, accumulator / TICK_DT);
        Object.assign(ownArmor, { x: visual.x, y: tracked.y, z: visual.z, yaw: visual.yaw, speed: tracked.speed, spin: tracked.spin, wheel: wheelAngle(tracked), pitch: previousBody.pitch + (tracked.pitch - previousBody.pitch) * t, roll: previousBody.roll + (tracked.roll - previousBody.roll) * t });
        if (tracked.turret !== undefined) ownArmor.turret = tracked.turret;
        if (tracked.gun !== undefined) ownArmor.gun = tracked.gun;
      }
      const own = driving ? carPoses.find((c) => c.id === driving) : undefined;
      if (own) {
        own.x = visual.x;
        // Up a ramp, down a beach, or sinking in the bay: where the prediction has the wheels.
        own.y = predictor.vehicle?.y ?? own.y;
        own.z = visual.z;
        own.yaw = visual.yaw;
        const car = predictor.vehicle;
        if (car) {
          // Taking off or landing, the pitch changes meaning (the road's tilt plus the springs', or the body's own in the
          // air), not the drawn attitude: blending across it would dip the body for a frame.
          const t = previousBody.air !== (car.vy !== undefined) ? 1 : Math.min(1, accumulator / TICK_DT);
          // The short way round: a car rolling over goes through ±π.
          own.pitch = previousBody.pitch + Math.atan2(Math.sin(car.pitch - previousBody.pitch), Math.cos(car.pitch - previousBody.pitch)) * t;
          own.roll = previousBody.roll + Math.atan2(Math.sin(car.roll - previousBody.roll), Math.cos(car.roll - previousBody.roll)) * t;
          own.wheel = wheelAngle(car);
          own.speed = car.speed;
          if (car.vy !== undefined) own.vy = car.vy;
          else delete own.vy;
        }
      }
      // Every car's body: on the road's tilt, or carrying its take-off angle through the air off a raised leaf.
      airTilt.update(carPoses, frameDt);
      // Off a deck or a seawall into deep water: a splash as big and hard as it went in, white water, bubbles as it
      // sinks (the aircraft's ditching effects). Only near the surface (the tracker sees it come down the last few
      // metres) and only where it's deep, so driving through the shallows off a beach doesn't splash every wave.
      for (const c of carPoses) {
        if (c.y < WATER_LEVEL + CAR_SPLASH_WATCH && seabedY(layout.lands, c.x, c.z) < WATER_LEVEL - 1)
          fx.ditch(c.id, c.x, c.y, c.z, c.yaw, CHEETAH.halfLength, CHEETAH.halfWidth, !onLandOrWall(layout.lands, c.x, c.z), frameDt * debug.fxSpeed);
      }
      // In the water the camera follows the swimmer's head, not a standing height.
      const drawnY = self.ride || ownAir >= 0 || isFalling(self) ? previousY + (self.y - previousY) * Math.min(1, accumulator / TICK_DT) : self.y;
      if (self.ride || isFalling(self)) avatar.position.y = drawnY;
      // With the speargun up the camera eases down onto the spear's line (it leaves from the chest), so the crosshair
      // at the screen centre is where the spear goes; otherwise it rides at the swimmer's head.
      headLift += ((canSpearfish(self) && !driving ? 0 : SWIM_HEAD) - headLift) * Math.min(1, frameDt * 8);
      eyeHeight += (aimHeight(self) - eyeHeight) * Math.min(1, frameDt * 6);
      target.set(visual.x, drawnY + (driving ? vehicleEye(hull ?? {}) : inWater(self) ? swimLift(self) + headLift : eyeHeight), visual.z);
      // Riding along: the camera follows the vehicle as it's drawn (interpolated, like everyone else's).
      const carried = riding ? (carPoses.find((c) => c.id === riding) ?? boatPoses.find((b) => b.id === riding) ?? armorPoses.find((t) => t.id === riding) ?? aircraftPoses.find((a) => a.id === riding)) : undefined;
      if (carried) target.set(carried.x, carried.y + vehicleEye("model" in carried ? carried : {}), carried.z);
      // Shooting out of a car the orbit's point eases over to the top of our own head, where the round leaves from
      // (driveByRay), so the camera can come in close behind us, under the roof, with our arm out of the window (#778).
      driveByCamK += ((inside && drivingBy() ? 1 : 0) - driveByCamK) * Math.min(1, frameDt * 5);
      const ownCar = inside && driveByCamK > 0 ? carPoses.find((c) => c.id === inside) : undefined;
      // Exactly the round's own start (over the shooter's shoulder, driveByRay), so the crosshair is on its line.
      const eye = ownCar ? driveByRay(ownCar.x, ownCar.y, ownCar.z, { id: ownCar.id, police: !!ownCar.police, x: ownCar.x, y: ownCar.y, z: ownCar.z, yaw: ownCar.yaw }, input.yaw, input.pitch, self.seat ?? 0) : null;
      driveByRoof = Infinity;
      if (eye && ownCar && driveByEye({ id: ownCar.id, x: ownCar.x, y: ownCar.y, z: ownCar.z, yaw: ownCar.yaw }, self.seat ?? 0)) {
        target.lerp(driveByAt.set(eye.ox, eye.oy, eye.oz), driveByCamK);
        // The camera stays under the headliner (pulled in along the view, so the aim stays true).
        driveByRoof = ownCar.y + carCabin(ownCar).roof - DRIVE_BY_ROOF_CLEAR / 2;
      }
      // A door gunner's camera sits close over their minigun's pintle, so they look along the gun.
      const manned = riding && self.seat ? aircraftPoses.find((a) => a.id === riding) : undefined;
      const mannedGun = manned ? doorGun(manned, self.seat) : null;
      if (manned && mannedGun) {
        const inboard = -mannedGun.side * 0.35;
        AircraftView.modelPoint(manned, mannedGun.pivot.right + inboard, mannedGun.pivot.up + GUNNER_EYE, -mannedGun.pivot.forward, target);
        // Over the right shoulder, as on foot, so the gunner's head isn't in the way.
        target.x += Math.cos(input.yaw) * GUNNER_SHOULDER;
        target.z -= Math.sin(input.yaw) * GUNNER_SHOULDER;
      }
      // At the destroyer's 5-inch the camera rides over the gun mount on the foredeck, not the station on the bridge.
      const shipGun = riding && self.seat === DESTROYER_GUN_SEAT ? boatPoses.find((b) => b.id === riding && isDestroyer(b)) : undefined;
      if (shipGun) {
        const c = Math.cos(shipGun.yaw);
        const s = Math.sin(shipGun.yaw);
        const [mx, my, mz] = MK45_MOUNT;
        target.set(shipGun.x + mx * c + mz * s, (shipGun.y ?? WATER_LEVEL) + my + NAVAL_EYE, shipGun.z - mx * s + mz * c);
      }
      // At a Turtle Rocks battery gun: close over the gun's breech, over the right shoulder (coastal-guns.ts).
      const coastalGun = driving && predictor?.vehicle && isCoastalGun(predictor.vehicle) ? predictor.vehicle : undefined;
      if (coastalGun) {
        // At the gunner's head behind the breech: the gun is ahead and below, not filling the view.
        const at = coastalGunnerAt(coastalGun);
        target.set(at.x, coastalGun.y + COASTAL_GUN_TRUNNION[1] + COASTAL_EYE, at.z);
        target.x += Math.cos(input.yaw) * GUNNER_SHOULDER;
        target.z -= Math.sin(input.yaw) * GUNNER_SHOULDER;
      }
      // At the Phalanx or a 25 mm mount: close over the gun, as a door gunner's camera is (warship-mounts.ts).
      const mountShip = riding && self.seat ? boatPoses.find((b) => b.id === riding && isDestroyer(b)) : undefined;
      const mountNow = mountShip ? shipMount(mountShip, self.seat) : null;
      if (mountShip && mountNow) {
        const c = Math.cos(mountShip.yaw);
        const s = Math.sin(mountShip.yaw);
        const [px, py, pz] = mountNow.pivot;
        target.set(mountShip.x + px * c + pz * s, (mountShip.y ?? WATER_LEVEL) + py + mountNow.eye, mountShip.z - px * s + pz * c);
      }
      // At the missile station: the orbit's point is the station's eye high over the bridge, the start of the server's
      // aim line for the land attack missile, so the crosshair is where it goes (warship-missiles.ts STATION_EYE).
      const missileShip = riding && self.seat ? boatPoses.find((b) => b.id === riding && isMissileStation(b, self.seat)) : undefined;
      if (missileShip) {
        const eye = shipPoint(missileShip, STATION_EYE);
        target.set(eye.x, eye.y, eye.z);
      }
      // Down or dead, the camera watches the body wherever it was thrown.
      const body = !inside && ragdolls.mode(`p${playerId}`) === 'limp' ? ragdolls.pelvis(`p${playerId}`, pelvis) : null;
      if (body) target.set(body.x, body.y + 0.9, body.z);
      // On foot the camera orbits a point over the right shoulder, matching the server's aim ray.
      else if (!inside) {
        headPoint.copy(target);
        shoulderCam = true;
        target.x += Math.cos(input.yaw) * SHOULDER_OFFSET;
        target.z -= Math.sin(input.yaw) * SHOULDER_OFFSET;
      }
      // In a car the camera turns with it and keeps wherever the player pointed it: no snapping back. In a tank the
      // view stays put in the world while the hull turns under it, so the turret holds its aim through a pivot.
      // An aircraft's nose follows the camera instead, so the camera never turns with it either. Riding along, it
      // turns with the vehicle as it's drawn.
      // The jet on its wings is the exception: it flies where it's pointed, so the camera turns with it (the mouse only
      // looks around it), and looks along its nose up and down (the mouse's vertical is the stick).
      const jetChase = ownAir >= 0 && input.stickMode && hull ? jetCamera.update(hull, frameDt) : null;
      // The jet wing's view looks along its flight path (the heading below is the glide's, with the player's look on top).
      const wingChase = !jetChase && isJetWing(self) && input.stickMode ? jetCamera.update({ yaw: visual.yaw, pitch: -pathAngle(self) }, frameDt) : null;
      if (!jetChase && !wingChase) jetCamera.reset();
      // A HIMARS laying its pod holds the view where it's aimed, as a tank's.
      const hullTurns = driving && (ownAir < 0 || !!jetChase) && !(predictor.vehicle && (isTank(predictor.vehicle) || isCoastalGun(predictor.vehicle) || (isHimars(predictor.vehicle) && (input.wantsSights || podUp(predictor.vehicle)))));
      // Flying a wingsuit the camera turns with the flight, as in a car, and swings in behind once it's spread.
      const glide = isWing(self) ? visual.yaw : null;
      input.yaw = chaseYaw.update(input.yaw, hullTurns ? (jetChase?.heading ?? visual.yaw) : carried && !("model" in carried && isTank(carried)) ? carried.yaw : glide, input.takeLooked(), frameDt);
      if (jetChase ?? wingChase) input.pitch = (jetChase ?? wingChase)!.pitch;
    }

    // Skateboards and bicycles: under their riders (ours where prediction puts us), the rest where they stand. Riders
    // stand on them side-on or sit on them; their bones are set after the clips run, below.
    const riderFrames = new Map<number, RiderFrame>();
    {
      const drawn = new Map<number, { id: number; p: Pick<PlayerState, 'x' | 'y' | 'z' | 'yaw' | 'airborne' | 'vy' | 'grind' | 'trick' | 'trickTicks' | 'steer' | 'speed'> }>();
      for (const p of remotes) if (p.ride && avatars.get(p.id)?.visible) drawn.set(p.ride, { id: p.id, p });
      const me = predictor?.state;
      const mine = avatars.get(playerId);
      if (me?.ride && mine) drawn.set(me.ride, { id: playerId, p: { ...me, x: mine.position.x, y: mine.position.y, z: mine.position.z, yaw: mine.rotation.y } });
      const poses: RidePose[] = [];
      for (const r of sim.rides.values()) {
        const d = drawn.get(r.id);
        if (!d) {
          if (r.rider === 0 || r.rider === playerId) poses.push({ id: r.id, kind: r.kind, x: r.x, y: r.y, z: r.z, yaw: r.yaw, speed: 0 });
          continue;
        }
        const p = d.p;
        poses.push({ id: r.id, kind: r.kind, x: p.x, y: p.y, z: p.z, yaw: p.yaw, speed: p.speed ?? 0, airborne: p.airborne, vy: p.vy, grind: p.grind, trick: p.trick, trickTicks: p.trickTicks });
        // The push: the speed rising on the flat means a foot on the ground.
        const s = strokes.get(d.id) ?? { speed: 0, phase: 0, pushing: 0 };
        const speed = p.speed ?? 0;
        const rising = speed > s.speed + 1e-3 && !p.airborne && !p.grind && speed < RIDE_SPECS[r.kind]!.top - 0.05;
        s.pushing = rising ? 0.4 : Math.max(0, s.pushing - frameDt);
        s.phase = s.pushing > 0 ? s.phase + frameDt * 7 : 0;
        s.speed = speed;
        strokes.set(d.id, s);
        const attitude = rideAttitude({ kind: r.kind, ...p });
        riderFrames.set(d.id, { kind: r.kind, x: p.x, y: attitude.y, z: p.z, yaw: p.yaw, bend: p.airborne ? 0.5 : p.grind ? 0.3 : 0.12, steer: p.steer ?? 0, stroke: r.kind === RideKind.Board && s.pushing > 0 ? s.phase : null, crank: ridesView.crankOf(r.id) });
        // Wheels down after the air: the clack.
        const was = aloft.get(d.id);
        if (p.airborne) aloft.set(d.id, Math.max(was ?? 0, -(p.vy ?? 0)));
        else if (was !== undefined) {
          aloft.delete(d.id);
          audio.rideLanding(r.kind === RideKind.Bike, { x: p.x, y: p.y, z: p.z }, was / 4.5);
        }
      }
      for (const id of [...strokes.keys()]) if (!riderFrames.has(id)) {
        strokes.delete(id);
        aloft.delete(id);
      }
      ridesView.update(poses, frameDt, camera.position);
      for (const [id, f] of riderFrames) {
        const avatar = avatars.get(id);
        if (!avatar) continue;
        const at = riderPlacement(f);
        avatar.position.set(at.x, at.y, at.z);
        avatar.rotation.y = at.yaw;
      }
    }

    // Third-person orbit camera, further back in a car.
    const atWheel = casinoUi.playingRoulette;
    const stoolNow = casinoUi.seat >= 0 ? BLACKJACK_STOOLS[casinoUi.seat] : undefined;
    // At the roulette rail the mouse is free too, so the felt can be clicked.
    const seatedNow = !!stoolNow || atWheel;
    if (atWheel && !wasSeated) document.exitPointerLock?.();
    if (!atWheel) casinoRoom?.roulette.hover(-1);
    if (stoolNow && !wasSeated) {
      // Sitting down: looking at the felt in front of you, and the mouse let go so the buttons can be clicked (drag to look).
      input.yaw = stoolNow?.yaw ?? 0;
      input.pitch = -0.78;
      document.exitPointerLock?.();
    }
    if (!seatedNow && wasSeated) {
      const own = avatars.get(playerId);
      if (own) setHeadShown(own, true);
      input.yaw = 0;
      input.pitch = -0.2;
    }
    if (stoolNow) {
      // Seated, the head turns about as far as a head turns: round to the next seats, not to the wall behind.
      const off = Math.atan2(Math.sin(input.yaw - stoolNow.yaw), Math.cos(input.yaw - stoolNow.yaw));
      input.yaw = stoolNow.yaw + Math.max(-SEATED_LOOK, Math.min(SEATED_LOOK, off));
    }
    wasSeated = seatedNow;
    input.dragLook = !!stoolNow;
    // The map and a casino seat free the mouse on purpose: a key press after coming back to the window leaves it free.
    input.freeMouse = mapUi.isOpen || seatedNow || storeUi.isOpen;
    const onBoat = !!inside && !!predictor?.vehicle && isBoat(predictor.vehicle);
    const flying = !!inside && !!predictor?.vehicle && isAircraft(predictor.vehicle);
    // Aiming down the sights (right-click toggles it on foot, the touch AIM button on a phone). The camera moves to the
    // eye (combat.SIGHT_EYE_*, where the server's shots then leave from, so the sights are exactly where the round goes)
    // and zooms to the gun's ADS field of view, over ADS_TIME as the gun comes up. Through a scope the body is hidden and
    // the scope picture fills the screen; over iron sights the body stays and only the head is shrunk away (weapons.ts).
    // A gun with nothing to look through comes in tighter over the shoulder instead.
    const held = WEAPONS[selfSnap?.weapon ?? 0];
    // At the wheel of a HIMARS, right-click lays its launcher pod (shared himars.ts) instead of raising a gun.
    const laying = !!inside && !!predictor?.vehicle && isHimars(predictor.vehicle) && predictor.vehicle.driver === playerId && !predictor.vehicle.wrecked && (selfSnap?.health ?? 0) > 0;
    const ads = laying ? undefined : held?.ads;
    input.layingPod = laying;
    input.canSight = laying || (!!ads && !inside && !casino && !seatedNow && !(self && inWater(self)) && !self?.ride && (selfSnap?.health ?? 0) > 0 && !selfSnap?.down);
    // A laid mortar stays sighted while the next round goes down the tube.
    // Setting the mortar down is watched from behind the crew; the spotter's view comes up as it touches the ground.
    const sightsUp = input.wantsSights && (held?.ads?.view === 'mortar' ? mortarAimer.set(performance.now() / 1000) > 0.8 : !selfSnap?.reloading);
    adsCam = Math.max(0, Math.min(1, adsCam + (sightsUp ? frameDt : -frameDt) / ADS_TIME));
    if (!ads) adsCam = 0;
    const adsK = adsCam * adsCam * (3 - 2 * adsCam);
    const atEye = !!ads && (ads.view === 'sights' || ads.view === 'scope');
    // The mortar out on foot. Carried on the shoulder it never fires: the trigger sets it down (input.ts), and laid, the
    // mouse or a drag moves its landing spot across the ground (the ring), seen from a spotter's view over the spot.
    // The spot goes to the server as the aim's yaw and pitch (mortarAimAt), so the crew turns to face it.
    const mortarOut = selfSnap?.weapon === Weapon.Mortar && !!self && !inside && !inWater(self) && (selfSnap?.health ?? 0) > 0 && !selfSnap?.down;
    input.mortarMode = mortarOut && input.canSight;
    const mortarNow = performance.now() / 1000;
    const mortarWasLaid = mortarAimer.laid;
    mortarAimer.update(input.mortarLaid, self?.x ?? 0, self?.y ?? 0, self?.z ?? 0, input.yaw, mortarNow);
    // Picked up: the view comes back level behind the crew.
    if (mortarWasLaid && !mortarAimer.laid) input.pitch = -0.25;
    input.mortarReady = mortarAimer.ready(mortarNow);
    if (mortarAimer.laid && self) {
      const pan = input.takePan();
      mortarAimer.pan(self.x, self.z, pan.dx, pan.dy);
      // The pointer let go (another window took it): the spot follows the free cursor over the ground instead.
      if (!input.captured && input.takePointerMoved() && input.pointer) {
        const rect = renderer.domElement.getBoundingClientRect();
        mortarNdc.set(((input.pointer.x - rect.left) / rect.width) * 2 - 1, -((input.pointer.y - rect.top) / rect.height) * 2 + 1);
        mortarRay.setFromCamera(mortarNdc, camera);
        mortarPlane.constant = -mortarGround(mortarAimer.spot.x, mortarAimer.spot.z);
        if (mortarRay.ray.intersectPlane(mortarPlane, mortarHit)) mortarAimer.put(self.x, self.z, mortarHit.x, mortarHit.z);
      }
      const at = mortarAimAt(self.x, self.z, mortarAimer.spot.x, mortarAimer.spot.z, input.yaw);
      input.yaw = at.yaw;
      input.pitch = at.pitch;
      const aim = mortarAim(self.x, self.y, self.z, at.yaw, at.pitch, mortarGround);
      const clear = mortarClear(aim.tube, at.yaw, aim.kind, aim.pitch, (ox, oy, oz, dx, dy, dz, length) => sim.physics.raycast(ox, oy, oz, dx, dy, dz, length) !== null);
      // Where the shell really comes down: the first wall, roof or vehicle its arc meets, else the spot (the server's
      // shells stop at the same raycast). The marker sits there, flat against what it hits.
      const land = mortarImpact(aim.tube, at.yaw, aim.kind, aim.pitch, aim.flight, aim.spot, (ox, oy, oz, dx, dy, dz, length) => sim.physics.raycast(ox, oy, oz, dx, dy, dz, length)?.t ?? null);
      const face = land.struck ? mortarFace(land) : null;
      const refused = mortarNow - mortarRefused < MORTAR_REFUSED_FLASH;
      mortarAimNow = { ...aim, clear, land: { ...land, normal: face }, edge: mortarAimer.edge(self.x, self.z), warn: !clear || refused };
    } else {
      input.takePan();
      mortarAimNow = null;
    }
    // A HIMARS's pod up on the sights: where its salvo will come down (the mortar's marker, scaled to the salvo's spread).
    himarsAimNow = null;
    const truck = laying && input.wantsSights ? predictor!.vehicle! : null;
    if (truck && podUp(truck)) {
      const spot = himarsSpot(truck, input.yaw, input.pitch, mortarGround);
      // The tube that fires next: its flight must be clear, and its arc is the one marked.
      const r0 = salvoRocket(truck, SALVO_ROCKETS - (podRounds || SALVO_ROCKETS), spot);
      const clear = salvoClear(r0, rocketSpeed(r0), (ox, oy, oz, dx, dy, dz, length) => sim.physics.raycast(ox, oy, oz, dx, dy, dz, length, truck.id) !== null);
      const r0pitch = Math.asin(Math.max(-1, Math.min(1, r0.dy)));
      // Where the middle rocket really comes down: up a wall or on a roof the salvo's arc meets first, as the mortar's.
      const land = mortarImpact(r0, Math.atan2(-r0.dx, -r0.dz), r0.kind, r0pitch, r0.flight, spot, (ox, oy, oz, dx, dy, dz, length) => sim.physics.raycast(ox, oy, oz, dx, dy, dz, length, truck.id)?.t ?? null, rocketSpeed(r0));
      himarsAimNow = { tube: { x: r0.x, y: r0.y, z: r0.z }, spot, kind: r0.kind, pitch: r0pitch, flight: r0.flight, land: { ...land, normal: land.struck ? mortarFace(land) : null }, warn: !clear, scale: HIMARS_RING_SCALE, range: spot.range, clear, laid: podLaid(truck, input.yaw, himarsElevation(input.pitch)) };
    }
    mortarView.aim(mortarAimNow ?? himarsAimNow);
    const scoped = ads?.view === 'scope' && adsK > 0.9;
    // Scroll, trackpad scroll or pinch and the touch pinch: through a scope they turn its zoom ring, else they move the camera.
    let zoomAsked = input.takeZoom();
    // Through a scope the reticle sways (less crouched or prone, more on the move), Shift holds the breath to steady it,
    // and a shot kicks the view up. They move the aim itself, so the shot goes where the reticle is.
    const steadyFrom = predictor?.state;
    const stanceNow = steadyFrom ? stanceOf(steadyFrom) : 0;
    const scopeNow = scope.update(frameDt, scoped && !selfSnap?.reloading, ads?.zooms ?? [ads?.fov ?? 60], scoped ? zoomAsked : 1, input.holdingBreath, {
      stance: stanceNow === 2 ? 'prone' : stanceNow === 1 ? 'crouch' : 'stand',
      moving: !!steadyFrom && Math.hypot(steadyFrom.vx, steadyFrom.vz) > 0.5,
      touch: touchUi,
    });
    input.yaw += scopeNow.dYaw;
    input.pitch += scopeNow.dPitch;
    if (scoped) zoomAsked = 1;
    const adsFov = ads?.view === 'scope' && ads.zooms ? scopeNow.fov : (ads?.fov ?? 60);
    // Walking the robot dog, right mouse (or AIM) looks through its gun camera, zoomed.
    const robotSights = droneNow?.kind === DroneKind.Robot && input.wantsScope;
    // Off a stunt ramp the camera swings out and the view widens until the car is down (the server judges the jump itself).
    const stuntK = stuntCam.update(stuntFlight.update(sim.physics.ramps, predictor?.vehicle ? predictor.vehicle : null), frameDt);
    const fov = (robotSights ? 32 : droneNow ? DRONE_SPECS[droneNow.kind].fov : ads ? 60 + (adsFov - 60) * adsK : 60) + (ads || droneNow ? 0 : STUNT_FOV * stuntK);
    if (Math.abs(camera.fov - fov) > 0.01) {
      // Easing back from a zoom when the gun changes or the camera leaves the eye; following the raise exactly otherwise.
      camera.fov = adsK > 0 ? fov : camera.fov + (fov - camera.fov) * Math.min(1, frameDt * 18);
      if (Math.abs(camera.fov - fov) < 0.05) camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    // At the eye the gun's rear sight is a hand's width away: the near plane comes in so it isn't clipped.
    const near = (atEye && adsK > 0) || seatedNow ? 0.03 : 0.1;
    if (camera.near !== near) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    // Zoomed in, the look slows with the field of view, so the aim is steadier.
    // Laying the mortar the look is slower still, so the range can be set to a metre or two.
    input.lookScale = (camera.fov / 60) * (ads?.view === 'mortar' ? 1 - 0.5 * adsK : 1);
    input.touch.weapon = { name: held?.name ?? '', melee: held?.kind === 'melee', scope: !!ads };
    input.touch.charges = chargesView.hasC4(playerId);
    // The MORE panel's weapon slots: what's carried, the one in hand lit, picked by the same number keys.
    const carried = selfSnap;
    if (carried) {
      const slotsKey = `${carried.owned ?? 0}:${carried.weapon}`;
      if (slotsKey !== touchSlotsKey) {
        touchSlotsKey = slotsKey;
        input.touch.slots = WEAPONS.flatMap((w, i) => ((carried.owned ?? 0) & weaponBit(i) ? [{ slot: i, key: w.kind === 'throw' ? 'F' : slotKey(i), name: w.name, on: i === carried.weapon, ...(w.kind === 'throw' || i === Weapon.CameraDrone || i === Weapon.BombDrone ? { extra: true } : {}) }] : []));
      }
    }
    input.detonateMode = selfSnap?.weapon === Weapon.C4 && !!self && !inside && (selfSnap?.health ?? 0) > 0;
    const body = avatars.get(playerId);
    if (ads?.view === 'scope' && adsK > 0.6 && body) body.visible = false;
    // In a walk-in house (on foot) the camera comes in closer, stays under the ceiling and pulls in off the walls.
    const feetY = predictor?.state?.y ?? 0;
    const indoors = !inside && !(atEye && adsK > 0.5) ? (houseAt(target.x, target.z, feetY) ?? bankIndoors(bankSites, target.x, target.z) ?? clubIndoors(target.x, target.z) ?? walkInIndoors(target.x, target.z, feetY)) : null;
    const inArmor = !!inside && !!predictor?.vehicle && isLandModel(predictor.vehicle);
    const inTank = inArmor && isTank(predictor!.vehicle!);
    // Scroll, trackpad scroll or pinch and the touch pinch move the camera in and out; each way of getting about keeps its own distance.
    // Not with the map open (it zooms itself) or seated at a casino table.
    // A door gunner, or a gunner at one of the destroyer's close-in mounts: the gunner's close camera.
    const gunning = (flying && !!doorGun(predictor!.vehicle!, predictor!.state?.seat)) || !!shipMount(predictor?.vehicle, predictor?.state?.seat) || (!!inside && isCoastalGun(predictor?.vehicle));
    // Diving in Blackwater Caves (or at and down a sump in the Sunbreak Caves) the camera comes in close over the shoulder and keeps to the tunnel (its own zoom).
    const swimmer = predictor?.state && inWater(predictor.state) ? predictor.state : null;
    const caveCam = !inside && !!swimmer && (inCave(target.x, target.y, target.z, 1) || inSunbreakFlood(target.x, target.y, target.z, 1));
    // Walking in the Sunbreak Caves (under Palm Cay), or swimming in a pool or a sump's top: the indoor zoom, under the
    // cave's roof (a swimmer's camera would otherwise rise through it).
    const sunbreakRoof = !inside && !caveCam && nearSunbreak(target.x, target.z) && inSunbreak(target.x, Math.max(feetY, WATER_LEVEL - 1) + 1, target.z, palmGround) ? sunbreakColumn(target.x, target.z, palmGround(target.x, target.z)).roof : null;
    const atMissiles = onBoat && isMissileStation(predictor?.vehicle, predictor?.state?.seat);
    const navalGunner = onBoat && (isDestroyerGunner(predictor?.vehicle, predictor?.state?.seat) || atMissiles);
    const atHelmOfShip = onBoat && !!predictor?.vehicle && isDestroyer(predictor.vehicle) && !navalGunner;
    const zoomMode: ZoomMode | null = seatedNow ? null : gunning ? 'gunner' : flying ? (isHelicopter(predictor!.vehicle!) ? 'heli' : 'jet') : onBoat ? (navalGunner ? 'naval' : atHelmOfShip ? 'ship' : isAirboat(predictor!.vehicle!) ? 'airboat' : 'boat') : inTank ? 'tank' : inArmor ? 'armor' : inside ? 'car' : caveCam ? 'cave' : casino || indoors || sunbreakRoof !== null ? 'indoor' : 'foot';
    // With the mortar laid the wheel or a pinch zooms the spotter's view instead.
    if (mortarAimer.laid) mortarAimer.zoomBy(zoomAsked);
    else if (zoomMode && !mapUi.isOpen) cameraZoom.zoom(zoomMode, zoomAsked);
    const zoomDistance = zoomMode ? cameraZoom.distance(zoomMode, frameDt) : 3.2;
    // Swimming into or out of the caves the distance glides (about half a second) instead of jumping between zooms.
    swimBase = swimmer && swimBase > 0 ? swimBase + (zoomDistance - swimBase) * Math.min(1, frameDt * 4) : zoomDistance;
    const baseDistance = swimmer ? swimBase : zoomDistance;
    const zoomedOut = !!zoomMode && baseDistance > ZOOM_RANGES[zoomMode].base * 1.02;
    // The weapon selector open on foot brings the camera in a little.
    const holsterIn = zoomMode === 'foot' || zoomMode === 'indoor' ? 1 - 0.15 * selectUi.blend : 1;
    // Aiming out of a car or boat the camera comes in along its line (the round's line passes the orbit point, so the
    // crosshair stays true), so the arm and the gun out of the window read on screen (#778).
    const plainDistance = (ads?.view === 'shoulder' ? baseDistance + (SHOULDER_ADS_DISTANCE - baseDistance) * adsK : baseDistance) * holsterIn * (zoomMode === 'car' ? 1 + STUNT_PULL * stuntK : 1);
    // From a car the camera comes right in beside the shooter's head (the orbit's point moved there above); a boat has
    // no roof in the way, so it only pulls in some.
    const distance = plainDistance + ((zoomMode === 'car' ? DRIVE_BY_CAM_DISTANCE : plainDistance * (1 - DRIVE_BY_CAM_PULL)) - plainDistance) * driveByCamK;
    // Over water the camera may follow a diver down, but stays clear of the seabed.
    const inPool = poolSurfaceAt(target.x, target.z) !== undefined;
    // So may a submarine's, once it's under: down with it, clear of the bottom.
    const subNow = inside ? sim.vehicles.get(inside) : undefined;
    const subUnder = !!subNow && isSub(subNow) && subSubmerged(subNow);
    // In the caves the seabed is the roof over the diver: the tunnels' walls (the sweeps below) hold the camera instead.
    const subCave = subUnder && inCave(target.x, target.y, target.z, 1);
    // (Wading the caves' shallow galleries, the camera keeps over the water lying in them.)
    // In the Mudshark Tunnel the camera stays between its road and its ceiling (in a cut, over the road with the sky above).
    const tunnelRoad = tunnelRoadAt(target.x, target.z, target.y);
    const tunnelCam = tunnelRoad !== undefined && hasTunnel(layout.lands);
    const lowest = tunnelCam ? tunnelRoad + 0.3 : caveCam || subCave ? -Infinity : sunbreakRoof !== null ? Math.max(feetY + 0.3, WATER_LEVEL + 0.35) : swimmer || subUnder ? (inPool ? poolFloorAt(target.x, target.z) : swimFloor(layout.lands, target.x, target.z)) + 0.4 : 0.3;
    // Indoors the camera stays under the ceiling; it pulls in along the view (as it does over the ground) so the aim stays true.
    // Under the water in a sub the camera stays under the surface with it (looking up at the waves from below).
    const ceiling = driveByCamK > 0.05 && driveByRoof < Infinity ? driveByRoof : casino ? CASINO_ROOM.height - 0.4 : indoors ? roomCeiling(indoors.room, target.x, target.z) - 0.35 : subUnder ? WATER_LEVEL - 0.4 : sunbreakRoof !== null ? sunbreakRoof - 0.35 : tunnelCam && tunnelCutAt(target.x, target.z) < 0 ? tunnelRoad + TUNNEL_HEADROOM - 0.35 : Infinity;
    // At the helm the camera rides a few metres higher, looking down over the stern so the wake shows.
    // Shooting out of the window the helm camera drops its lift, so the crosshair is on the shot's line.
    const aimingOut = drivingBy();
    // On foot the orbit's point comes in off a wall at the right shoulder (camera-collision.ts).
    const onFootCam = !inside;
    const camCast = caveCam ? caveSphereCast : sphereCast;
    if (onFootCam && shoulderCam) cameraCollision.shoulderPoint(camCast, headPoint, target, frameDt, camTarget);
    else camTarget.copy(target);
    if (!onFootCam) cameraCollision.reset();
    shoulderCam = false;
    const orbitLift = gunning ? 0 : flying ? 2.5 : onBoat && !aimingOut ? (subUnder ? 1 : atHelmOfShip ? SHIP_ORBIT_LIFT : atMissiles ? 0 : navalGunner ? 2 : 3) : 0;
    // A sub just under the surface: the orbit flattens out under the waves rather than pulling in onto the hull, so the
    // whole sub stays in view however steeply the camera was looking down.
    const orbitPitch = subUnder ? Math.max(input.pitch, Math.asin(Math.max(-1, Math.min(0, (camTarget.y + orbitLift - ceiling) / distance)))) : input.pitch;
    const orbit = orbitPosition(camTarget, input.yaw + photoYaw, orbitPitch, distance, lowest, ceiling, orbitLift);
    camera.position.set(orbit.x, orbit.y, orbit.z);
    // On foot, indoors or out, a ball swept from the aim point pulls the camera in short of any wall, slab, window or
    // piece of furniture behind, and lets it back out smoothly once clear.
    let boomLength = Infinity;
    if (onFootCam) boomLength = cameraCollision.boomPoint(camCast, camTarget, camWanted.copy(camera.position), frameDt, camera.position);
    // A diver's camera never ends up inside the seabed behind them (the reef wall's cliffs and ledges): in along the view
    // to the last point of the boom clear of the rock.
    if ((swimmer || subUnder) && !inPool && !caveCam && !subCave) {
      const clear = seabedClearance(layout.lands, camTarget, camera.position);
      if (clear < 1) camera.position.lerpVectors(camTarget, camera.position, clear);
    }
    // A door gunner's camera stays inside the cabin, pulled in along the view so it never looks down on the roof.
    const cabin = gunning && riding ? aircraftPoses.find((a) => a.id === riding) : undefined;
    if (cabin) {
      const offset = AircraftView.modelDirection(cabin, gunnerOffset.set(orbit.x - target.x, orbit.y - target.y, orbit.z - target.z));
      const from = AircraftView.modelDirection(cabin, gunnerFrom.copy(target).sub(AircraftView.modelPoint(cabin, 0, 0, 0, gunnerOrigin)));
      const t = Math.max(MIN_DISTANCE / Math.max(distance, MIN_DISTANCE), insideBoxFraction(from, offset, GUNNER_CABIN.min, GUNNER_CABIN.max));
      camera.position.set(target.x + (orbit.x - target.x) * t, target.y + (orbit.y - target.y) * t, target.z + (orbit.z - target.z) * t);
    }
    // At the 5-inch the camera stops short of the superstructure behind the gun (the bridge is 18 m aft of the mount).
    const gunShip = navalGunner && !atMissiles ? boatPoses.find((b) => b.id === riding && isDestroyer(b)) : undefined;
    if (gunShip) {
      const c = Math.cos(gunShip.yaw);
      const s = Math.sin(gunShip.yaw);
      const hull = (x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 => out.set(x * c - z * s, y, x * s + z * c);
      const from = hull(camTarget.x - gunShip.x, camTarget.y - (gunShip.y ?? WATER_LEVEL), camTarget.z - gunShip.z, gunnerFrom);
      const offset = hull(camera.position.x - camTarget.x, camera.position.y - camTarget.y, camera.position.z - camTarget.z, gunnerOffset);
      const length = offset.length();
      const t = enterBoxFraction(from, offset, DESTROYER_SUPERSTRUCTURE.min, DESTROYER_SUPERSTRUCTURE.max);
      if (t < 1 && length > 0) camera.position.lerpVectors(camTarget, camera.position, Math.max(MIN_DISTANCE / length, t - 0.8 / length));
    }
    if (!onFootCam && (flying || zoomedOut)) {
      // Pull in along the same line to just short of the first wall, glass or piece of furniture behind.
      const dx = camera.position.x - target.x;
      const dy = camera.position.y - target.y;
      const dz = camera.position.z - target.z;
      const length = Math.hypot(dx, dy, dz);
      const hit = length > 0.01 ? sim.physics.raycast(target.x, target.y, target.z, dx / length, dy / length, dz / length, length, inside || undefined) : null;
      if (hit) {
        const t = Math.max(0.2, hit.t - 0.25) / length;
        camera.position.set(target.x + dx * t, target.y + dy * t, target.z + dz * t);
      }
    }
    // Inside the gaming room the orbit camera stays within its walls and ceiling.
    if (casino) {
      camera.position.x = Math.max(CASINO_BOUNDS.west + 0.4, Math.min(CASINO_BOUNDS.east - 0.4, camera.position.x));
      camera.position.z = Math.max(CASINO_BOUNDS.north + 0.4, Math.min(CASINO_BOUNDS.south - 0.4, camera.position.z));
      camera.position.y = Math.min(CASINO_ROOM.height - 0.4, camera.position.y);
    }
    camera.lookAt(camTarget);
    // With the camera that close, the player's own body would fill the screen.
    if (boomLength < HIDE_BODY_WITHIN && adsK < 0.5 && body) body.visible = false;
    if (ads?.view === 'mortar' && adsK > 0 && mortarAimNow) {
      // The mortar laid: a spotter's view from above the landing spot, looking down at it, facing the way the crew
      // faced setting it down (it doesn't turn as the spot moves, so mouse right is always right on screen). The view
      // eases after the spot, so the ring visibly moves under the mouse and the map follows.
      const look = mortarAimer.follow(mortarAimNow.spot.y, frameDt);
      const cam = spotterCamera(look.x, look.y, look.z, mortarAimer.heading, mortarAimer.distance());
      camera.position.lerp(mortarCam.set(cam.x, cam.y, cam.z), adsK);
      mortarLook.copy(target).lerp(mortarCam.set(look.x, look.y, look.z), adsK);
      camera.lookAt(mortarLook);
    }
    if (atEye && adsK > 0) {
      // From the orbit to the eye, looking straight along the aim.
      const right = SIGHT_EYE_RIGHT - SHOULDER_OFFSET;
      const eye = adsEye.set(target.x + Math.cos(input.yaw) * right - Math.sin(input.yaw) * SIGHT_EYE_FORWARD, target.y + SIGHT_EYE_LIFT, target.z - Math.sin(input.yaw) * right - Math.cos(input.yaw) * SIGHT_EYE_FORWARD);
      camera.position.lerp(eye, adsK);
      camera.rotation.set(input.pitch, input.yaw, 0, 'YXZ');
    }
    if (atWheel) {
      // At the roulette rail: leaning over the table, the wheel and the whole felt in view, our own body out of it.
      const pose = rouletteCamera(camera.aspect, camera.fov);
      camera.position.set(pose.x, pose.y, pose.z);
      camera.lookAt(pose.lookX, pose.lookY, pose.lookZ);
      if (body) body.visible = false;
    }
    if (stoolNow && casinoRoom) {
      // Seated at the blackjack table: first person, from the eyes over the stool, looking where the mouse or finger turns.
      const eye = stoolEye(stoolNow);
      camera.position.set(eye.x, eye.y, eye.z);
      camera.rotation.set(input.pitch, input.yaw, 0, 'YXZ');
      if (body) body.visible = true;
    }
    if (droneNow?.kind === DroneKind.Robot) {
      // Walking the robot dog: over its back, behind the turret and looking where it aims (so the walk can be seen), or
      // through the gun camera on its sensor head with right mouse.
      const pitch = Math.max(ROBOT_LOOK_MIN, Math.min(ROBOT_LOOK_MAX, input.pitch));
      const { dx, dy, dz } = robotLook(input.yaw, input.pitch);
      if (robotSights && robotsView.sensor(droneNow.id, robotEye)) {
        camera.position.copy(robotEye);
      } else if (robotsView.trunnion(droneNow.id, robotEye)) {
        // Back along the aim and up a little; pulled in short of a wall behind.
        const up = ROBOT_CAM_UP;
        const back = ROBOT_CAM_BACK;
        const ox = robotEye.x;
        const oy = robotEye.y + up;
        const oz = robotEye.z;
        const room = sim.physics.sphereCast(ox, oy, oz, -dx, -dy, -dz, back, 0.18);
        camera.position.set(ox - dx * room, Math.max(oy - dy * room, robotEye.y - 0.3), oz - dz * room);
      }
      camera.rotation.set(pitch, input.yaw, 0, 'YXZ');
      // Our own body, standing with the remote, would fill the view when the camera is just behind or in it: not drawn for us then.
      if (body) body.visible = Math.hypot(camera.position.x - body.position.x, camera.position.z - body.position.z) > 1.8 || camera.position.y > body.position.y + 2.6;
      if (camera.near !== 0.05) {
        camera.near = 0.05;
        camera.updateProjectionMatrix();
      }
    } else if (droneNow) {
      // Flying a drone: the one camera is the drone's (no second view). The camera drone's hangs on a gimbal under its
      // nose and tilts with the mouse; the FPV quad's is fixed to the frame, tipped up, and rolls with it.
      const bomb = droneNow.kind === DroneKind.Bomb;
      const c = Math.cos(droneNow.yaw);
      const s = Math.sin(droneNow.yaw);
      const ahead = bomb ? 0.08 : 0.12;
      camera.position.set(droneNow.x - s * ahead, droneNow.y + (bomb ? 0.02 : -0.07), droneNow.z - c * ahead);
      camera.rotation.set(Math.max(-1.55, Math.min(bomb ? 1.2 : 0.35, input.pitch)), droneNow.yaw, bomb ? droneNow.roll : 0, 'YXZ');
      if (camera.near !== 0.05) {
        camera.near = 0.05;
        camera.updateProjectionMatrix();
      }
    }
    if (debug.view) {
      camera.position.fromArray(debug.view);
      camera.lookAt(debug.view[3]!, debug.view[4]!, debug.view[5]!);
    }
    // The head-stomp finisher's cut: a low three-quarter shot, over the shoulder as the boot rises, pushed in on the head as it lands.
    const ownStomp = stomps.timeOf(playerId);
    const stomper = ownStomp !== null && !debug.view ? avatars.get(playerId) : undefined;
    if (stomper && ownStomp !== null) {
      const shot = stompShot(ownStomp);
      if (shot.weight > 0.001) {
        const h = stomper.rotation.y;
        const fx0 = -Math.sin(h);
        const fz0 = -Math.cos(h);
        const rx0 = -fz0;
        const rz0 = fx0;
        const at = (p: readonly number[], out: THREE.Vector3): THREE.Vector3 => out.set(stomper.position.x + rx0 * p[0]! + fx0 * p[2]!, stomper.position.y + p[1]!, stomper.position.z + rz0 * p[0]! + fz0 * p[2]!);
        const eye = at(shot.eye, stompTemp.eye);
        eye.x += Math.sin(ownStomp * 83) * shot.shake;
        eye.y += Math.cos(ownStomp * 71) * shot.shake;
        // From our own view to the cut's: the position and the aim each eased by the shot's weight.
        stompTemp.quat.copy(camera.quaternion);
        camera.position.lerp(eye, shot.weight);
        camera.lookAt(at(shot.look, stompTemp.look));
        stompTemp.cut.copy(camera.quaternion);
        camera.quaternion.copy(stompTemp.quat).slerp(stompTemp.cut, shot.weight);
        stomper.visible = true;
      }
    }
    // A screenshot camera that keeps up with our own body: offset (right, up, back) in its heading's frame, looking at the hips.
    const follow = debug.follow;
    const followed = follow ? avatars.get(playerId) : undefined;
    if (follow && followed) {
      const h = followed.rotation.y;
      const [right, up, back] = follow;
      followed.getWorldPosition(pelvis);
      pelvis.y += 0.9;
      camera.position.set(pelvis.x + Math.cos(h) * right! + Math.sin(h) * back!, pelvis.y + up!, pelvis.z - Math.sin(h) * right! + Math.cos(h) * back!);
      camera.lookAt(pelvis);
    }
    // Drunk: the view drifts and nods (applied last, so it never feeds back into the aim the input carries).
    if (drunkShown > 0.001 && !atEye) {
      const w = cameraWobble(drunkShown, estimatedTick * TICK_DT);
      camera.rotateZ(w.roll);
      camera.rotateY(w.yaw);
      camera.rotateX(w.pitch);
    }
    // Photo mode: the free camera replaces the game's, and our own body is always drawn (it is in the picture).
    if (photo.active) {
      photo.update(realDt);
      const pc = photo.camera;
      camera.position.set(pc.x, pc.y, pc.z);
      camera.rotation.set(pc.pitch, pc.yaw, pc.roll, 'YXZ');
      if (camera.fov !== pc.fov || camera.near !== 0.1) {
        camera.fov = pc.fov;
        camera.near = 0.1;
        camera.updateProjectionMatrix();
      }
      if (body) body.visible = true;
      // Hurt, or dead, or somehow somewhere else: back to the game at once.
      if (photoShouldEnd(selfSnap?.health, photoHealth)) photo.exit();
      else photoHealth = Math.max(photoHealth, (selfSnap?.health ?? 0));
    }
    // Tests and screenshots: a camera pinned anywhere (debug.pinCamera), looking the given way. The world streams round it.
    if (pinnedCamera) {
      camera.position.set(pinnedCamera.x, pinnedCamera.y, pinnedCamera.z);
      camera.rotation.set(pinnedCamera.pitch, pinnedCamera.yaw, 0, 'YXZ');
    }
    // The kill cam's camera replaces the game's; our real body stays out of it.
    if (killFrame) {
      const killer = killCam.death?.killer ? remotes.find((p) => p.id === killCam.death!.killer) : undefined;
      if (killMe) {
        const shot = killCamShot({ x: killMe.x, y: killMe.y, z: killMe.z, yaw: killMe.yaw }, killer ? { x: killer.x, y: killer.y, z: killer.z } : null, killFrame.progress);
        killLook.set(shot.look.x, shot.look.y, shot.look.z);
        killEye.set(shot.eye.x, shot.eye.y, shot.eye.z);
        // Pulled in short of any wall between the camera and what it watches.
        cameraCollision.boomPoint(sphereCast, killLook, killEye, frameDt, killOut);
        camera.position.copy(killOut);
        camera.lookAt(killLook);
      }
      if (camera.fov !== 60 || camera.near !== 0.1) {
        camera.fov = 60;
        camera.near = 0.1;
        camera.updateProjectionMatrix();
      }
      const real = avatars.get(playerId);
      if (real) real.visible = false;
    }
    estateHouses.update(frameDt, camera.position, estatePeople(self, remotes));
    if (bankViews.size) {
      const near = estatePeople(self, remotes);
      for (const view of bankViews.values()) view.update(frameDt, camera.position, near);
    }
    // Only once the player stands somewhere: before the first snapshot the camera sits at the origin, 20 m from the
    // hotel, and building there fetched its chandeliers, piano and hall light (5 MB) into every first download.
    if (self) hotelLobby.update(camera.position, 1 - world.night);
    clubInterior?.update(frameDt, camera.position, estatePeople(self, remotes));
    // The club has no windows: inside it, daylight and the sky's light are off and the room's own lights and neon do the work.
    // Inside means the player is (the camera, for a debug view): a camera swung through the wall from the sidewalk isn't,
    // and switching the light rebuilds shaders, so it happens once at the door, not whenever someone stands by the wall.
    const clubAt = debug.view ? camera.position : target;
    const nowInClub = !!clubInterior && !casino && ClubInteriorView.inside(clubAt.x, clubAt.z);
    if (nowInClub !== inClub) {
      inClub = nowInClub;
      // Only intensities change here (the sun and sky go dark): the room carries its own image light on its materials, so
      // no shader is rebuilt at the door.
      world.setIndoors(inClub);
    }
    palazzo?.update(frameDt, camera.position, estatePeople(self, remotes));
    const wasSubmerged = underwater.submerged;
    const murk = underwater.update(camera, world.sunDir, world.night);
    // Under Palm Cay's rock the daylight fades too, by how far the camera is from the caves' openings.
    const cam = camera.position;
    // The bank's guard wears the security firm's uniform: warm those bodies on the way there, not at the door.
    if (!guardsWarm && Math.hypot(cam.x - BANK_DESK.x, cam.z - BANK_DESK.z) < 180) void warmGuards();
    const sunbreakDim = nearSunbreak(cam.x, cam.z) && inSunbreak(cam.x, cam.y, cam.z, palmGround) ? sunbreakDark(cam.x, cam.z, palmGround) : 0;
    world.setCaveDark(Math.max(underwater.caveDark, sunbreakDim));
    {
      // In a walk-in building (shop, home, office, the bank, a mansion) the room stands in its own bounced light, not the
      // open sky's (World.setRoomShade); eased over about a third of a second through the door.
      const bank = bankRoomAt(cam.x, cam.z);
      const inRoom = !!walkInRoomAt(walkInPlans, cam.x, cam.z, cam.y) || !!houseAt(cam.x, cam.z, cam.y) || (!!bank && cam.y < bank.ceiling);
      roomShade += Math.sign((inRoom ? 1 : 0) - roomShade) * Math.min(Math.abs((inRoom ? 1 : 0) - roomShade), frameDt * 3);
      world.setRoomShade(roomShade);
    }
    {
      // Dive lights: mine points where the camera looks; others' where they face. On by themselves in the caves and deep.
      const head = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y + SWIM_DRAFT + 0.35, z: p.z });
      let mine: (Diver & { reach: number }) | null = null;
      if (self && isSwimming(self)) {
        const h = head(self);
        if (diveLightOn(h.x, h.y, h.z, WATER_LEVEL)) {
          const d = camera.getWorldDirection(diveDir);
          mine = { ...h, dx: d.x, dy: d.y, dz: d.z, reach: beamReach(h, d.x, d.y, d.z) };
        }
      }
      // A head torch walking in the Sunbreak Caves, where it's dim (or at night), and swimming in their pools and at a
      // sump's top (deeper down, the dive light).
      const TORCH_REACH = 2.4;
      const torchOn = (p: { x: number; y: number; z: number }) =>
        nearSunbreak(p.x, p.z) && inSunbreak(p.x, p.y + 1, p.z, palmGround) && (world.night > 0.4 || sunbreakDark(p.x, p.z, palmGround) > 0.15);
      if (!mine && self && !predictor?.vehicle && torchOn(self)) {
        const d = camera.getWorldDirection(diveDir);
        const y = isSwimming(self) ? head(self).y : self.y + 1.6;
        // (A short reach hangs the light about a metre out from the head: further out, everything between the camera and
        // the light shows its unlit back, black against the lit rock beyond.)
        mine = { x: self.x, y, z: self.z, dx: d.x, dy: d.y, dz: d.z, reach: TORCH_REACH };
      }
      const lit: (Diver & { reach: number })[] = [];
      for (const r of remotes) {
        const swim = r.mode === MoveMode.Swim;
        if (!r.vehicle && torchOn(r) && !(swim && diveLightOn(r.x, head(r).y, r.z, WATER_LEVEL)) && Math.hypot(r.x - camera.position.x, r.z - camera.position.z) < 40) {
          lit.push({ x: r.x, y: swim ? head(r).y : r.y + 1.6, z: r.z, dx: -Math.sin(r.yaw), dy: -0.15, dz: -Math.cos(r.yaw), reach: 9 });
          continue;
        }
        if (r.mode !== MoveMode.Swim) continue;
        const h = head(r);
        if (!diveLightOn(h.x, h.y, h.z, WATER_LEVEL) || Math.hypot(h.x - camera.position.x, h.y - camera.position.y, h.z - camera.position.z) > 40) continue;
        const [dx, dz] = [-Math.sin(r.yaw), -Math.cos(r.yaw)];
        lit.push({ ...h, dx, dy: 0, dz, reach: beamReach(h, dx, 0, dz) });
      }
      lit.sort((a, b) => Math.hypot(a.x - camera.position.x, a.z - camera.position.z) - Math.hypot(b.x - camera.position.x, b.z - camera.position.z));
      // The lamp's spill onto my own back: hung between me and the camera, a little above my shoulders.
      const fill = mine && self ? { x: mine.x + (camera.position.x - mine.x) * 0.45, y: mine.y + 0.25, z: mine.z + (camera.position.z - mine.z) * 0.45 } : null;
      diveLights.update(mine, lit, fill);
    }
    seabedGroup.visible = !underwater.inTunnel;
    reefs.update(camera);
    shipwreck.update(camera);
    seagrass.update(camera);
    outcropLife.update(camera);
    gardens.update(camera);
    reefLife.update(performance.now() / 1000, frameDt, camera);
    seabedLife.update(performance.now() / 1000, camera);
    // Any diver near a den draws its eel out (its body's middle, a little over the feet the state carries).
    morays.update(performance.now() / 1000, frameDt, camera, estatePeople(self, remotes).map((p) => ({ x: p.x, y: (p.y ?? 0) + 0.4, z: p.z })));
    const reefDivers = estatePeople(self, remotes).map((p) => ({ x: p.x, y: (p.y ?? 0) + 0.4, z: p.z }));
    octos.update(performance.now() / 1000, frameDt, camera, reefDivers);
    groupers.update(frameDt, camera, reefDivers);
    seaRays.update(performance.now() / 1000, camera);
    seaJellies.update(performance.now() / 1000, camera);
    whaleShark.update(performance.now() / 1000, camera);
    // ?whalefight: the next fight comes on 10 s after joining (and again 10 s after each one ends), and the camera
    // watches it from beside the sperm whale until the player presses a key or taps.
    if (params.has('whalefight') && buffer.latestTick > 0 && whaleFightDue) {
      whaleFightDue = false;
      whales.fightIn(10, serverTick() * TICK_DT);
    }
    whales.update(serverTick() * TICK_DT, camera);
    if (params.has('whalefight') && !whaleFightDue && whales.seconds > whaleFightEnds()) whaleFightDue = true;
    if (whaleWatch.on && buffer.latestTick > 0) whaleWatch.frame(performance.now() / 1000);
    // Nothing past the murk can be seen: pull the far plane in to it so the city isn't drawn behind the water.
    // In the club nothing outside can be seen past the vestibule, and nothing at all from the main room, where the
    // partition hides the door: the far plane comes in to the room's size so the city round it isn't drawn behind its walls.
    const clubFar = inClub ? (luceroPlan(camera.position).z > LUCERO_PARTITION.z ? CLUB_ROOM_FAR : CLUB_FAR) : 0;
    const far = underwater.submerged ? underwater.sight : casinoRoom ? 80 : clubFar || profile.drawDistance * 4;
    if (Math.abs(camera.far - far) > 1) {
      camera.far = far;
      camera.updateProjectionMatrix();
    }
    if (underwater.submerged !== wasSubmerged) {
      if (underwater.submerged) marineGrowth?.wake();
      world.setUnderwater(underwater.submerged ? underwater.color : null);
      frame.setUnderwater(underwater.submerged);
    }
    // Below the surface, and low over it on tiers that see through it, our own seabed (sand, caustics, grass) takes
    // over from the plain one the water refracts; that one drops just under ours to fill in beyond the bay's bounds.
    const refracted = bay?.group.getObjectByName('seabed');
    if (refracted) {
      refracted.visible = !underwater.submerged && !underwater.inTunnel;
      refracted.position.y = underwater.group.visible ? -0.6 : 0;
    }
    // The screenshot camera stands in for a player where it looks: the sun's shadow box follows that, as the cells do.
    world.follow(debug.view ? viewTarget.fromArray(debug.view, 3) : target, camera);
    const cx = camera.position.x;
    const cz = camera.position.z;
    houseRoofs?.update(camera.position);
    if (dockWake && dockWake.decks.some((d) => Math.hypot(Math.max(d.west - cx, 0, cx - d.east), Math.max(d.north - cz, 0, cz - d.south)) < profile.drawDistance)) {
      dockWake.wake();
      dockWake = null;
    }
    // Squeezed into the murk's last metres they'd hang in the water as faint silhouettes: nothing that far is seen.
    farLayers.setSubmerged(underwater.submerged);
    // The screenshot camera streams in the cells round what it looks at.
    if (debug.view) streamer?.update(debug.view[3]!, debug.view[5]!);
    // Laid, the mortar's spotter looks out to 320 m: the cells stream round the middle of the line of fire.
    else if (mortarAimer.laid) streamer?.update((target.x + mortarAimer.spot.x) / 2, (target.z + mortarAimer.spot.z) / 2);
    else streamer?.update(target.x, target.z);
    if (farCity && streamer && streamer.version !== farSeen) {
      farSeen = streamer.version;
      const loaded = streamer;
      farCity.city.update((cx, cz) => loaded.has(cx, cz), farCity.hidden);
    }
    for (const s of skins) s.view(camera.position.x, camera.position.y, camera.position.z);
    venueProps?.view(camera.position.x, camera.position.y, camera.position.z);
    // Home furniture models in place hide their box versions in the room skins.
    if (venueProps) for (const s of skins) s.setHomeModels(venueProps.homesShown);
    {
      nearWalkIns.clear();
      for (const s of skins) s.nearIds(nearWalkIns);
      glassView.setNear(nearWalkIns);
    }
    {
      const was = hour;
      if (params.has('cycle')) hour = (hour + frameDt / 10) % 24;
      else if (pinnedHour !== null) hour = pinnedHour;
      else if (dayClock) hour = hourAt(dayClock, estimatedTick);
      if (hour !== was) world.setTimeOfDay(hour);
      world.stepEnvironment();
    }
    // Ragdolls: cars as drawn (ours where prediction puts it) push bodies; then each player on foot is tracked before their clips run.
    ragdolls.setCars(carPoses.map((c) => ({ id: c.id, x: c.x, y: c.y, z: c.z, yaw: c.yaw, wrecked: c.wrecked, speed: c.id === driving ? (sim.vehicles.get(driving)?.speed ?? 0) : (c.speed ?? 0) })));
    lanternPark?.update(camera.position);
    lanternCafe?.update(camera.position);
    rentalShack?.update(performance.now() / 1000);
    terrace.update(frameDt, camera.position);
    forecourt.wake(camera.position);
    // Sea life first: a shark holding a body pulls the ragdoll to its jaws in this step.
    const animals = buffer.sampleMarine(estimatedTick - INTERP_DELAY_TICKS, TICK_DT);
    debug.marine = animals;
    debug.marineTick = estimatedTick - INTERP_DELAY_TICKS;
    if (haveAssets) {
      // Warm each species the first time one comes within drawing range.
      for (const a of animals) {
        if (!seaLife.isWarm(a.species) && Math.hypot(a.x - target.x, a.z - target.z) < profile.marine.range) void warmSea([a.species]);
      }
    }
    seaLife.update(animals, camera, frameDt, estimatedTick - INTERP_DELAY_TICKS);
    drawnAnimals = animals;
    for (const e of seaGore.step(animals, camera.position.x, camera.position.y, camera.position.z)) {
      drawBurst(e, seaGoreSinks, seaGoreLevel, profile.tier === 'low' ? 10 : 22, goreSettings?.spray ?? 1);
    }
    waterBlood.update(frameDt, animals);
    reefFish.update(estimatedTick - INTERP_DELAY_TICKS, spearUi.latest, camera.position, frameDt);
    birds.frame(estimatedTick - INTERP_DELAY_TICKS, camera.position, frameDt);
    waders.frame(estimatedTick - INTERP_DELAY_TICKS, camera.position, birds.latest);
    spearUi.frame(predictor?.state ?? null, estimatedTick);
    {
      const ready = rodReady();
      const fs = fishingUi.latest;
      const water = fs && fs.phase === FishingPhase.Out ? lureWater(layout.lands, fs.lureX, fs.lureZ) : 0;
      fishingUi.frame({ ready, phase: fishingPhase(), charge: castFrom >= 0 ? Math.min(1, (localTick - castFrom) / (CAST_CHARGE_SECONDS * TICK_HZ)) : null, fight: fs?.fight ?? null, mode: fs?.mode ?? 0, ground: fs && fs.phase === FishingPhase.Out ? groundAt(fs.lureX, fs.lureZ, water) : null, water });
    }
    const jawHolding = new Set<string>();
    // An alligator's prey is pinned in its jaws and turns with its death roll (ragdolls.grip); a shark's is pulled along.
    const gripping = new Set<string>();
    for (const a of animals) {
      if (a.species !== Species.Alligator || (a.phase !== MarinePhase.Bite && a.phase !== MarinePhase.Feed) || !a.target || !seaLife.gatorGrip(a.id, gripAt)) continue;
      const key = `p${a.target}`;
      gripping.add(key);
      ragdolls.grip(key, gripAt);
    }
    for (const key of gripped) if (!gripping.has(key)) ragdolls.grip(key, null);
    gripped.clear();
    for (const key of gripping) gripped.add(key);
    for (const a of animals) {
      if (a.phase !== MarinePhase.Feed || a.species === Species.Alligator || !a.target || !seaLife.jaws(a.id, jaw)) continue;
      const key = `p${a.target}`;
      jawHolding.add(key);
      ragdolls.hold(key, jaw);
    }
    // The dogs the sharks are at (decided last frame, from the dogs sampled below).
    for (const [dog, shark] of maul.holds) {
      if (!seaLife.jaws(shark, jaw)) continue;
      const key = `d${dog}`;
      jawHolding.add(key);
      ragdolls.hold(key, jaw);
    }
    for (const key of jawHeld) if (!jawHolding.has(key)) ragdolls.hold(key, null);
    for (const e of kills.step(frameDt, animals)) {
      const mouth = seaLife.jaws(e.shark, killAt);
      if (!mouth) continue;
      if (e.kind === 'start') {
        // The scream plays with gore off too: it's a death, not gore.
        audio.drownScream(mouth);
        gibs?.burst(mouth.x, mouth.y, mouth.z, profile.tier === 'low' ? 4 : 8);
      }
      else if (e.kind === 'pulse') fx.biteBlood(mouth.x, Math.min(mouth.y, WATER_LEVEL - 0.2), mouth.z, e.amount * 0.6, BAY_CURRENT);
      else {
        const at = ragdolls.tear(`p${e.victim}`, e.limb, tornAt) ?? mouth;
        gibs?.burst(at.x, at.y, at.z, profile.tier === 'low' ? 3 : 5, 1.6);
        fx.biteBlood(at.x, Math.min(at.y, WATER_LEVEL - 0.2), at.z, 1.2, BAY_CURRENT);
      }
    }
    gibs?.update(frameDt);
    jawHeld.clear();
    for (const key of jawHolding) jawHeld.add(key);
    ragdolls.step(frameDt);
    if (gore) {
      // A body that burnt doesn't bleed out on the ground: the fire seared it.
      const still = ragdolls.bodies().filter((b) => !b.simulating && !burns.has(Number(b.key.slice(1))));
      const bleeding: { key: string; x: number; y: number; z: number }[] = [...still, ...debugBodies];
      if (wounds) {
        wounds.update(frameDt, (key) => ragdolls.aliveOf(key));
        const lying = new Set(still.map((b) => b.key));
        bleeding.push(...wounds.pools((key) => lying.has(key)));
        // Stumps bleed out onto the ground too.
        for (const b of still) for (const s of ragdolls.stumpsOf(b.key)) bleeding.push({ key: `${b.key}^${s.part}`, x: s.at.x, y: s.at.y, z: s.at.z });
      }
      gore.update(frameDt, bleeding);
    }
    const modes = new Map<number, Mode>();
    const viewTick = Math.round(estimatedTick - INTERP_DELAY_TICKS);
    const swimmers = new Set<number>(remotes.filter(swimmingPose).map((p) => p.id));
    if (predictor?.state && swimmingPose(predictor.state)) swimmers.add(playerId);
    // Who's seated, and in what: a bail out of it tumbles with the server's slide instead of being hit by its own car.
    for (const p of remotes) {
      const car = p.vehicle ? vehicles.find((v) => v.id === p.vehicle) : undefined;
      if (car) lastSeat.set(p.id, { launch: isBoat(car) ? null : bailVelocity(car), at: now });
    }
    const seat = self?.vehicle ? sim.vehicles.get(self.vehicle) : undefined;
    if (seat) lastSeat.set(playerId, { launch: isBoat(seat) ? null : bailVelocity(seat), at: now });
    // Our seatbelt (eject.ts): the server keeps the real one; ours runs the same rule over the predicted car, for the click.
    if (seat && ejectsOccupants(seat)) {
      beltStill = Math.hypot(seat.speed, seat.lateral) < BELT_STILL_SPEED ? beltStill + frameDt : 0;
      if (!buckled && beltStill >= BELT_TICKS * TICK_DT) {
        buckled = true;
        audio.buckle();
      }
    } else {
      beltStill = 0;
      buckled = false;
    }
    // Anyone thrown out through a windscreen just now: the glass tearing where they went through.
    for (const p of predictor?.state ? [...remotes, { ...predictor.state, id: playerId, down: selfSnap?.down ?? false }] : remotes) {
      const out = !!throwLaunch(p);
      if (out && !thrownOut.has(p.id)) audio.windscreenThrow({ x: p.x, y: p.y + 0.4, z: p.z });
      if (out) thrownOut.add(p.id);
      else thrownOut.delete(p.id);
    }
    for (const p of remotes) {
      const avatar = avatars.get(p.id);
      if (avatar?.visible && p.vehicle === 0) modes.set(p.id, ragdolls.track(`p${p.id}`, avatar, { id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, alive: p.health > 0, down: p.down, tick: viewTick, launch: throwLaunch(p) ?? bailLaunch(p.id, now) }, frameDt, () => locomotion.get(p.id)?.getUp() ?? null));
    }
    const mine = avatars.get(playerId);
    if (mine?.visible && self && selfSnap && !self.vehicle) {
      // A bail is predicted (the slide starts at once), so go down with the prediction rather than a round trip later.
      const launch = (predictor?.state && throwLaunch(predictor.state)) || bailLaunch(playerId, now);
      const down = selfSnap.down || (!!launch && !!predictor?.state?.down);
      modes.set(playerId, ragdolls.track(`p${playerId}`, mine, { id: playerId, x: mine.position.x, y: mine.position.y, z: mine.position.z, yaw: mine.rotation.y, alive: selfSnap.health > 0, down, tick: buffer.latestTick, launch }, frameDt, () => locomotion.get(playerId)?.getUp() ?? null));
    }
    // Carjack door pull: progress through the pull from the ticks left (ours from prediction, so it starts on time).
    // The walk round to the door is ordinary locomotion; the pull layer covers only the time at the door.
    // The high-dive's clips: fetched the first time we're near the tower or see anyone on it.
    // The climb in it is also how anyone goes up a dock's ladder out of the water, so it comes when we're in the water too.
    if (haveAssets && !diveAnimsRequested && self && (Math.hypot(self.x - DIVE_TOWER.x, self.z - DIVE_TOWER.z) < DIVE_CLIPS_RANGE || wallLadders.some((l) => Math.hypot(self.x - l.x, self.z - l.z) < DIVE_CLIPS_RANGE) || inWater(self) || remotes.some((p) => p.mode === MoveMode.Dive || p.mode === MoveMode.Climb))) {
      diveAnimsRequested = true;
      void assets.clipSet(DIVE_CLIPS).then((set) => {
        if (!set) return;
        diveAnims = set.clips;
        for (const loco of locomotion.values()) loco.addDiveClips(set.clips);
      }).catch((e: unknown) => console.warn('dive clips failed to load', e));
    }
    // The jump clips: on the first jump anyone makes, or once the first download is well over.
    playSeconds += frameDt;
    // The street furniture's models, once the first download is well over (they'd push it over budget).
    seatsView.inPocket = casinoRoom !== null;
    if (haveAssets) seatsView.update(assets, camera.position.x, camera.position.z, showSeats);
    if (haveAssets && playSeconds > JUMP_CLIPS_AFTER) void streetFurniture.load(assets, showFurniture).catch((e: unknown) => console.warn('street furniture failed to load', e));
    streetFurniture.update(camera.position.x, camera.position.z);
    if (haveAssets && !jumpAnimsRequested && (playSeconds > JUMP_CLIPS_AFTER || isJumping(predictor?.state ?? {}) || isFalling(predictor?.state ?? {}) || remotes.some((p) => isJumping(p) || isFalling(p)))) {
      jumpAnimsRequested = true;
      void assets.clipSet(JUMP_CLIPS).then((set) => {
        if (!set) return;
        jumpAnims = set.clips;
        for (const loco of locomotion.values()) loco.addJumpClips(set.clips);
      }).catch((e: unknown) => console.warn('jump clips failed to load', e));
      void assets.clipSet(STRAFE_CLIPS).then((set) => {
        if (!set) return;
        strafeAnims = set;
        for (const loco of locomotion.values()) loco.addStrafeClips(set.clips, set.info);
      }).catch((e: unknown) => console.warn('strafe clips failed to load', e));
    }
    // The crouch walks and the crawl: with the jump clips, or as soon as anyone gets low.
    if (haveAssets && !ledgeAnimsRequested && (jumpAnimsRequested || onLedge(predictor?.state ?? {}) || remotes.some((p) => onLedge(p)))) {
      ledgeAnimsRequested = true;
      void assets.clipSet(LEDGE_CLIPS).then((set) => {
        if (!set) return;
        ledgeAnims = set.clips;
        for (const loco of locomotion.values()) loco.addLedgeClips(set.clips);
      }).catch((e: unknown) => console.warn('ledge clips failed to load', e));
    }
    if (haveAssets && !stanceAnimsRequested && (jumpAnimsRequested || predictor?.state?.stance || remotes.some((p) => p.stance))) {
      stanceAnimsRequested = true;
      void assets.clipSet(STANCE_CLIPS).then((set) => {
        if (!set) return;
        stanceAnims = set;
        for (const loco of locomotion.values()) loco.addStanceClips(set.clips, set.info);
      }).catch((e: unknown) => console.warn('stance clips failed to load', e));
    }
    // The kick comes down once there's a dog drawn and either our fists are out or someone kicked one (a first kick
    // seen before then plays as a punch). Not with the first dog alone: the first download has no room for it.
    if (haveAssets && !kickAnimsRequested && dogView.drawn > 0 && (kickSeen || selfSnap?.weapon === Weapon.Fists)) {
      kickAnimsRequested = true;
      void assets.clipSet(KICK_CLIPS).then((set) => {
        if (!set) return;
        kickAnims = set.clips;
        for (const loco of locomotion.values()) loco.addKickClips(set.clips);
      }).catch((e: unknown) => console.warn('kick clips failed to load', e));
    }
    // The drinking clips come down once someone is at a bar (within 14 m) or drinking.
    if (haveAssets && !partyAnimsRequested && (selfSnap?.drinking || remotes.some((p) => p.drinking) || (predictor?.state && BARS.some((b) => Math.hypot(b.counter.x - predictor!.state!.x, b.counter.z - predictor!.state!.z) < 14)))) {
      partyAnimsRequested = true;
      void assets.clipSet(PARTY_CLIPS_SET).then((set) => {
        if (!set) return;
        partyAnims = set.clips;
        for (const loco of locomotion.values()) loco.addPartyClips(set.clips);
      }).catch((e: unknown) => console.warn('drink clips failed to load', e));
    }
    // Who is at the controls of what, this frame: their seat in the vehicle as it's drawn, the helm, and the roof to clear.
    const seatings = new Map<number, { boat: boolean; armor?: boolean; car?: CarPose; air?: boolean; stool?: number; vid: number; seat: Seat; steer: number; roof: number; dead?: boolean; gunner?: number }>();
    const seatIn = (id: number, vid: number, dead = false, seatNo = 0): void => {
      const car = carPoses.find((c) => c.id === vid);
      const steer = (vid === driving ? sim.vehicles.get(vid)?.steer : undefined) ?? vehicles.find((v) => v.id === vid)?.steer ?? 0;
      const armor = armorPoses.find((a) => a.id === vid);
      if (armor) {
        // The Humvee's driver at the wheel; the tank's commander stands in the turret's hatch (no wheel to turn).
        const seat = armorSeat(armor.model, seatNo);
        seatings.set(id, { boat: false, armor: true, vid, seat, steer: isTank(armor) ? 0 : steer, roof: seat.roof });
        return;
      }
      if (car) {
        // The seat of the fleet the car is drawn in (the first style's until its own model is in).
        const f = styleIndexFor(car.id, car.police, profile.carStyles);
        const drawn = fleets[f]!.loaded ? f : 0;
        const style = stylesFor(profile.carStyles)[drawn]!;
        seatings.set(id, { boat: false, car, vid, seat: carSeat(driverFit(style), seatNo, cabinFor(style).rearRow), steer: dead ? 0 : steer, roof: style.cabin.roof, dead });
        return;
      }
      const boat = boatPoses.find((b) => b.id === vid);
      if (boat) {
        seatings.set(id, { boat: true, vid, seat: boatSeat(boat.model, boat.police, seatNo), steer, roof: boatRoof(boat.model) });
        return;
      }
      // A pilot, in the cockpit of an aircraft that shows one; a Black Hawk's door gunner behind their gun (posed with it,
      // below, once the guns have turned this frame), and its other passengers on the bench.
      const plane = aircraftPoses.find((a) => a.id === vid);
      if (plane && seatNo && aircraftSeatShown(plane.model, seatNo)) {
        const seat = cabinSeat(plane.model, seatNo);
        seatings.set(id, { boat: false, air: true, vid, seat, steer: 0, roof: BLACK_HAWK_CABIN_ROOF, ...(doorGun(plane, seatNo) && !dead ? { gunner: seatNo } : {}) });
        return;
      }
      const cockpit = plane && !seatNo ? pilotSeat(plane.model) : null;
      if (plane && cockpit) seatings.set(id, { boat: false, air: true, vid, seat: cockpit, steer: 0, roof: AIRCRAFT_ROOF[plane.model ?? -1] ?? Infinity });
    };
    // Someone killed at the wheel of a car stays in the seat, slumped over it, until the body is taken out.
    for (const p of remotes) if (p.vehicle && avatars.get(p.id)?.visible) seatIn(p.id, p.vehicle, p.health <= 0, p.seat ?? 0);
    if (inside && avatars.get(playerId)?.visible) seatIn(playerId, inside, !!selfSnap && selfSnap.health <= 0, predictor?.state?.seat ?? 0);
    // At the blackjack table: everyone with a seat is drawn on its stool, hands on the padded rail.
    if (casinoRoom && casino) casino.seats.forEach((s, i) => {
      if (s.player && avatars.get(s.player)?.visible && !seatings.has(s.player)) seatings.set(s.player, { boat: false, stool: i, vid: 0, seat: TABLE_SEAT, steer: 0, roof: Infinity });
    });
    // The seated clips: with the jump clips, or as soon as anyone takes the controls of a vehicle.
    if (haveAssets && !seatAnimsRequested && (playSeconds > JUMP_CLIPS_AFTER || !!casinoRoom || !!predictor?.state?.vehicle || remotes.some((p) => p.vehicle !== 0) || jackClock.size > 0)) {
      seatAnimsRequested = true;
      void assets.clipSet(SEAT_CLIPS).then((set) => {
        if (!set) return;
        seatAnims = set.clips;
        for (const loco of locomotion.values()) loco.addSeatClips(set.clips);
      }).catch((e: unknown) => console.warn('seat clips failed to load', e));
    }
    // Carjackers: walked through the beats round the door in the car's frame, the pull clip timed to the haul, and into
    // the seat once their weight goes onto it (the seated pose blended in from how they stood at the sill).
    const pulls = new Map<number, number | null>();
    jackers.clear();
    for (const j of jackClock.live()) {
      const avatar = avatars.get(j.thief);
      const car = carPoses.find((c) => c.id === j.car);
      if (!avatar?.visible || !car || modes.get(j.thief) === 'limp') continue;
      const f = styleIndexFor(car.id, car.police, profile.carStyles);
      const style = stylesFor(profile.carStyles)[fleets[f]!.loaded ? f : 0]!;
      const pose = thiefPose(j.u, driverFit(style));
      jackers.set(j.thief, pose.sit);
      pulls.set(j.thief, pose.pull);
      carToWorld(car, pose.x, pose.z, jackAt);
      avatar.position.set(jackAt.x, avatar.position.y, jackAt.z);
      avatar.rotation.y = car.yaw + pose.yaw;
      if (pose.sit !== null && !seatings.has(j.thief)) seatIn(j.thief, j.car);
    }
    for (const [id, avatar] of avatars) if (!jackers.has(id)) entryBlend.drop(avatar);
    // Mortars set down this frame (sighted, which the server reads as laid), or being set down or picked up: each is on
    // the ground in front of its gunner, who crouches behind it. `set` runs 0 (on the shoulder) to 1 (on the ground).
    const laidMortars = new Map<number, { x: number; y: number; z: number; yaw: number; pitch: number; set: number }>();
    const nowMs = performance.now();
    const layMortar = (id: number, weapon: number, st: { x: number; y: number; z: number; vehicle: number; mode?: number }, set: number, yaw: number, pitch: number): void => {
      if (weapon !== Weapon.Mortar || st.vehicle || (st.mode !== undefined && st.mode !== MoveMode.Walk) || set <= 0) return;
      const at = avatars.get(id)?.position;
      laidMortars.set(id, { x: at?.x ?? st.x, y: at?.y ?? st.y, z: at?.z ?? st.z, yaw, pitch, set });
    };
    for (const p of remotes) {
      if (p.health <= 0 || p.down) continue;
      const on = !!p.sights && p.weapon === Weapon.Mortar;
      let was = mortarSetAt.get(p.id);
      if (!was || was.on !== on) mortarSetAt.set(p.id, (was = { on, at: nowMs }));
      const t = (nowMs - was.at) / 1000;
      layMortar(p.id, p.weapon, p, on ? Math.min(1, t / MORTAR_SET_TIME) : Math.max(0, 1 - t / MORTAR_PACK_TIME), p.yaw, p.aim ?? 0);
    }
    for (const id of mortarSetAt.keys()) if (!remotes.some((p) => p.id === id)) mortarSetAt.delete(id);
    if (predictor?.state && selfSnap && selfSnap.health > 0 && !selfSnap.down) layMortar(playerId, selfSnap.weapon, predictor.state, mortarAimer.set(performance.now() / 1000), input.yaw, input.pitch);
    stomps.update(frameDt);
    jetWingSounds = [];
    for (const [id, loco] of locomotion) {
      const avatar = avatars.get(id);
      loco.hoop = hoops.poseFor(id, estimatedTick - INTERP_DELAY_TICKS, playerId);
      // A dunker rises to the rim and comes back down where they took off.
      const lift = avatar && loco.hoop?.dunk != null ? hoops.dunkOffset(id, avatar.position, estimatedTick - INTERP_DELAY_TICKS, playerId) : null;
      if (avatar && lift) avatar.position.set(avatar.position.x + lift.x, avatar.position.y + lift.y, avatar.position.z + lift.z);
      if (loco.hoop && haveAssets && !hoopsAnimsRequested) {
        hoopsAnimsRequested = true;
        void assets.clipSet(HOOPS_CLIPS).then((set) => {
          if (!set) return;
          hoopsAnims = set.clips;
          for (const l of locomotion.values()) l.addHoopsClips(set.clips);
        }).catch((e: unknown) => console.warn('basketball clips failed to load', e));
      }
      const volleyMove = id === playerId && heldVolleyPose ? heldVolleyPose : volley.motionFor(id, estimatedTick - INTERP_DELAY_TICKS);
      loco.volley = volleyMove ?? null;
      if (volleyMove !== undefined && haveAssets && !volleyAnimsRequested) {
        volleyAnimsRequested = true;
        void assets.clipSet(VOLLEY_CLIPS_SET).then((set) => {
          if (!set) return;
          volleyAnims = set.clips;
          for (const l of locomotion.values()) l.addVolleyClips(set.clips);
        }).catch((e: unknown) => console.warn('volleyball clips failed to load', e));
      }
      // Drinking: the CMU drink clip (its set is fetched on the way to a bar) and the glass in hand.
      const sipping = id === playerId ? !!selfSnap?.drinking : !!remotes.find((p) => p.id === id)?.drinking;
      loco.party = sipping ? 'drink' : null;
      if (avatar) drinkView.update(id, avatar, sipping, frameDt);
      if (avatar) haulView.update(id, avatar, fishUi.haulers.find((h) => h.id === id) ?? null);
      loco.doorPull = pulls.get(id) ?? null;
      // Standing at the sill: held, to blend from once they sit.
      if (avatar && jackers.has(id) && jackers.get(id) === null) entryBlend.hold(avatar);
      const diver = id === playerId ? predictor?.state : remotes.find((p) => p.id === id);
      // The rendered height, so the climb clip and the hands on the rungs line up with the body as drawn.
      loco.dive = diver ? divePose(diver, avatar?.position.y ?? diver.y) : null;
      // Up a dock's ladder: the same climb clip, until the step in over the deck's edge.
      const dockLadder = diver ? onDockLadder(diver) : null;
      const ladderT = diver && dockLadder ? climbProgress(diver.move ?? 1, true) : 0;
      if (diver && dockLadder && ladderT < LADDER_STEP_IN) loco.dive = { phase: DivePhase.Climb, seconds: 0, spring: 0, wet: false, height: avatar?.position.y ?? diver.y };
      // Up or down a building's ladder: the same climb clip, timed to the height up it.
      const wallLadder = diver ? onWallLadder(diver) : null;
      if (diver && wallLadder) loco.dive = { phase: DivePhase.Climb, seconds: 0, spring: 0, wet: false, height: (avatar?.position.y ?? diver.y) - wallLadder.foot };
      loco.pullSeconds = JACK_EJECT * JACK_TICKS * TICK_DT;
      const jumper = id === playerId ? predictor?.state : remotes.find((p) => p.id === id);
      // A fall shows the jump's air loop (past its take-off), and its landing.
      // On the jetpack, or under a canopy, the air frame is held: upright, legs hanging (the pack's lean goes on after).
      loco.jump = jumper && isJumping(jumper) ? (jumper.move ?? 0) * TICK_DT : jumper && isFalling(jumper) ? FALL_AIR + (underCanopy(jumper) || isJetting(jumper) ? 0.5 : (jumper.move ?? 0) * TICK_DT) : null;
      // The legs pick their strafe from the heading the body is drawn at, so they turn with it.
      loco.travel = jumper ? { yaw: avatar?.rotation.y ?? jumper.yaw, vx: jumper.vx, vz: jumper.vz } : null;
      loco.stance = jumper ? stanceOf(jumper) : 0;
      if (laidMortars.has(id)) loco.stance = Stance.Crouch;
      loco.ledge = jumper && onLedge(jumper) && !wallLadder ? { t: Math.min(1, (jumper.move ?? 0) / ledgeTicks(jumper)), kind: jumper.side ?? 0 } : null;
      const seating = seatings.get(id);
      // At a wheel or the bars the driving take; riding along, sat with the hands free.
      loco.seated = seating && seating.seat.kind !== SeatKind.Stand ? (seating.seat.free ? 'sit' : 'drive') : null;
      if (avatar) {
        unposeLedgeHands(avatar);
        unposeLadder(avatar);
        unposeStomp(avatar);
      }
      wingsuitView.unpose(id);
      jetPose.unpose(id);
      scooterView.unpose(id);
      if (!avatar?.visible || modes.get(id) === 'limp') loco.reset();
      // A get-up blend writes over the clips each frame: the clips must write every bone again once it's done.
      else if (modes.get(id) === 'blend') loco.resync();
      else loco.update(frameDt, avatar.position, swimmers.has(id) && !seating, riderFrames.has(id) || !!seating, swimmers.has(id) ? swimPitch.climbSpeed(id) : 0, swimmers.has(id) && !!jumper?.scooter);
      // Flying on the jetpack: the body leans into its flight, before the pack and the guns are placed from the bones.
      if (avatar?.visible && jumper && (modes.get(id) ?? 'anim') === 'anim') jetPose.apply(id, avatar, isJetting(jumper), jumper.vx, jumper.vz, frameDt);
      // Climbing a ledge: the hands go onto its top while it takes the weight.
      if (avatar?.visible && jumper?.ledge && loco.ledge && (modes.get(id) ?? 'anim') === 'anim') poseLedgeHands(avatar, jumper.ledge, loco.ledge.kind, jumper.yaw, loco.ledge.t);
      // On the high-dive's ladder: hands and feet on the rungs.
      if (avatar?.visible && !dockLadder && !wallLadder && loco.ladderWeight > 0 && (modes.get(id) ?? 'anim') === 'anim') poseLadder(avatar, avatar.position.y, loco.ladderWeight);
      if (avatar?.visible && wallLadder && (modes.get(id) ?? 'anim') === 'anim') poseWallLadder(avatar, wallLadder, avatar.position.y, loco.ladderWeight);
      if (avatar?.visible && dockLadder && (modes.get(id) ?? 'anim') === 'anim') poseDockLadder(avatar, dockLadder, ladderT);
      if (avatar) wetness.update(id, avatar, swimmers.has(id), frameDt);
      // Flying a wingsuit: laid out belly down, arms and legs spread, the fabric strung between them.
      wingsuitView.update(id, avatar, wingFlight(jumper), (modes.get(id) ?? 'anim') !== 'anim', frameDt);
      // The jet wing on the back of the posed body, its turbines lit by the throttle; kept on under the canopy after.
      jetWingFor(id, avatar, jumper, (modes.get(id) ?? 'anim') === 'anim');
      if (modes.has(id)) ragdolls.afterAnimation(`p${id}`);
      const rider = riderFrames.get(id);
      if (avatar && rider && (modes.get(id) ?? 'anim') === 'anim') poseRider(avatar, rider);
    }
    // Avatars with no clips (dev capsules before the models load) still spread a suit.
    for (const [id, avatar] of avatars) {
      if (locomotion.has(id)) continue;
      const flyer = id === playerId ? predictor?.state : remotes.find((p) => p.id === id);
      wingsuitView.update(id, avatar, wingFlight(flyer), (modes.get(id) ?? 'anim') !== 'anim', frameDt);
      jetWingFor(id, avatar, flyer, (modes.get(id) ?? 'anim') === 'anim');
    }
    // Guns go on after the clips, so the arm IK overrides the clip's arms and nothing else. Nobody holds one while down or getting up.
    // A basketball player holds the ball, not a gun: two hands on it while it's theirs, guns away while they play.
    const court = hoops.latest;
    // Who has a dog in their arms (and who just threw one: their arms follow it out).
    const dogs = buffer.sampleDogs(estimatedTick - INTERP_DELAY_TICKS, TICK_DT);
    for (const e of maul.step(frameDt, dogs, drawnAnimals)) {
      const d = dogs.find((x) => x.id === e.dog);
      if (!d) continue;
      const lowTier = profile.tier === 'low';
      if (e.kind === 'start') {
        gibs?.burst(d.x, WATER_LEVEL - 0.3, d.z, lowTier ? 4 : 8, 1.4);
        fx.blood(d.x, WATER_LEVEL - 0.4, d.z, 2.6, BAY_CURRENT);
        fx.thrash(d.x, d.z, 1.2);
      } else if (e.kind === 'pulse') {
        // A spreading cloud: more with each pulse the longer it goes, a little off the body each time.
        fx.blood(d.x + (Math.random() - 0.5) * 0.8, WATER_LEVEL - 0.35, d.z + (Math.random() - 0.5) * 0.8, e.amount * 1.6, BAY_CURRENT);
        if (Math.random() < 0.35) fx.thrash(d.x, d.z, 0.9);
      } else {
        const at = ragdolls.tear(`d${e.dog}`, e.part, tornAt) ?? tornAt.set(d.x, WATER_LEVEL - 0.3, d.z);
        gibs?.burst(at.x, at.y, at.z, lowTier ? 3 : 6, 1.2, { float: true });
        gibs?.burst(at.x, at.y, at.z, lowTier ? 1 : 3, 1.0);
        fx.blood(at.x, at.y, at.z, 2.2, BAY_CURRENT);
        fx.splash(at.x, at.z, 0.8);
      }
    }
    dogCarriers.clear();
    for (const d of dogs) {
      const was = dogHeldBy.get(d.id);
      if (d.act === DogAct.Carried && d.health > 0) {
        dogCarriers.add(d.owner);
        dogHeldBy.set(d.id, d.owner);
      } else if (was !== undefined) {
        dogHeldBy.delete(d.id);
        if (d.act === DogAct.Thrown) dogThrows.set(was, 0);
      }
    }
    for (const [id, t] of dogThrows) {
      if (t > DOG_THROW_PUSH) dogThrows.delete(id);
      else dogThrows.set(id, t + frameDt);
    }
    /** Arms under a dog (or following one out of them): how far through the throw's push (0 while just holding it), else null. */
    const cradling = (id: number): number | null => {
      if (dogCarriers.has(id)) return 0;
      const t = dogThrows.get(id);
      return t === undefined ? null : Math.sin(Math.min(1, t / DOG_THROW_PUSH) * Math.PI);
    };
    const holding = (id: number): number | null => {
      // Sipping a drink: nothing in the hands but the glass.
      if (id === playerId ? selfSnap?.drinking : remotes.find((r) => r.id === id)?.drinking) return -1;
      // A volleyball move's clip has the arms; otherwise they hold the ball low (a bump) or up (a set).
      if (!court?.players.includes(id)) return locomotion.get(id)?.volley ? -1 : volley.poseFor(id, viewTick);
      // With the basketball clips the arms dribble and shoot by themselves; without them, the hands hold the ball up.
      if (locomotion.get(id)?.hasHoops) return -1;
      return court.holder === id ? liftFor(id === playerId ? hoops.localCharge : court.charge) : -1;
    };
    for (const p of remotes) {
      const avatar = avatars.get(p.id);
      const ball = holding(p.id);
      // Swimmers holster: no gun, and no arm IK fighting the stroke. A diver with their head under holds the speargun instead.
      if (avatar && locomotion.has(p.id) && swimmers.has(p.id) && holdsSpeargun(p) && (modes.get(p.id) ?? 'anim') === 'anim') weapons.speargun(p.id, avatar, null, frameDt);
      // A rod out on their feet: the rod instead of a gun (seated anglers get theirs after the seat's pose, below).
      else if (avatar && fishingView.has(p.id) && !swimmers.has(p.id) && !seatings.has(p.id) && (modes.get(p.id) ?? 'anim') === 'anim') weapons.rod(p.id, avatar, fishingView.rodPose(p.id, avatar.position.x, avatar.position.z, avatar.rotation.y, null));
      // Climbing a ledge or a ladder holsters too: both hands are on the wall or the rungs.
      else if (avatar && locomotion.has(p.id) && !swimmers.has(p.id) && !riderFrames.has(p.id) && !seatings.has(p.id) && !onLedge(p) && !onLadder(p) && !isWing(p) && (modes.get(p.id) ?? 'anim') === 'anim') {
        const cradle = cradling(p.id);
        if (cradle !== null) weapons.cradle(p.id, avatar, cradle);
        else if (ball === null) weapons.pose(p.id, avatar, p.weapon, p.aim ?? 0, p.reloading, frameDt, !!p.stance || (locomotion.get(p.id)?.low ?? 0) > 0.01, { on: !!p.sights, aimHeight: aimHeight(p), firstPerson: false, laid: laidMortars.has(p.id) });
        else if (ball >= 0) weapons.ball(p.id, avatar, ball);
        else weapons.remove(p.id);
        // Seated with the sidearm out of the window: posed after the seat, below.
      } else if (!seatings.has(p.id)) weapons.remove(p.id);
    }
    const myBall = holding(playerId);
    if (mine && locomotion.has(playerId) && swimmers.has(playerId) && predictor?.state && !predictor.state.vehicle && canSpearfish(predictor.state) && (modes.get(playerId) ?? 'anim') === 'anim') weapons.speargun(playerId, mine, input.pitch, frameDt);
    else if (mine && rodReady() && !seatings.has(playerId) && (modes.get(playerId) ?? 'anim') === 'anim') weapons.rod(playerId, mine, fishingView.rodPose(playerId, mine.position.x, mine.position.z, mine.rotation.y, castFrom >= 0 ? Math.min(1, (localTick - castFrom) / (CAST_CHARGE_SECONDS * TICK_HZ)) : null));
    else if (mine && locomotion.has(playerId) && !swimmers.has(playerId) && !riderFrames.has(playerId) && !seatings.has(playerId) && !onLedge(predictor?.state ?? {}) && !isWing(predictor?.state ?? {}) && !(predictor?.state && onLadder(predictor.state)) && (modes.get(playerId) ?? 'anim') === 'anim') {
      const cradle = cradling(playerId);
      if (cradle !== null) weapons.cradle(playerId, mine, cradle);
      else if (myBall === null) weapons.pose(playerId, mine, selfSnap?.weapon ?? 0, input.pitch, selfSnap?.reloading ?? false, frameDt, !!predictor?.state?.stance || (locomotion.get(playerId)?.low ?? 0) > 0.01, { on: input.wantsSights, aimHeight: eyeHeight, firstPerson: true, laid: laidMortars.has(playerId) });
      else if (myBall >= 0) weapons.ball(playerId, mine, myBall);
      else weapons.remove(playerId);
    } else if (!seatings.has(playerId)) weapons.remove(playerId);
    // Both hands on the door and the driver: no gun.
    for (const id of jackers.keys()) weapons.remove(id);
    // Both hands on the dog, a boot on its head: no gun.
    for (const id of stomps.players) weapons.remove(id);
    weapons.update(frameDt);
    // The head-stomp's body, over the clips and the guns' arms.
    for (const id of stomps.players) {
      const avatar = avatars.get(id);
      const t = stomps.timeOf(id);
      if (!avatar) continue;
      if (!avatar.visible || t === null || !locomotion.has(id) || (modes.get(id) ?? 'anim') !== 'anim') {
        dropStompPose(avatar);
        continue;
      }
      const heading = avatar.rotation.y;
      // Where the server pinned the dog: STOMP_DOG_DISTANCE ahead of them, facing them.
      stompTemp.dog.set(avatar.position.x - Math.sin(heading) * STOMP_DOG_DISTANCE, avatar.position.y, avatar.position.z - Math.cos(heading) * STOMP_DOG_DISTANCE);
      stompTemp.dog.y += 0.4;
      poseStomp(avatar, heading, t, stompTemp.dog);
    }
    stompLandings += stomps.takeLanded().length;
    for (const [id, m] of laidMortars) mortarView.lay(id, m.x, m.y, m.z, m.yaw, mortarAim(m.x, m.y, m.z, m.yaw, m.pitch, mortarGround).pitch, m.set);
    mortarView.end();
    for (const p of remotes) {
      const avatar = avatars.get(p.id);
      if (avatar) scubaView.update(p.id, avatar, !!p.scuba);
    }
    if (mine) scubaView.update(playerId, mine, !!predictor?.state?.scuba);
    const scooterNear = (x: number, z: number) => Math.hypot(x - camera.position.x, z - camera.position.z) < SCOOTER_RANGE;
    for (const p of remotes) scooterView.update(p.id, avatars.get(p.id), !!p.scooter && !p.vehicle, !!p.motor, frameDt, scooterNear(p.x, p.z));
    const scooterSelf = predictor?.state;
    scooterView.update(playerId, mine, !!scooterSelf?.scooter && !scooterSelf.vehicle, !!scooterSelf?.motor, frameDt, !!scooterSelf && scooterNear(scooterSelf.x, scooterSelf.z));
    jetpackView.tick(frameDt);
    for (const p of remotes) jetpackView.update(p.id, avatars.get(p.id), !!p.jetpack && !p.vehicle, p.jetThrust ?? 0, frameDt);
    jetpackView.update(playerId, mine, !!predictor?.state?.jetpack && !predictor.state.vehicle, predictor?.state?.jetThrust ?? 0, frameDt);
    for (const p of remotes) chuteView.update(p.id, avatars.get(p.id), underCanopy(p), flared(p), frameDt);
    chuteView.update(playerId, mine, underCanopy(predictor?.state ?? {}), flared(predictor?.state ?? {}), frameDt);
    pickupsView.update(frameDt);
    zombieShop.update(frameDt, estimatedTick, zombieUi.latest?.roll ?? null);
    treasureView.update(frameDt);
    smuggleView.update(estimatedTick, camera.position, frameDt, (x, z) => WATER_LEVEL + (marine.surface?.(x, z) ?? 0));
    updateSmuggle(self, selfSnap, driving);
    const movers = vehicles.map((v) => ({ x: v.x, z: v.z, vx: -Math.sin(v.yaw) * v.speed, vz: -Math.cos(v.yaw) * v.speed }));
    const own = driving ? sim.vehicles.get(driving) : undefined;
    if (own) movers.push({ x: own.x, z: own.z, vx: -Math.sin(own.yaw) * own.speed, vz: -Math.cos(own.yaw) * own.speed });
    destructionView.update(frameDt, movers);
    landTopples();
    // A tower that just took damage (or was rebuilt) changes how its cell is drawn.
    reloadCells();
    glassView.update(frameDt, !loading.finished);
    tracers.update(frameDt);
    gunRounds.update(frameDt * debug.fxSpeed, camera);
    rocketsView.timeScale = debug.fxSpeed;
    rocketsView.update(estimatedTick, frameDt);
    throwablesView.update(estimatedTick, Math.max(0, localTick - estimatedTick), frameDt * debug.fxSpeed, camera);
    {
      // The aim preview while our throw is held ready: from the hand along the aim the throw would take now.
      const me = predictor?.state;
      if (localCook && me) {
        const seated = me.vehicle ? sim.vehicles.get(me.vehicle) : undefined;
        const kind = (WEAPONS[localCook.weapon]!.throws ?? 0) as ThrownKind;
        throwablesView.preview({ kind, from: (seated && driveByThrowFrom(me.x, me.y, me.z, seated, input.yaw, input.pitch)) || throwOrigin(me.x, me.y, me.z, input.yaw, input.pitch, aimHeight(me)), v: throwVelocity(kind, input.yaw, input.pitch, me.vx, me.vz) }, camera);
      } else throwablesView.preview(null);
      // A lit Molotov in the hand: its rag burns.
      for (const [id, tip] of weapons.litRags()) fx.ragFlame(0x8000 + (id & 0x7fff), tip.x, tip.y, tip.z, frameDt);
    }
    // A mortar bomb coming down near us: its incoming rush and whistle, timed to end as it lands.
    const ear = predictor?.state;
    const inAir = new Set<number>();
    for (const m of rocketsView.mortars()) {
      inAir.add(m.id);
      if (mortarWhistled.has(m.id) || !ear) continue;
      const r = m.rocket;
      const v = mortarSpeed(r.kind ?? 0);
      // Where it comes down: first taking the ground as our own height, then the ground where that lands it.
      let fall = mortarFallTime(r.dy * v, ear.y - r.y);
      const ground = mortarGround(r.x + r.dx * v * fall, r.z + r.dz * v * fall);
      fall = mortarFallTime(r.dy * v, ground - r.y);
      const lx = r.x + r.dx * v * fall;
      const lz = r.z + r.dz * v * fall;
      const left = fall - (estimatedTick - r.tick) * TICK_DT;
      if (left > MORTAR_WHISTLE_LEAD || left < 0.2 || Math.hypot(lx - ear.x, lz - ear.z) > MORTAR_WHISTLE_RANGE) continue;
      mortarWhistled.add(m.id);
      audio.mortarIncoming({ x: lx, y: ground + 10, z: lz }, left);
    }
    for (const id of mortarWhistled) if (!inAir.has(id)) mortarWhistled.delete(id);
    flaresView.update(estimatedTick);
    smokeView.update(estimatedTick, frameDt);
    chargesView.update(estimatedTick, now / 1000, chargeVehicle, chargePerson);
    dronesView.update(frameDt, !!droneNow);
    robotsView.update(frameDt);
    if (droneNow && predictor?.state) {
      const me = predictor.state;
      const d = predictor.drone!;
      droneSignalNow = droneSignal(droneNow.kind, Math.hypot(droneNow.x - me.x, droneNow.y - me.y, droneNow.z - me.z));
      const served = droneNow.kind === DroneKind.Robot ? robotsView.list().find((r) => r.id === droneNow!.id) : undefined;
      droneHud.update({ kind: droneNow.kind, altitude: Math.max(0, droneNow.y - groundUnder(droneNow.x, droneNow.y, droneNow.z, -1) - 0.12), distance: Math.hypot(droneNow.x - me.x, droneNow.y - me.y, droneNow.z - me.z), speed: Math.hypot(d.vx, d.vz), battery: droneBattery(d), signal: droneSignalNow, seconds: d.battery * TICK_DT, pitch: droneNow.kind === DroneKind.Robot ? Math.max(ROBOT_PITCH_MIN, Math.min(ROBOT_PITCH_MAX, input.pitch)) : input.pitch, roll: droneNow.roll, touch: !!touchUi, ...(served ? { ammo: served.ammo ?? 0, health: served.health / DRONE_SPECS[DroneKind.Robot].health } : {}) });
    } else droneHud.update(null);
    // The missile seekers (the server runs the same lock): the F-35's, or a Stinger aimed down on foot. A Stinger's
    // seeker needs a clear view: no wall and no smoke screen between.
    const seekerJet = own && aircraftLauncher(own)?.kind === RocketKind.Missile && (selfSnap?.health ?? 0) > 0 ? own : null;
    const shoulder = !seekerJet && self && !self.vehicle && selfSnap && selfSnap.health > 0 && !selfSnap.reloading && WEAPONS[selfSnap.weapon]?.seeker && input.wantsSights && !inWater(self) ? self : null;
    const stationShip = self?.vehicle ? sim.vehicles.get(self.vehicle) : undefined;
    const missileSeeker = !seekerJet && stationShip && isMissileStation(stationShip, self?.seat) && !stationShip.wrecked && (selfSnap?.health ?? 0) > 0 && missileModeLocal === MissileMode.Air ? stationShip : null;
    let seeker: HudSeeker | null = null;
    let seekTargets: LockTarget[] = [];
    if (seekerJet) {
      seeker = { ...seekerFrame(seekerJet, input.yaw, input.pitch), skip: seekerJet.id };
      seekTargets = [...lockTargets(vehicles.filter((v) => v.id !== seekerJet.id), helis), ...flyerTargets(remotes.map((p) => [p.id, p] as const))];
    } else if (missileSeeker) {
      // The destroyer's anti-air seeker, from the station's eye along the view (the server runs the same lock).
      const eye = shipPoint(missileSeeker, STATION_EYE);
      const d = rocketDirection(input.yaw, input.pitch);
      const aim = { x: d.dx, y: d.dy, z: d.dz };
      const clear = (t: LockTarget): boolean => {
        if (smokeScreens.length && smokeBlocks(smokeScreens, eye, t, estimatedTick)) return false;
        const dist = Math.hypot(t.x - eye.x, t.y - eye.y, t.z - eye.z);
        return dist < 1 || !sim.physics.raycast(eye.x, eye.y, eye.z, (t.x - eye.x) / dist, (t.y - eye.y) / dist, (t.z - eye.z) / dist, dist - 2, () => true, true);
      };
      seeker = { origin: eye, aim, nose: aim, skip: missileSeeker.id, spec: { range: AIR_MISSILE_LOCK_RANGE, ticks: SHOULDER_LOCK_TICKS, clear } };
      seekTargets = [...lockTargets(vehicles.filter((v) => isAircraft(v)), helis), ...flyerTargets(remotes.map((p) => [p.id, p] as const))];
    } else if (shoulder) {
      const frame = shoulderFrame(shoulder.x, shoulder.y, shoulder.z, input.yaw, input.pitch, aimHeight(shoulder));
      const clear = (t: LockTarget): boolean => {
        if (smokeScreens.length && smokeBlocks(smokeScreens, frame.origin, t, estimatedTick)) return false;
        const d = Math.hypot(t.x - frame.origin.x, t.y - frame.origin.y, t.z - frame.origin.z);
        return d < 1 || !sim.physics.raycast(frame.origin.x, frame.origin.y, frame.origin.z, (t.x - frame.origin.x) / d, (t.y - frame.origin.y) / d, (t.z - frame.origin.z) / d, d - 2, () => true, true);
      };
      seeker = { ...frame, skip: -1, spec: { range: SHOULDER_LOCK_RANGE, ticks: SHOULDER_LOCK_TICKS, clear } };
      // Jet wing flyers with their turbines burning lock too, as on the server.
      seekTargets = [...shoulderTargets(vehicles, helis), ...flyerTargets(remotes.map((p) => [p.id, p] as const))];
    }
    // Manning a Black Hawk's door gun (its pipper, its controls card).
    let gunnerIn: AircraftPose | undefined;
    let gunnerGun: ReturnType<typeof doorGun>;
    const threatened = own ? { x: own.x, y: own.y + (isAircraft(own) ? aircraftSpec(own).centre : 1), z: own.z } : self ? { x: self.x, y: self.y + 1, z: self.z } : null;
    // The warning: the server's threat list for the vehicle we're in, or (on foot) a missile drawn coming at us.
    const aboard = driving || self?.vehicle || 0;
    const threat = aboard ? threats.find((t) => t.vehicle === aboard) : undefined;
    const alive = (selfSnap?.health ?? 0) > 0;
    let warnLevel: WarnLevel = alive && threat ? (Math.min(3, threat.level) as WarnLevel) : 0;
    if (alive && !warnLevel && threatened && rocketsView.incoming(threatened, playerId)) warnLevel = ThreatLevel.Missile;
    const missileAt = threat?.rocket ? rocketsView.position(threat.rocket) : null;
    const counter = own && driving ? (isTank(own) ? ((own.flares ?? 0) > 0 ? 'SMOKE' : null) : isAircraft(own) && (own.flares ?? 0) > 0 ? 'FLARES' : null) : null;
    {
      const aboard = riding ? sim.vehicles.get(riding) : undefined;
      gunnerIn = riding && predictor?.state?.seat ? aircraftPoses.find((a) => a.id === riding) : undefined;
      gunnerGun = gunnerIn ? doorGun(gunnerIn, predictor!.state!.seat) : null;
      const kind: AircraftKind | null = own && isAircraft(own) ? (isJet(own) ? 'f35' : aircraftGun(own) ? 'apache' : 'blackhawk') : aboard && aboard.model === VehicleModel.BlackHawk ? (gunnerGun ? 'gunner' : 'cabin') : null;
      aircraftPanel.update(kind && (selfSnap?.health ?? 0) > 0 ? { kind, hover: !!own && isJet(own) && hoverSet(own), gun: input.firing, rockets: input.wantsScope, lock: lockHud.state, flares: own?.flares ?? 0 } : null);
    }
    lockHud.update(seeker, seekTargets, estimatedTick, camera, { level: warnLevel, missile: missileAt, me: threatened, counter });
    spears.update(frameDt);
    bags.update(frameDt);
    const ownSnap = driving ? vehicles.find((v) => v.id === driving) : undefined;
    if (selfSnap) syncPolice(selfSnap.wanted);
    // In a tank: the main gun's load, and where the barrel points now (it lags the view while the turret slews).
    const tankNow = driving ? sim.vehicles.get(driving) : undefined;
    let gunAt: { x: number; y: number } | null = null;
    if (tankNow && isTank(tankNow)) {
      const m = tankMuzzle(tankNow);
      const t = sim.physics.raycast(m.x, m.y, m.z, m.dx, m.dy, m.dz, 400, tankNow.id)?.t ?? 400;
      gunPoint.set(m.x + m.dx * t, m.y + m.dy * t, m.z + m.dz * t).project(camera);
      if (gunPoint.z < 1) gunAt = { x: ((gunPoint.x + 1) / 2) * window.innerWidth, y: ((1 - gunPoint.y) / 2) * window.innerHeight };
    }
    // A door gunner: where their minigun's rounds would land, for its pipper (the gun stops at its arc; the view doesn't).
    if (gunnerIn && gunnerGun && (selfSnap?.health ?? 0) > 0) {
      const r = doorGunRay(gunnerIn, gunnerGun, input.yaw, input.pitch);
      const t = sim.physics.raycast(r.ox, r.oy, r.oz, r.dx, r.dy, r.dz, MINIGUN.range, riding, true)?.t ?? 220;
      gunPoint.set(r.ox + r.dx * t, r.oy + r.dy * t, r.oz + r.dz * t).project(camera);
      if (gunPoint.z < 1) gunAt = { x: ((gunPoint.x + 1) / 2) * window.innerWidth, y: ((1 - gunPoint.y) / 2) * window.innerHeight };
    }
    // At the destroyer's 5-inch: the marker is where the round would come down now (it lags the view while the mount slews).
    const gunnerNow = predictor?.state;
    const shipNow = gunnerNow?.vehicle ? sim.vehicles.get(gunnerNow.vehicle) : undefined;
    const navalNow = shipNow && isDestroyerGunner(shipNow, gunnerNow?.seat) && !shipNow.wrecked && (selfSnap?.health ?? 0) > 0 ? shipNow : undefined;
    // At a battery gun: the same fall-of-shot marker from its own muzzle, and its rack's readout.
    const coastalNow = shipNow && isCoastalGun(shipNow) && shipNow.driver === playerId && (selfSnap?.health ?? 0) > 0 ? shipNow : undefined;
    if (navalNow || coastalNow) {
      const gunNow = (navalNow ?? coastalNow)!;
      const fall = mk45Fall(gunNow, (x, z) => Math.max(WATER_LEVEL, sim.physics.carGround(x, z).y), (from, to) => {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dz = to.z - from.z;
        const d = Math.hypot(dx, dy, dz);
        const hit = d > 1e-6 ? sim.physics.raycast(from.x, from.y, from.z, dx / d, dy / d, dz / d, d, gunNow.id) : null;
        return hit ? hit.t / d : null;
      }, 0.2, coastalNow ? coastalGunMuzzle(coastalNow) : undefined);
      gunPoint.set(fall.x, fall.y, fall.z).project(camera);
      if (gunPoint.z < 1) gunAt = { x: ((gunPoint.x + 1) / 2) * window.innerWidth, y: ((1 - gunPoint.y) / 2) * window.innerHeight };
      if (navalNow) mk45Ready(mk45Loader, localTick);
      else coastalGunReady(coastalRack, localTick);
    }
    // At a close-in mount: the pipper where its rounds would hit, and its readout.
    const mountGun = shipNow && !navalNow && !shipNow.wrecked && (selfSnap?.health ?? 0) > 0 ? shipMount(shipNow, gunnerNow?.seat) : null;
    if (shipNow && mountGun) {
      const aim = mountPose(shipNow.mounts, mountGun);
      const r = mountRay(shipNow, mountGun, aim.traverse, aim.elevation);
      const t = sim.physics.raycast(r.ox, r.oy, r.oz, r.dx, r.dy, r.dz, mountGun.weapon.range, shipNow.id)?.t ?? Math.min(300, mountGun.weapon.range);
      gunPoint.set(r.ox + r.dx * t, r.oy + r.dy * t, r.oz + r.dz * t).project(camera);
      if (gunPoint.z < 1) gunAt = { x: ((gunPoint.x + 1) / 2) * window.innerWidth, y: ((1 - gunPoint.y) / 2) * window.innerHeight };
    }
    const mountHud = mountGun ? (mountGun === PHALANX ? { name: mountGun.name, heat: phalanxHeatLocal.heat, locked: phalanxHeatLocal.locked } : { name: mountGun.name }) : undefined;
    // At the missile station: the mode up, its rounds from her magazine on the wire, and the range to the aim point or the lock.
    const missileShipNow = shipNow && isMissileStation(shipNow, gunnerNow?.seat) && !shipNow.wrecked && (selfSnap?.health ?? 0) > 0 ? shipNow : null;
    let missilesHud: MissileView | undefined;
    if (missileShipNow) {
      const mag = missileShipNow.magazine ?? [4, 8, 6, 0];
      let range: number | undefined;
      if (missileModeLocal === MissileMode.Land) {
        const eye = shipPoint(missileShipNow, STATION_EYE);
        const d = rocketDirection(input.yaw, input.pitch);
        const at = aimPoint(eye, { x: d.dx, y: d.dy, z: d.dz }, (x, z) => sim.physics.carGround(x, z).y, LAND_MISSILE_RANGE + 200, (o, v, max) => sim.physics.raycast(o.x, o.y, o.z, v.x, v.y, v.z, max, missileShipNow.id)?.t ?? null);
        const level = at ? Math.hypot(at.x - missileShipNow.x, at.z - missileShipNow.z) : Infinity;
        if (level <= LAND_MISSILE_RANGE) range = level;
      }
      missilesHud = { mode: missileModeLocal, rounds: mag[missileModeLocal] ?? 0, rearm: mag[3] ?? 0, range, lock: missileModeLocal === MissileMode.Air ? (lockHud.state === 2 ? 1 : lockHud.state === 1 ? 0.5 : 0) : undefined, touch: !!touchUi };
    }
    const naval = navalNow
      ? { rounds: mk45Loader.rounds, load: 1 - Math.max(0, mk45Loader.next - localTick) / MK45_INTERVAL_TICKS, refill: Math.max(0, mk45Loader.refilled - localTick) * TICK_DT }
      : coastalNow
        ? { rounds: coastalRack.rounds, load: 1 - Math.max(0, coastalRack.next - localTick) / COASTAL_GUN_INTERVAL_TICKS, refill: Math.max(0, coastalRack.refilled - localTick) * TICK_DT, coastal: true }
        : undefined;
    const tankLoad = tankNow && isTank(tankNow) ? 1 - Math.max(0, cannonLoaded - localTick) / CANNON_RELOAD_TICKS : undefined;
    if (selfSnap) hud.update({ tank: tankLoad, naval, mount: mountHud, missiles: missilesHud, gunAt, smoke: tankNow && isTank(tankNow) ? tankNow.flares ?? 0 : undefined, doorGun: !!gunnerGun, health: selfSnap.health, weapon: selfSnap.weapon, ammo: selfSnap.ammo, reserve: zombieRoom ? zombieUi.reserve(selfSnap.weapon) : spareOf(storeUi.latest, selfSnap.weapon) ?? undefined, armor: zombieRoom ? (zombieUi.latest?.armor ?? 0) / ZOMBIE_ARMOR_MAX : storeUi.armorShare, reloading: selfSnap.reloading, driving: (driving !== 0 && !drivingBy()) || !!gunnerGun, car: ownSnap && !isCoastalGun(ownSnap) ? Math.max(0, Math.min(1, ownSnap.health / VEHICLE_HEALTH)) : undefined, wanted: selfSnap.wanted, fuel: own && !isSub(own) && !isDestroyer(own) && !isCoastalGun(own) ? fuelOf(own) : undefined, pump: own && !isSub(own) && !isDestroyer(own) && !isCoastalGun(own) ? fuelSiteAt(own, isBoat(own))?.name : undefined, helm: own && isDestroyer(own) ? helmView(own) : undefined, depth: own && isSub(own) ? subDepth(own) : undefined, owned: selfSnap.owned, scoped, scopeZoom: scoped && ads?.zooms ? scope.magnification : undefined, breath: scope.breath / BREATH_HOLD, winded: scope.winded > 0, touchScope: touchUi, sights: (atEye && !scoped && adsK > 0.85) || !!mortarAimNow || !!droneNow, detonate: input.detonateMode && input.touch.charges && !touchUi, mortar: mortarAimNow ? { range: mortarAimNow.range, flight: mortarAimNow.flight, blocked: !mortarAimNow.clear, ready: input.mortarReady, reloading: selfSnap.reloading || selfSnap.ammo <= 0, edge: mortarAimNow.edge, refused: !!mortarAimNow.warn && mortarAimNow.clear, touch: !!touchUi } : input.mortarMode ? { carried: true, range: 0, flight: 0, touch: !!touchUi } : undefined, himars: laying ? { state: !himarsAimNow ? 'stowed' : !himarsAimNow.clear ? 'blocked' : !himarsAimNow.laid ? 'laying' : 'ready', range: himarsAimNow?.range, flight: himarsAimNow?.flight, rounds: podRounds === 0 && localTick >= salvoLoaded ? SALVO_ROCKETS : podRounds, load: podRounds === 0 && localTick < salvoLoaded ? 1 - Math.max(0, salvoLoaded - localTick) / HIMARS_RELOAD_TICKS : (podRounds || SALVO_ROCKETS) / SALVO_ROCKETS } : undefined, cash: selfSnap.cash, sport: hoops.isPlaying(playerId) || volley.isPlaying(playerId), swimming: !!self && inWater(self), air: self?.air !== undefined ? self.air / BREATH : undefined, scooter: predictor?.state?.scooter ? batteryShare(predictor.state) : undefined, scuba: self?.scuba ? { left: tankOf(self) / SCUBA_TANK, seconds: tankOf(self) } : undefined, underwater: murk, spear: !!predictor?.state && !predictor.state.vehicle && canSpearfish(predictor.state), rod: rodReady(), speedo: own && !isAircraft(own) && !isDestroyer(own) && !isCoastalGun(own) ? { speed: own.speed, top: topSpeedOf(own), unit: speedUnit } : undefined, flight: own && isAircraft(own) ? { ...flightView(own, own.y - groundUnder(own.x, own.y, own.z, own.id)), ...(input.stickMode ? { stick: input.stick } : {}) } : undefined });
    // The weapon selector: on foot everything, in a seat the window weapons, off where the hands or keys are busy.
    {
      const me = predictor?.state;
      const seat = me?.vehicle ? predictor?.vehicle : undefined;
      const busy = !selfSnap || selfSnap.health <= 0 || !!selfSnap.down || !me || flying || !!droneNow || isWing(me) || seatedNow || mapUi.isOpen || input.mortarLaid || (!!seat && (isTank(seat) || isHimars(seat)) && seat.driver === playerId);
      const mode = busy ? 'off' : me.vehicle ? 'compact' : 'body';
      selectNow = { mode, owned: selfSnap?.owned ?? 0, inHand: selfSnap?.weapon ?? -1, ammo: selectUi.open ? cardAmmo(ownMags, selfSnap, zombieRoom ? (w) => zombieUi.reserve(w) : (w) => spareOf(storeUi.latest, w) ?? undefined) : [], hasJetpack: gearUi.owns('jetpack'), jetpackOn: gearUi.wears('jetpack') };
      selectUi.frame(selectNow, frameDt);
      input.lookSink = selectUi.open && !touchUi ? selectLook : null;
    }
    if (self) {
      const boats = rentals.flatMap(({ id, berth }) => {
        const v = id === driving ? own : vehicles.find((q) => q.id === id);
        return v ? [{ id, x: v.x, z: v.z, yaw: v.yaw, speed: v.speed, berth }] : [];
      });
      dockUi.update(self.x, self.z, driving, selfSnap?.cash ?? 0, boats);
      const me = predictor?.state;
      if (me && inWater(me)) beenInWater = true;
      const bountyBody = bountyView.target ? avatars.get(bountyView.target)?.position : undefined;
      const bountyLive = bountyBody ? { x: bountyBody.x, y: bountyBody.y, z: bountyBody.z } : null;
      bountyView.update(camera, bountyLive, self);
      mapUi.bounty = bountyView.pin(bountyLive);
      // The cash truck on the map while it's out with bags in it.
      mapUi.trucks = truckCar && truckState && truckState.phase !== TruckPhase.Idle && truckState.bags ? [{ x: truckCar.x, z: truckCar.z, colour: '#d9822b', glyph: '🚚', name: 'Cash truck' }] : [];
      mapUi.update({ x: self.x, z: self.z, yaw: input.yaw, driving: driving !== 0, speed: own?.speed ?? 0 }, frameDt);
      // The high-dive's climb and jump prompt wins, then the dock's hire prompt, which sits in the same spot.
      const dive = me && !me.ride ? divePrompt(me, !inside, touchUi) : null;
      divePromptLine.show(dive);
      const clearance = me && isFalling(me) && !underCanopy(me) ? sim.physics.groundBelow(playerId, CHUTE_LOOK) : null;
      chuteLine.show(me ? chutePrompt(me, clearance, touchUi) : null);
      // Not while dead or knocked down (the snapshot knows; the predicted state doesn't).
      dogLine.show(dive || !selfSnap || selfSnap.health <= 0 || selfSnap.down ? null : dogPrompt(me, debug.dogs, playerId, touchUi));
      stashLine.show(!selfSnap || selfSnap.health <= 0 || selfSnap.down ? null : stashPrompt(me ?? null, smuggleView.state, estimatedTick, touchUi));
      fortGunLine.show(dive || !selfSnap || selfSnap.health <= 0 || selfSnap.down ? null : fortGunPrompt(me, fortGunsManned, playerId, touchUi));
      jumpLine.show(me && !dive && !dockUi.prompting ? jumpInPrompt(me, !inside, touchUi, layout.lands, beenInWater) : null);
      {
        const alive = !!selfSnap && selfSnap.health > 0 && !selfSnap.down;
        const vid = me?.vehicle ?? 0;
        if (vid !== aboardVid) {
          aboardVid = vid;
          aboardFor = 0;
        } else aboardFor += frameDt;
        let line: string | null = null;
        if (me && alive && vid) {
          const v = sim.vehicles.get(vid);
          const armed = driveByWeapon(selfSnap!.weapon, selfSnap!.owned ?? 0) !== null;
          if (v && !v.wrecked && aboardFor < ABOARD_HINT_SECONDS) line = aboardPrompt(v, !me.seat, armed, touchUi);
        } else if (me && alive && !dive && !dockUi.prompting && !jumpLine.text && !me.ride) {
          const v = sim.boardableVehicle(me);
          const taken = v ? remotes.filter((r) => r.vehicle === v.id && r.seat).length : 0;
          line = boardPrompt(v, taken, touchUi, v !== null && v.model === VehicleModel.Destroyer && onDeck(v, me.x, me.y, me.z));
        }
        vehicleLine.show(line);
        debug.vehiclePrompt = line;
      }
    } else mapUi.update(null, frameDt);
    const peds = buffer.samplePeds(estimatedTick - INTERP_DELAY_TICKS, TICK_DT);
    // Snapshots carry no height for people on foot: stand them on the Beach Club's deck, a bridge's deck, a beach.
    // The smuggling buyer stands on his speedboat's deck, which isn't in the physics world: he keeps the height he came with.
    for (const p of peds) if (p.id !== BUYER_PED_ID) p.y = pedFloor(sim.physics, p.x, p.z);
    beachClubView.update((estimatedTick - INTERP_DELAY_TICKS) * TICK_DT, camera.position);
    beachView.update(camera.position);
    propsView.frame(serverTick());
    // Once a second: a predicted wall break the server never confirmed stands again.
    if (latestWalls && ++wallRecheck >= 60) {
      wallRecheck = 0;
      sim.applyWalls(latestWalls.broken, serverTick(), WALL_GRACE);
    }
    for (const walls of wallViews) walls.frame(frameDt, serverTick());
    debug.peds = peds;
    // The basketball: in its holder's hands as they're drawn, or replaying the server's shot.
    const poseOf = (id: number): Pose | null => {
      const avatar = avatars.get(id);
      if (avatar?.visible) return { x: avatar.position.x, y: avatar.position.y, z: avatar.position.z, yaw: avatar.rotation.y };
      const ped = peds.find((p) => p.id === id);
      return ped ? { x: ped.x, y: ped.y, z: ped.z, yaw: ped.yaw } : null;
    };
    // The volleyball: on the flight the server is judging, sampled at the same render tick as everyone on the sand.
    const volleyAt = volley.ballAt(estimatedTick - INTERP_DELAY_TICKS, poseOf, playerId);
    volleyView.ball.visible = !!volleyAt;
    if (volleyAt) {
      volleyView.ball.position.set(volleyAt.x, volleyAt.y, volleyAt.z);
      volleyView.ball.rotation.set(-volleyAt.spin, volleyAt.spin * 0.4, 0);
    }
    const landing = volley.landing(playerId, estimatedTick - INTERP_DELAY_TICKS);
    volleyView.marker.visible = !!landing;
    if (landing) volleyView.marker.position.set(landing.x, volleyView.marker.position.y, landing.z);
    // Our timing ring, and sand kicked up by dives and the ball landing.
    const meNow = predictor?.state;
    volleyCueNow = meNow && volley.isPlaying(playerId) ? volley.ring(playerId, meNow.x, meNow.y, meNow.z, estimatedTick - INTERP_DELAY_TICKS) : null;
    volleyView.setCue(volleyCueNow);
    for (const p of volley.puffs.splice(0)) volleyView.kick(p.x, p.z, p.size);
    volleyView.tick(frameDt);
    audio.update({
      dt: frameDt,
      clock: (estimatedTick - INTERP_DELAY_TICKS) * TICK_DT,
      // Flying a drone, we hear what its camera would: the world from where it is.
      listener: droneNow ? { x: droneNow.x, y: droneNow.y, z: droneNow.z, yaw: input.yaw } : { x: target.x, y: self?.y ?? 0, z: target.z, yaw: input.yaw },
      drones: dronesView.sounding(droneNow?.id, droneSignalNow),
      plane: smuggleView.planePose,
      wind: windOf(self),
      // Out on Sawgrass Island the town's hum gives way to insects and birds, fading in from 120 m off its coast.
      wild: Math.min(1, Math.max(0, (gladeInland(target.x, target.z) + 120) / 160)),
      scooter: self?.scooter ? { motor: !!self.motor, speed: Math.hypot(self.vx, self.vz), under: swimDepth(self) > 0.5 } : null,
      jetWings: jetWingSounds,
      jetpacks: [...remotes, ...(self ? [{ ...self, id: playerId }] : [])].filter((p) => isJetting(p) && (p.jetThrust ?? 0) > 0).map((p) => {
        const at = avatars.get(p.id)?.position ?? p;
        return { id: p.id, x: at.x, y: at.y, z: at.z, vx: p.vx, vy: p.vy ?? 0, vz: p.vz, thrust: p.jetThrust ?? 0, ...(p.id === playerId ? { own: true } : {}) };
      }),
      indoors: !!indoors || !!casino || inClub,
      walkers: [...remotes, ...(self ? [{ ...self, x: avatars.get(playerId)?.position.x ?? self.x, z: avatars.get(playerId)?.position.z ?? self.z, id: playerId, health: selfSnap?.health ?? 1, vehicle: inside }] : [])].map((p) => ({ id: p.id, x: p.x, y: p.y, z: p.z, active: p.vehicle === 0 && p.health > 0 && !p.down })).concat(peds.map((p) => ({ id: PED_AUDIO_ID + p.id, x: p.x, y: p.y, z: p.z, active: p.health > 0 && !p.down }))),
      cars: vehicles.filter((v) => !isAircraft(v)).map((v) => ({ id: v.id, x: v.x, y: v.y, z: v.z, yaw: v.yaw, speed: v.speed, lateral: v.lateral, wheelspin: v.wheelspin, surface: tyreSurface(layout, v.x, v.z), driver: v.driver, wrecked: v.wrecked, health: v.health, siren: v.siren, horn: !!v.horn, spin: v.spin, ...(v.police ? { police: true } : {}), ...(v.crushed ? { crushed: true } : {}), ...(v.driver || v.occupant ? { occupied: true } : {}), ...(v.model !== undefined ? { model: v.model } : {}), ...(marine.airborne(v.id) ? { air: true } : {}) })),
      aircraftFires: aircraftPoses.filter((a) => a.wrecked || a.health <= 0).map((a) => ({ id: a.id, x: a.x, y: a.y, z: a.z, yaw: a.yaw, speed: 0, lateral: 0, driver: 0, wrecked: !!a.wrecked, health: a.health })),
      driving,
      helis: helis.map((h) => ({ id: h.id, x: h.x, y: h.y, z: h.z, stopped: h.down && h.y < 0.5 })).concat(aircraftPoses.filter((a) => isHelicopter(a)).map((a) => {
        const v = a.id === driving && predictor?.vehicle ? predictor.vehicle : vehicles.find((x) => x.id === a.id);
        const vel = v ? airVelocity(v) : { x: 0, y: 0, z: 0 };
        const speed = Math.hypot(vel.x, vel.z);
        const load = v && airborne(v) ? rotorLoad({ vy: vel.y, speed, tilt: Math.hypot(a.pitch, a.roll), top: aircraftSpec(a).maxSpeed }) : 0.25;
        return { id: 1000 + a.id, x: a.x, y: a.y, z: a.z, stopped: a.wrecked || a.health <= 0, rpm: power(a), military: true, vx: vel.x, vy: vel.y, vz: vel.z, load, own: a.id === driving };
      })),
      jets: aircraftPoses.filter((a) => isJet(a)).map((a) => {
        const v = a.id === driving && predictor?.vehicle ? predictor.vehicle : vehicles.find((x) => x.id === a.id);
        const vel = v ? airVelocity(v) : { x: 0, y: 0, z: 0 };
        const dead = a.wrecked || a.health <= 0;
        return { id: a.id, x: a.x, y: a.y, z: a.z, vx: vel.x, vy: vel.y, vz: vel.z, throttle: power(a), nozzle: hoverSet(a) ? 1 : nozzle(a), running: !dead && (power(a) > 0 || !!v?.driver), own: a.id === driving };
      }),
      rockets: rocketsView.sounds(),
      flames: flameSounds,
      burning: burnSounds,
      screamers,
      riders: [...remotes.map((p) => ({ id: p.id, vehicle: p.vehicle })), ...(self ? [{ id: playerId, vehicle: inside }] : [])],
      jackDoors: jackClock.doors(),
      lock: lockHud.state,
      incoming: lockHud.incoming,
      warning: lockHud.warning,
      own: own && ownSnap ? { id: driving, x: own.x, y: own.y, z: own.z, yaw: own.yaw, speed: own.speed, lateral: own.lateral, wheelspin: own.wheelspin, surface: tyreSurface(layout, own.x, own.z), driver: playerId, wrecked: false, health: ownSnap.health, spin: own.spin, throttle: driveThrottle, ...(ownSnap.police ? { police: true } : {}), ...(own.model !== undefined ? { model: own.model } : {}), ...(marine.airborne(driving) ? { air: true } : {}) } : undefined,
    });
    for (const list of fleetCars) list.length = 0;
    crushView.update(carPoses, armorPoses, frameDt);
    // Low draws only the nearest few cars in view, so busy traffic can't push the frame over its triangle budget.
    carView.setCamera(camera);
    const seatedCars = new Set<CarPose>();
    for (const st of seatings.values()) if (st.car) seatedCars.add(st.car);
    const shownCars = Number.isFinite(profile.maxCars)
      ? nearestCars(carPoses, camera.position, profile.carRange, profile.maxCars, (car) => carView.inView(carCentre.set(car.x, car.y + 1, car.z), CAR_CULL_RADIUS), (car) => seatedCars.has(car))
      : carPoses;
    for (const car of carPoses) {
      const f = styleIndexFor(car.id, car.police, profile.carStyles);
      // A style loads when its first car comes into range; the patrol sedan as soon as any patrol car exists, so it's in before one is near.
      if (f > 0 && !fleetRequested[f] && (car.police || Math.hypot(car.x - camera.position.x, car.z - camera.position.z) < profile.carRange)) loadFleet(f);
    }
    for (const car of shownCars) {
      const f = styleIndexFor(car.id, car.police, profile.carStyles);
      fleetCars[fleets[f]!.loaded ? f : 0]!.push(car);
    }
    // Head, tail and brake lamp levels, which the fleets light the models' own lenses by.
    carLights.prepare(carPoses, frameDt);
    for (const car of carPoses) {
      const hold = debug.lampHold[car.id];
      if (hold) Object.assign(car, hold);
    }
    fleets.forEach((f, i) => f.update(fleetCars[i]!, frameDt, camera, profile.carRange));
    // The cash truck's armoured box rides its cab, drawn only while the cab is (its own model, not a stand-in while that loads).
    truckCar = truckState?.vehicle ? carPoses.find((c) => c.id === truckState!.vehicle) : undefined;
    truckWhy.shown = !!truckCar && shownCars.includes(truckCar);
    // Its own model, or the stand-in when that model will never come (no built assets: dev capsules, e2e).
    const truckFleet = truckCar ? fleets[styleIndexFor(truckCar.id, truckCar.police, profile.carStyles)]! : undefined;
    truckWhy.cab = !!truckFleet && (truckFleet.loaded || !haveAssets || !assets.has(truckFleet.style.model));
    const truckShown = truckCar && truckWhy.shown && truckWhy.cab ? fleet.bodyMatrix(truckCar, truckBody) : null;
    truckView.update(hideTraffic ? null : truckShown, truckState?.phase === TruckPhase.Open, truckState?.bags ?? 0, frameDt);
    props?.cullPalms(camera);
    // Hulls are drawn round the viewer: the screenshot camera's target when it's set, like the streamed cells.
    tankRide.apply(armorPoses, carPoses, frameDt);
    armorView.update(armorPoses, frameDt);
    // From the next frame on the camera has been placed behind our player (nearCamera).
    if (predictor) cameraOnPlayer = true;
    baggageDrops.update(armorPoses, frameDt);
    // Big hulls are drawn just inside the far plane; past it their squeezed silhouette takes over.
    marine.bigRange = camera.far * 0.78;
    camera.updateMatrixWorld();
    boatSight.setFromProjectionMatrix(boatSightMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    marine.ownThrottle = driving ? { id: driving, throttle: driveThrottle } : null;
    marine.update(withBoatPose(boatPoses), frameDt * debug.fxSpeed, debug.view ? { x: debug.view[3]!, z: debug.view[5]! } : target, camera.position);
    warshipProxy.update(boatPoses.filter(isDestroyer), (id) => marine.bigShown(id), (id) => marine.sunk(id));
    burnBoats(frameDt * debug.fxSpeed);
    boatLights.update(boatPoses.filter((v) => v.police), camera, now / 1000);
    policeLights.update(shownCars, camera, now / 1000);
    carLights.setNight(world.night);
    carLights.update(shownCars, camera);
    drivers.update(holdPeople ? [] : shownCars, camera);
    carGlass.update(shownCars, frameDt);
    boatCrewView.update(holdPeople ? [] : boatCrew(boatPoses), camera);
    if (holdPeople) { drivers.dropSpares(); boatCrewView.dropSpares(); }
    if (hideTraffic) {
      for (const f of fleets) f.group.visible = false;
      drivers.group.visible = false;
      carGlass.group.visible = false;
    }
    pedView.group.visible = !hideTraffic;
    dogView.group.visible = !hideTraffic;
    // The aircraft first: their pilots are carried with them. Wrecks' broken-off pieces burn where they fly and lie.
    aircraftView.eye.copy(camera.position);
    aircraftView.update(aircraftPoses, frameDt * debug.fxSpeed);
    // The aircraft we're in is in front of the camera: never left undrawn while its shaders wait their turn (#930).
    const ownAircraft = inside ? aircraftView.root(inside) : null;
    if (ownAircraft) shaderBuilds.urgent(ownAircraft);
    for (const piece of aircraftView.pieces(wreckPieces)) fx.burningPiece(piece, frameDt * debug.fxSpeed);
    // Players at the controls: carried with the car body or the hull as drawn this frame, hands on the wheel or bars.
    selfDriveByPose = '';
    for (const [id, st] of seatings) {
      const avatar = avatars.get(id);
      if (!avatar) continue;
      const stool = st.stool !== undefined ? BLACKJACK_STOOLS[st.stool] : undefined;
      const m = stool ? seatMatrix.makeRotationY(stool.yaw).setPosition(stool.x, 0, stool.z) : st.armor ? armorView.seatFrame(st.vid, seatMatrix) : st.car ? fleet.bodyMatrix(st.car, seatMatrix) : st.air ? aircraftView.matrixOf(st.vid, seatMatrix) : marine.matrixOf(st.vid, seatMatrix);
      if (!m) {
        weapons.remove(id);
        continue;
      }
      // A door gunner turns on the bench with their gun, about their hip, hands on its grips.
      const manning = st.gunner ? aircraftView.doorGunner(st.vid, st.gunner) : null;
      if (manning) {
        const hip = st.seat.hip;
        m.multiply(gunnerTurn.makeTranslation(hip.x, hip.y, hip.z)).multiply(gunnerTurn.makeRotationY(manning.yaw)).multiply(gunnerTurn.makeTranslation(-hip.x, -hip.y, -hip.z));
        const unturn = (g: THREE.Vector3) => g.sub(hip).applyAxisAngle(Y_UP, -manning.yaw).add(hip);
        st.seat = gunnerSeat(hip, unturn(manning.left), unturn(manning.right));
      }
      // Hit in the seat: the snap (or, dead, the slump) the round threw them into, while it lasts.
      const hit = seatHits.get(id);
      let react: SeatReaction | undefined;
      if (hit && st.car && hit.car === st.vid) {
        const t = debug.seatHitAge ?? (performance.now() - hit.at) / 1000;
        react = seatReaction(hit.push, !!st.dead, t, hit.car % 2 ? 1 : -1);
        if (!st.dead && t > HIT_REACTION_TIME) seatHits.delete(id);
      } else if (hit) seatHits.delete(id);
      seatAvatar(avatar, st.seat, m, st.steer, st.roof, st.dead, react);
      // Our own head is shrunk away at the table: the camera is in it.
      if (stool && id === playerId) setHeadShown(avatar, false);
      // So is it with the drive-by camera right behind it (#778), and back once the camera pulls out again.
      else if (id === playerId) setHeadShown(avatar, driveByCamK < 0.5 || !st.car);
      // Still dropping into the seat of a car they've just pulled the driver out of.
      const sitting = jackers.get(id);
      if (sitting !== undefined && sitting !== null) entryBlend.blend(avatar, sitting);
      // Then reaching out for the door and pulling it shut behind them.
      const jacked = st.car && sitting !== undefined ? jackClock.get(st.car.id) : null;
      if (jacked && st.car) {
        const f = styleIndexFor(st.car.id, st.car.police, profile.carStyles);
        const fl = fleets[fleets[f]!.loaded ? f : 0]!;
        pullDoorShut(avatar, m, fl.hinge, fl.style.door, jackClock.door(st.car.id) * DOOR_SWING, doorReach(jacked.u));
      }
      // The sidearm out of the window, over the hands on the wheel.
      if (id === playerId && rodReady()) weapons.rod(id, avatar, fishingView.rodPose(id, avatar.position.x, avatar.position.z, avatar.rotation.y, castFrom >= 0 ? Math.min(1, (localTick - castFrom) / (CAST_CHARGE_SECONDS * TICK_HZ)) : null));
      else if (id !== playerId && fishingView.has(id)) weapons.rod(id, avatar, fishingView.rodPose(id, avatar.position.x, avatar.position.z, avatar.rotation.y, null));
      else if (id === playerId) {
        const stance = { ready: false, seatSide: seatSideOf(st) };
        selfDriveByPose = drivingBy() ? 'aim' : selfSnap && readyAt(st, selfSnap) ? 'ready' : '';
        if (drivingBy()) weapons.driveBy(id, avatar, input.yaw, input.pitch, frameDt, driveByWeapon(selfSnap!.weapon, selfSnap!.owned ?? 0) ?? DRIVE_BY_WEAPON, !!selfSnap!.reloading, stance);
        // Holding a one-handed weapon in a car or boat: out over the sill, ready (#778).
        else if (selfSnap && readyAt(st, selfSnap)) weapons.driveBy(id, avatar, 0, 0, frameDt, selfSnap.weapon, !!selfSnap.reloading, { ...stance, ready: true });
        else weapons.remove(id);
      } else {
        const p = remotes.find((r) => r.id === id);
        const stance = { ready: false, seatSide: seatSideOf(st) };
        if (p?.driveBy !== undefined) weapons.driveBy(id, avatar, p.driveBy, p.aim ?? 0, frameDt, p.weapon, !!p.reloading, stance);
        else if (p && readyAt(st, p)) weapons.driveBy(id, avatar, 0, 0, frameDt, p.weapon, !!p.reloading, { ...stance, ready: true });
        else weapons.remove(id);
      }
    }
    // Fishing lines from each rod tip, now every rod (standing or seated) is posed for this frame.
    fishingView.update(frameDt, (id) => weapons.rodTip(id));
    for (const id of seatedLast) if (!seatings.has(id)) {
      const avatar = avatars.get(id);
      if (avatar) unseatAvatar(avatar);
    }
    seatedLast.clear();
    for (const id of seatings.keys()) seatedLast.add(id);
    helis = buffer.sampleHelis(estimatedTick - INTERP_DELAY_TICKS, TICK_DT);
    heliView.update(helis, frameDt, (id) => {
      // The searchlight finds a suspect on foot by their avatar, or in a car by the car.
      const body = avatars.get(id);
      if (body?.visible) return { x: body.position.x, y: body.position.y + 1, z: body.position.z };
      const car = id === playerId ? inside : (remotes.find((r) => r.id === id)?.vehicle || undefined);
      const pose = car ? carPoses.find((c) => c.id === car) : undefined;
      return pose ? { x: pose.x, y: pose.y + 1, z: pose.z } : null;
    }, camera);
    // A police helicopter shot down over the bay splashes in and sinks (the MH-6: about 7.5 m long).
    for (const h of helis) fx.ditch(h.id, h.x, h.y, h.z, h.yaw, 3.8, 1.1, !onLandOrWall(layout.lands, h.x, h.z), frameDt * debug.fxSpeed);
    // Rotor wash (and the F-35's downwash in the hover): dust off the ground, spray off the bay.
    for (const a of aircraftPoses) {
      const ground = groundUnder(a.x, a.y, a.z, a.id);
      const water = ground === WATER_LEVEL && !onLandOrWall(layout.lands, a.x, a.z);
      fx.wash(a.id, a.x, ground, a.z, aircraftSpec(a).rotorRadius || 5, AircraftView.washStrength(a, ground), water, frameDt);
    }
    const hostagesDown = (site: number): boolean => bankStates[site]?.hostages === 'down';
    for (const site of bankSites) {
      const keycard = bankStates[site.index]?.keycard ?? 0;
      if (keycard !== keycardSeen[site.index]) {
        if (keycard && !keycardSeen[site.index]) managerHandsOverUntil[site.index] = performance.now() / 1000 + HAND_OVER_HOLD;
        keycardSeen[site.index] = keycard;
      }
    }
    const managerHanding = (site: number): boolean => performance.now() / 1000 < managerHandsOverUntil[site]!;
    pedView.hoop = (id) => hoops.poseFor(id, estimatedTick - INTERP_DELAY_TICKS, playerId);
    pedView.volley = (id) => volley.motionFor(id, estimatedTick - INTERP_DELAY_TICKS);
    pedView.lift = (id, at) => hoops.dunkOffset(id, at, estimatedTick - INTERP_DELAY_TICKS, playerId);
    pedView.seconds = (estimatedTick - INTERP_DELAY_TICKS) * TICK_DT;
    // The bank's people are server pedestrians, drawn only while its interior is built (the walls hide them from the street);
    // the club's dancers and patrons likewise.
    const inBank = peds.filter((p) => {
      const who = bankPersonOf(p.id);
      return !who || !!bankViews.get(who.site.index)?.near;
    });
    const shown = clubInterior?.shown ? inBank : inBank.filter((p) => !inLucero(p.x, p.z));
    const bankDown = (id: number): boolean => {
      const who = bankPersonOf(id);
      return !!who && hostagesDown(who.site.index);
    };
    // Ephue Bank's protesters hold their placards up over their heads (until they cower).
    pedView.update(holdPeople ? [] : shown, camera, frameDt, viewTick, bankDown, (id, look) => (look !== undefined && protesterOf(look) >= 0 ? 'handsUp' : bankAct(id, hostagesDown, managerHanding)));
    // The dogs after their walkers, so each leash runs to the hand as it was just posed.
    debug.dogs = dogs;
    dogView.update(holdPeople ? [] : dogs, camera, frameDt, viewTick);
    // The dog sounds download once a dog comes close (or first makes a sound), not with the rest of the sounds.
    if (dogs.some((d) => Math.hypot(d.x - camera.position.x, d.z - camera.position.z) < DOG_SOUNDS_NEAR)) audio.wantDogs();
    for (const c of dogVoices.step(dogs, frameDt, camera.position.x, camera.position.z)) audio.dog(c, c.kind);
    // The basketball, once everyone is posed: in its holder's hands as the clips drew them (bouncing on the dribble),
    // or replaying the server's shot.
    const handBall = (id: number): HandBall | null => {
      const avatar = avatars.get(id);
      const loco = locomotion.get(id);
      if (avatar && loco) return loco.hasHoops ? handBallOf(avatar, loco.hoop, loco.dribbleTime) : null;
      const ped = pedView.drawnAs(id);
      return ped?.loco.hasHoops ? handBallOf(ped.root, ped.loco.hoop, ped.loco.dribbleTime) : null;
    };
    const ballAt = hoops.ballAt(estimatedTick - INTERP_DELAY_TICKS, playerId, poseOf, handBall, INTERP_DELAY_TICKS * TICK_DT);
    courtView.ball.visible = !!ballAt;
    if (ballAt) {
      courtView.ball.position.set(ballAt.x, ballAt.y, ballAt.z);
      courtView.ball.rotation.x = -ballAt.spin;
    }
    dismember?.settle(ragdolls, frameDt);
    dismember?.update(frameDt);
    ragdolls.sweep();
    heistBags.sync([...bankStates.flatMap((b) => b?.carriers ?? []), ...(smuggleView.state?.carriers ?? [])], (id) => {
      const avatar = avatars.get(id);
      return avatar?.visible ? avatar : undefined;
    });
    truckBags.sync(truckState?.carriers ?? [], (id) => {
      const avatar = avatars.get(id);
      return avatar?.visible ? avatar : undefined;
    });
    looseTruckBags.update(frameDt);
    flames(frameDt * debug.fxSpeed);
    collapseView?.update(frameDt * debug.fxSpeed);
    buildingFireView?.update(serverTick(), camera.position.x, camera.position.y, camera.position.z, frameDt * debug.fxSpeed);
    if (buildingFireView) sootView?.update(buildingFireView.lit, buildingFireView.burnt, serverTick(), sim.destruction.order.length);
    wallScars.update();
    fx.update(frameDt * debug.fxSpeed, camera, 0.35 + 0.65 * (1 - world.night), world.night);
    fx.shakeCamera(camera, frameDt);
    lamps.setNight(world.night);
    setCausticSun(world.night);
    kit?.setNight(world.night);
    glassView.setNight(world.night);
    estateHouses.setNight(world.night);
    palazzo?.setNight(world.night);
    lanternPark?.setNight(world.night);
    islaDressingView?.setNight(world.night);
    stripDressingView?.setNight(world.night);
    for (const s of skins) s.setNight(world.night);
    skyline.setNight(world.night);
    skyline.update(camera.position.x, camera.position.z);
    warshipProxy.setNight(world.night);
    aircraftView.setNight(world.night);
    marine.setNight(world.night);
    for (const view of bankViews.values()) view.setNight(world.night);
    baseView?.approach(camera.position.x, camera.position.z);
    airportView?.approach(camera.position.x, camera.position.z);
    airportView?.update(camera.position, sampled, frameDt);
    laddersView?.update(camera.position);
    approachStinger(camera.position.x, camera.position.z);
    bay?.setNight(world.night);
    bay?.update(camera);
    // Keep the bay out of the hulls afloat (a sinking one fills).
    bay?.setHulls(withBoatPose(boatPoses).filter((v) => (!v.wrecked || marine.afloatWreck(v.id)) && !(isSub(v) && subSubmerged(v))).flatMap((v) => marine.waterlines(v)), camera.position);
    causeway?.setNight(world.night);
    highway?.setNight(world.night);
    baseView?.setNight(world.night);
    airportView?.setNight(world.night);
    // The drawbridges' leaves where the prediction has them (the own car drives on them), the gates on game time.
    if (debug.openBridges) sim.setBridges(sim.bridgeStates.map(() => ({ phase: LeafPhase.Open, since: 0 })), 1000);
    causeway?.update(sim.bridgeStates, sim.bridgeTick, sim.physics.bridgeAngles);
    highway?.update(camera.position.x, camera.position.z);
    cays?.update(camera.position.x, camera.position.z, underwater.submerged, camera);
    seaOats?.update(camera);
    glades?.update(camera.position.x, camera.position.z, camera.far);
    marshPress?.update(withBoatPose(boatPoses), frameDt, camera.position);
    gladesFlora?.update(camera);
    islaDressingView?.update(camera);
    stripDressingView?.update(camera);
    gladePads?.update(camera);
    gladesWorks?.update(camera.position.x, camera.position.z, camera.far);
    northPointWorks?.update(camera.position.x, camera.position.z, camera.far);
    stripWorks?.update(camera.position.x, camera.position.z, camera.far);
    stripPools?.update(camera.position.x, camera.position.z);
    {
      // The Strip's ground and street lamps only near it (they'd cost ~120k triangles drawn from the city), and Cayo
      // Pilar's kerbs, paint, signals and lamps only near it (~125k from the spawn).
      const { x, z } = camera.position;
      const near = boxGap(x, z, { west: STRIP_X.bay, east: STRIP_X.sea, north: STRIP_NORTH, south: STRIP_SOUTH }) < STRIP_SHOW;
      const nearPilar = pilar && boxGap(x, z, CAYO_PILAR) < PILAR_SHOW;
      if (stripStreets) stripStreets.visible = near;
      if (pilarDetail) pilarDetail.visible = nearPilar;
      const mask = (near ? 1 << FAR_STRIP : 0) | (nearPilar ? 1 << FAR_PILAR : 0);
      lamps.limit(mask);
      props?.limitSignals(mask);
    }
    {
      // Real Miami's ground and bay bed: imported and built as the camera comes within MIAMI_RANGE of its land, freed
      // when it's MIAMI_RANGE_SLACK past that. Its blockout (streets, parks, buildings) only within MIAMI_ZONE_REACH.
      const d = miamiDistance(camera.position.x, camera.position.z, MIAMI_RANGE + MIAMI_RANGE_SLACK + 1);
      miamiWanted = d < MIAMI_RANGE || (miamiWanted && d < MIAMI_RANGE + MIAMI_RANGE_SLACK);
      if (miamiWanted && !miamiView && !miamiLoading && miamiMaterials) {
        miamiLoading = true;
        const materials = miamiMaterials;
        void import('./miami/miami-view')
          .then(({ MiamiView }) => {
            if (!miamiGone && miamiWanted && !miamiView) {
              // ?groundtest (or ?groundtest=6, its height in m): Miami drawn on a test hill (world/miami/ground-mesh.ts
              // miamiTestHill; the drawing only, not the physics).
              const hill = new URLSearchParams(location.search).get('groundtest');
              miamiView = new MiamiView(layout, materials, profile.skylineFill ? undefined : (sea) => skyline.addApron(sea), profile.tier !== 'low', hill === null ? undefined : Number(hill) || 2, (id) => assets.miamiTable(id));
              world.scene.add(miamiView.group);
            }
          })
          .catch((e: unknown) => console.warn('Miami view failed to load', e))
          .finally(() => {
            miamiLoading = false;
          });
      } else if (!miamiWanted && miamiView) dropMiamiView();
      // (Fetched from MIAMI_RANGE, well before the player can reach the zone, so its colliders are ready when they do.)
      const blockoutNear = d < MIAMI_RANGE || miamiPlayerNear;
      if (blockoutNear && !miamiBlockout && !miamiBlockoutLoading) {
        miamiBlockoutLoading = true;
        void import('./miami/miami-view')
          .then(({ loadMiamiBlockout }) => loadMiamiBlockout())
          .then((loaded) => {
            if (miamiGone) return;
            miamiBlockout = loaded;
            mapUi.addMiamiBlockout(loaded.data);
            miamiColliders = loaded.colliders;
          })
          .catch((e: unknown) => console.warn('Miami blockout failed to load', e))
          .finally(() => {
            miamiBlockoutLoading = false;
          });
      }
      if (miamiView && miamiBlockout && !miamiView.blockout && d < MIAMI_ZONE_REACH) {
        miamiView.attachBlockout(miamiBlockout.data, sim.destruction);
        // Its far proxy hides under water with the other far layers.
        if (miamiView.far) farLayers.add(miamiView.far.group);
        // The buildings cut into chunks are drawn chunk by chunk (miami-poly-view.ts), the ones cut already included.
        if (miamiView.poly) {
          destructionView.addSkin(miamiView.poly);
          for (const b of sim.destruction.polyBuilt()) miamiView.poly.wake(b);
        }
      }
      {
        // Miami's polygon buildings in the prediction (F6 #1574): while the room allows it and Miami is loaded (its
        // prediction zone held round the player, or its blockout drawn). Past that they are taken out again, what was
        // down kept aside in the simulation, so nothing of them is held from the rest of the map.
        const wanted = miamiDestruction === true && !!miamiBlockout && (miamiZoneHeld || !!miamiView?.blockout);
        if (wanted && !miamiPoly && !miamiPolyLoading) {
          miamiPolyLoading = true;
          const data = miamiBlockout!.data;
          void import('./miami/miami-view')
            .then(({ loadMiamiPoly }) => loadMiamiPoly(data))
            .then((source) => {
              if (!miamiGone) miamiPoly = source;
            })
            .catch((e: unknown) => console.warn('Miami polygon source failed to load', e))
            .finally(() => {
              miamiPolyLoading = false;
            });
        }
        if (wanted) {
          installMiamiPoly();
          // Old damage handed over at once (a few frames for a big backlog), live damage's slices nearest us first.
          polySession.catchUp(predictor?.state ?? null);
        } else dropMiamiPoly();
        // Buildings something cut here and didn't break go back to their prisms, as the server's zone sweeps its own.
        if (now - miamiPolySwept > 5000) {
          miamiPolySwept = now;
          polySession.sweep();
        }
      }
      miamiView?.setNight(world.night);
      miamiView?.update(camera);
    }
    gladesCamp?.frame(camera.position);
    gladesWorks?.setNight(world.night);
    northPointWorks?.setNight(world.night);
    stripWorks?.setNight(world.night);
    stripPools?.setNight(world.night);
    glades?.setNight(world.night);
    cays?.setNight(world.night);
    signs?.setNight(world.night);
    resortLights?.setNight(world.night);
    clubLucero.setNight(world.night);
    lanternCafe?.setNight(world.night);
    resortTower?.setNight(world.night);
    terrace.setNight(world.night);
    garden.setNight(world.night);
    garden.see(camera);
    forecourt.setNight(world.night);
    skydiveView.setNight(world.night);
    // The tower's glass mirrors the scene round it, captured from the tower: a few seconds into the session, on each new
    // in-game hour (so a noon capture never lights the glass at night), and again once the player has been near for a
    // while, when the cells round it have streamed in. Not inside, where it can't be seen, and only on High: six
    // extra scene renders are a hitch Low and Medium devices feel (they made the Medium soak a tenth slower), and there the
    // glass mirrors the sky's environment like the cars' paint does.
    if (resortTower && profile.tier === 'high' && !(predictor?.state && inCasinoRoom(predictor.state.x, predictor.state.z))) {
      const at = predictor?.state;
      const near = !!at && Math.hypot(at.x - RESORT_TOWER.x, at.z - RESORT_TOWER.z) < 450;
      if (!towerOutSince) towerOutSince = now;
      if (!near) {
        towerNearSince = 0;
        towerRecaptured = false;
      } else if (!towerNearSince) towerNearSince = now;
      if (near && !towerRecaptured && now - towerNearSince > 12000) {
        towerRecaptured = true;
        resortTower.invalidateReflection();
      }
      if (now - towerOutSince > 3000) {
        world.withoutShadowUpdate(() => resortTower!.stepReflection(renderer, world.pmrem, world.scene, hour, 256, now));
      }
    } else towerOutSince = 0;
    resortLights?.update(now / 1000);
    clubLucero.update(now / 1000);
    // Signals run on game time from the server tick, so every player sees the same phase.
    props?.update((buffer.latestTick + (now - lastSnapshotAt) / 1000 / TICK_DT) * TICK_DT);
    if (predictor?.state) casinoUi.frame(predictor.state.x, predictor.state.z, estimatedTick, predictor.state.y);
    if (predictor?.state) {
      const car = predictor.state.vehicle ? sim.vehicles.get(predictor.state.vehicle) : undefined;
      const bx = car?.x ?? predictor.state.x;
      const bz = car?.z ?? predictor.state.z;
      // The prompts follow the nearest branch, in its own frame.
      const nearest = nearestBankSite(bankSites, bx, bz);
      if (nearest && nearest !== bankSite) {
        bankSite = nearest;
        const s = bankStates[nearest.index];
        if (s) bankUi.update(s);
      }
      bankUi.frame(playerId, bx - bankSite.dx, bz - bankSite.dz, !car, estimatedTick);
      truckUi.frame(truckCar, car?.x ?? predictor.state.x, car?.z ?? predictor.state.z, !car, estimatedTick);
      marketUi.frame(predictor.state.x, predictor.state.z, !car);
      gearUi.frame(predictor.state.x, predictor.state.z, !car, selfSnap?.cash ?? 0);
      jetpackHud.update(selfSnap && selfSnap.health > 0 ? jetGauge(predictor.state, atJetPump(predictor.state)) : null);
      fishUi.frame(predictor.state.x, predictor.state.z, !car && !predictor.state.down);
      fishStall?.update(camera.position.x, camera.position.z);
      drunkUi.frame(predictor.state.x, predictor.state.z, !car && !predictor.state.down, !!selfSnap?.drinking, drunkShown, !!predictor.state.down && (selfSnap?.drunk ?? 0) >= 90);
      // One scoreboard at a time: the nearer court's.
      const me = predictor.state;
      const toVolley = Math.hypot(me.x - VOLLEY_COURT.x, me.z - VOLLEY_COURT.z);
      const volleyFirst = volley.isPlaying(playerId) || (!hoops.isPlaying(playerId) && toVolley < Math.hypot(me.x - COURT.x, me.z - COURT.z));
      hoops.frame(playerId, me.x, me.z, !car, now, !volleyFirst);
      volley.frame(playerId, me.x, me.y, me.z, !car, volleyFirst && toVolley < VOLLEY_WATCH_RADIUS, estimatedTick - INTERP_DELAY_TICKS, now);
      skateUi.frame(sim.rides, playerId, me, !car, now);
      // The touch buttons say what they do on the court and on a ride.
      const playing = hoops.isPlaying(playerId) || volley.isPlaying(playerId);
      const dive = divePromptLine.text ? (me.mode ? 'JUMP' : 'CLIMB') : '';
      // The ENTER button shows only with something to use in reach: a car to get into, or one of the prompts that ends in E.
      input.touch.usable = !car && !me.ride && (!!sim.boardableVehicle(me) || !!(estateUi.prompting || bankUi.prompting?.action || marketUi.prompting || gearUi.prompting || drunkUi.prompting || dockUi.prompting || spearUi.prompting || casinoUi.nearRoulette || casinoUi.seat >= 0 || dogLine.text || stashLine.text || fortGunLine.text || chuteLine.text || jumpLine.text || divePromptLine.text));
      input.touch.useLabel = me.ride ? 'OFF' : playing ? 'LEAVE' : hoops.prompting || volley.prompting ? 'PLAY' : skateUi.prompting ? 'RIDE' : dive;
      const charge = !car && selfSnap?.weapon === Weapon.C4 ? 'THROW' : !car && selfSnap?.weapon === Weapon.Mine ? 'LAY' : '';
      // On the basketball court: SHOOT and PASS with the ball, CALL for it off the ball, STEAL and BLOCK on defence.
      const hoopRole = me.ride ? null : hoops.role(playerId);
      const rodLabel = rodReady() ? (fishingPhase() === FishingPhase.Idle ? 'CAST' : 'REEL') : '';
      input.touch.fireLabel = rodLabel ? rodLabel : me.ride ? 'FLIP' : hoopRole === 'defence' ? 'STEAL' : hoopRole ? 'SHOOT' : volley.myServe(playerId) ? 'SERVE' : volley.isPlaying(playerId) ? 'HIT' : charge;
      input.touch.reloadLabel = hoopRole === 'ball' ? 'PASS' : hoopRole === 'offence' ? 'CALL' : !me.ride && volley.isPlaying(playerId) ? 'OVER' : '';
      input.touch.jumpLabel = hoopRole === 'defence' ? 'BLOCK' : '';
      estateUi.frame(playerId, predictor.state.x, predictor.state.z, !car, predictor.state.y);
      skydiveView.frame(predictor.state.x, predictor.state.y, predictor.state.z);
      skydiveUi.frame(estimatedTick);
      zombieUi.frame(estimatedTick);
      raceUi.frame(estimatedTick);
      zombieUi.shopFrame(predictor.state.x, predictor.state.z, !car && !predictor.state.down, selfSnap?.owned ?? 0, selfSnap?.weapon ?? 0);
      if (selfSnap) storeUi.frame(predictor.state.x, predictor.state.y, predictor.state.z, !car && !predictor.state.down, selfSnap.health, selfSnap.cash ?? 0, selfSnap.owned ?? 0);
    }
    frame.setNight(world.night);
    lamps.update(target);
    pointLights.update(camera, frameDt);
    diveView.update(camera.position);
    campView?.update(camera.position);
    fortView?.update(camera.position, frameDt);
    tunnelView?.update(camera.position);
    if (palazzo && palazzoEstate) {
      const range = interiorRange(PALAZZO_ROOMS, camera.position.x, camera.position.z);
      smallCull.setRange(palazzo.group, range);
      smallCull.setRange(palazzoSeats, range);
    }
    smallCull.update(camera);
    if (bay) bay.holdReflection = !loading.finished && framesSinceSnapshot === 0;
    if (bay && waterSight) {
      camera.updateMatrixWorld();
      bay.reflectionUnseen = !waterSight.update(camera, WATER_LEVEL, camera.far);
    }
    let spawnReady = false;
    if (loading.finished) render();
    else spawnReady = backgroundPipelines.drawReady(render);
    if (!connection.started) {
      loading.step('join');
      connection.connect();
    }
    if (!loading.finished && snapshotCount > 0) {
      // Playable once the view around us has its shaders: they compile in the background (async-pipelines.ts), and a
      // mesh without one isn't drawn yet, so the screen stays up until nothing is half-drawn. At most 30 s.
      if (framesSinceSnapshot++ === 0) {
        firstSnapshotAt = now;
        spawnDrawn();
        loading.note('Preparing shaders…');
        backgroundPipelines.reset();
      }
      const started = backgroundPipelines.started;
      loading.progress(started > 0 ? 1 - backgroundPipelines.pending / started : 1);
      // Reflections alternate frames. Require two consecutive complete draws so a skipped reflection frame alone
      // cannot uncover a partial view. Compiles only needed by an earlier view may finish in the background.
      completeSpawnFrames = spawnReady ? completeSpawnFrames + 1 : 0;
      if ((framesSinceSnapshot > 3 && completeSpawnFrames >= 2) || now - firstSnapshotAt > 30_000) loading.done();
    }
  }

  const onOrientation = (): void => void setTimeout(() => dispatchEvent(new Event('resize')), 200);
  const onResize = (): void => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  };
  addEventListener('orientationchange', onOrientation);
  addEventListener('resize', onResize);

  /** Frees everything the world loaded. Leaving a room runs it too, so the home screen comes back without a reload. */
  const teardown = (leave: boolean): void => {
    if (ended) return;
    ended = true;
    clearTimeout(reconnectTimer);
    removeEventListener('orientationchange', onOrientation);
    removeEventListener('resize', onResize);
    removeEventListener('pagehide', onPageHide);
    renderer.setAnimationLoop(null);
    // Closing the tab or leaving for the menu frees our slot at once; a page being discarded can still resume.
    connection.dispose(leave);
    badge.dispose();
    controlsScreen.dispose();
    photo.dispose();
    killUi.dispose();
    settings.dispose();
    friendsUi.dispose();
    renderer.domElement.remove();
    delete (window as unknown as { __game?: unknown }).__game;
    input.dispose();
    unmountTouch?.();
    unmountStats?.();
    aircraftPanel.dispose();
    hud.dispose();
    lockHud.dispose();
    bountyView.dispose();
    seatHud.dispose();
    renderer.domElement.removeEventListener('pointermove', onFeltMove);
    renderer.domElement.removeEventListener('pointerdown', onFeltDown);
    casinoUi.dispose();
    casinoRoom?.dispose();
    towerRoom?.dispose();
    for (const t of towerViews.values()) t.dispose();
    doors.dispose();
    estateUi.dispose();
    skydiveUi.dispose();
    skydiveView.dispose();
    stuntUi.dispose();
    stuntRamps.dispose();
    zombieUi.dispose();
    storeUi.dispose();
    raceUi.dispose();
    racesView.dispose();
    bankUi.dispose();
    heistBags.dispose();
    truckUi.dispose();
    truckView.dispose();
    truckBags.dispose();
    looseTruckBags.dispose();
    hoops.dispose();
    courtView.dispose();
    volley.dispose();
    volleyView.dispose();
    beachClubView.dispose();
    beachView.dispose();
    propsView.dispose();
    streetFurniture.dispose();
    seatsView.dispose();
    skateParkView.dispose();
    ridesView.dispose();
    skateUi.dispose();
    tracers.dispose();
    gunRounds.dispose();
    spears.dispose();
    rocketsView.dispose();
    throwablesView.dispose();
    mortarView.dispose();
    flaresView.dispose();
    smokeView.dispose();
    chargesView.dispose();
    dronesView.dispose();
    robotsView.dispose();
    droneHud.dispose();
    bags.dispose();
    fx.dispose();
    gore?.dispose();
    wounds?.dispose();
    dismember?.dispose();
    gibs?.dispose();
    for (const f of fleets) f.dispose();
    marine.dispose();
    underwater.dispose();
    reefs.dispose();
    shipwreck.dispose();
    seagrass.dispose();
    outcropLife.dispose();
    gardens.dispose();
    reefLife.dispose();
    seabedLife.dispose();
    morays.dispose();
    octos.dispose();
    groupers.dispose();
    seaRays.dispose();
    seaJellies.dispose();
    whaleShark.dispose();
    whales.dispose();
    whaleWatch.dispose();
    wetness.dispose();
    burns.dispose();
    policeLights.dispose();
    carLights.dispose();
    heliView.dispose();
    aircraftView.dispose();
    armorView.dispose();
    baggageDrops.dispose();
    boatLights.dispose();
    drivers.dispose();
    carGlass.dispose();
    boatCrewView.dispose();
    seaLife.dispose();
    reefFish.dispose();
    birds.dispose();
    waders.dispose();
    spearUi.dispose();
    fishingUi.dispose();
    fishingView.dispose();
    pedView.dispose();
    marchView.dispose();
    dogView.dispose();
    pickupsView.dispose();
    zombieShop.dispose();
    ragdolls.dispose();
    weapons.dispose();
    scubaView.dispose();
    scooterView.dispose();
    jetpackView.dispose();
    jetPose.clear();
    jetpackHud.dispose();
    chuteView.dispose();
    wingsuitView.dispose();
    jetWingView.dispose();
    gearUi.dispose();
    selectUi.dispose();
    input.onWeaponMenu = input.lookSink = null;
    input.onNumber = null;
    drunkUi.dispose();
    drinkView.dispose();
    fishUi.dispose();
    haulView.dispose();
    fishStall?.dispose();
    audio.dispose();
    for (const id of [...avatars.keys()]) removeAvatar(id);
    placeholder.dispose();
    for (const d of disposers) d();
    lamps.dispose();
    pointLights.dispose();
    destructionView.dispose();
    glassView.dispose();
    frame.dispose();
    sim.dispose();
    placeholderMaterial.dispose();
    void assets.dispose();
    world.scene.traverse(disposeObject);
    world.dispose();
    shaderBuilds.dispose();
    renderer.dispose();
  };
  const onPageHide = (event: PageTransitionEvent): void => {
    // Into the back-forward cache (iOS does this when switching tabs): keep the slot so coming back can resume.
    teardown(!event.persisted);
  };
  addEventListener('pagehide', onPageHide);

  return {
    leave: () => {
      clearRejoin();
      teardown(true);
    },
  };
}

/**
 * The page: the home screen, or straight into a room when the URL or this tab asks for one. `?play` quick-joins
 * (tests and links; `?play=zombies` into Zombie Survival), `?room=bay-2` joins that room, and a rejoin saved before a reload (a deploy, a drop) goes back.
 */
function boot(): void {
  const params = new URLSearchParams(location.search);
  // `?offline` only: keep game files on disk and fetch the rest of the world in the background. Every other
  // page removes the worker, so the default game never runs with one.
  const offline = setupOfflineCache();
  let session: WorldSession | null = null;
  let starting = false;
  /** `?at=list`'s panel of place links, gone once a world starts. */
  let hidePlaces: (() => void) | null = null;
  const enter = (room: string, mode: GameMode, resume?: string, at?: string): void => {
    if (starting || session) return;
    starting = true;
    hidePlaces?.();
    hidePlaces = null;
    prefetchTicket();
    hideHome?.();
    hideHome = null;
    void startWorld({
      room,
      mode,
      ...(resume ? { resume } : {}),
      ...(at ? { at } : {}),
      // The world has already torn itself down.
      onExit: (notice, next) => {
        session = null;
        starting = false;
        // Off to a friend's room: straight there, without the home screen in between.
        if (next) enter(next, modeOfRoomId(next));
        else home(notice);
      },
    }).then((s) => {
      session = s;
      starting = false;
      if (offline) void downloadWorld(offline).catch((error: unknown) => (offline.status = `failed: ${String(error)}`));
    }, (error: unknown) => {
      starting = false;
      console.error('world failed to start', error);
      home({ kind: 'error' });
    });
  };
  let hideHome: (() => void) | null = null;
  const home = (notice?: HomeNotice): void => {
    hideHome?.();
    hideHome = showHome({ onPlay: (room, mode) => enter(room, mode), ...(notice ? { notice } : {}) });
  };
  // A named room (a rejoin, ?room=) has its own mode, read from its id. `?military` quick-joins free roam and starts
  // at the military base.
  const playMode = params.get('play');
  const placeLink = params.get('at')?.trim().toLowerCase() ?? null;
  const rejoin = rejoinFor(takeRejoin(), params);
  // /preview: the lobby and its music for anyone, with no way into the game (a link to show friends).
  if (isPreviewPath(location.pathname)) hideHome = showHome({ preview: true, onPlay: () => {} });
  else if (rejoin) enter(rejoin.room, modeOfRoomId(rejoin.room), rejoin.resume);
  else if (params.has('room')) enter(params.get('room')!, modeOfRoomId(params.get('room')!));
  else if (params.has('military')) enter('', 'military');
  // ?at=<place> (or x,z[,yaw]) quick-joins free roam and starts there; ?at=list lists the places as links.
  else if (placeLink !== null && placeLink !== 'list') enter('', 'free', undefined, placeLink);
  else if (placeLink === 'list') {
    home();
    hidePlaces = showPlaceList();
  }
  else if (params.has('play')) enter('', isGameMode(playMode) ? playMode : 'free');
  else home();
}

// ?owner=<code> is stored on this device once; the address bar is then cleaned so the code is not left in history.
loadOwnerCode(location.search);
const cleaned = stripOwnerCodeFlag(location.href);
if (cleaned) {
  try {
    history.replaceState(null, '', cleaned);
  } catch {
    /* the page keeps its address */
  }
}

boot();

/** The flight readout for the aircraft we fly: height over what's under it, airspeed, and the jet's modes. */
/** A car's, boat's or other non-aircraft vehicle's top speed ahead (m/s), for the speedometer's dial. */
function topSpeedOf(v: VehicleState): number {
  if (isBoat(v)) return boatSpec(v).ahead;
  if (isTank(v)) return TANK_AHEAD;
  return carSpec(v).maxSpeed;
}

function flightView(v: VehicleState, altitude: number): FlightView {
  const speed = Math.hypot(v.speed, v.lateral, v.vy ?? 0);
  const jet = isJet(v);
  return {
    jet,
    altitude,
    speed,
    power: power(v),
    gun: !!aircraftGun(v),
    ...(v.flares !== undefined ? { flares: v.flares } : {}),
    ...(jet ? { nozzle: nozzle(v), hover: hoverSet(v), gearUp: gearUp(v), stall: airborne(v) && !hoverSet(v) && nozzle(v) < 0.5 && speed < STALL_SPEED } : {}),
  };
}
