import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float } from 'three/tsl';
import { framesDrawn } from './pedestrians-view';
import type { Hurry } from './deferred-builds';
import { AIM_HEIGHT, SIGHT_EYE_FORWARD, SIGHT_EYE_LIFT, SIGHT_EYE_RIGHT, TICK_DT, Weapon, WEAPONS } from '@game/shared';
import { batGeometry, rifleGeometry, SPEARGUN, speargunGeometry, swordGeometry } from './weapon-models';
import { speargunPose } from './speargun';
import { SHADOW_ONLY_LAYER } from './shadow-casters';
import { chargePose, READY, swingPose } from './swing';
import { c4Geometry, chargeMaterial, mineGeometry } from './charges-view';
import { remoteGeometry } from './drones-view';
import { releaseClone } from './release';
import { ThrowModels } from './throw-models';
import { THROW_WIND_TIME, throwHands } from './throw-pose';
import { ThrownKind } from '@game/shared';
import { MortarParts } from './mortar-model';
import { drawBlend, wornPose } from './draw-pose';

/**
 * Guns in the avatars' hands. Each avatar gets a gun root in its own frame (forward -Z, right +X,
 * up +Y), placed at a high-ready hold and pitched with the aim. The arms are posed onto the gun with
 * two-bone IK after the locomotion clips run, so the walk cycle keeps its legs and body while the
 * hands stay on the grip and handguard. Shots flash at the muzzle.
 *
 * The carbine is our existing Colt M4A1 model. The sidearm is authored here in code (we have no
 * pistol asset): a compact polymer-frame pistol of about 200 triangles, sized from a real one. The
 * rifle, bat and sword are authored in weapon-models.ts the same way.
 *
 * Melee weapons are held in both hands out in front of the chest; a swing turns the gun root
 * through the arc in swing.ts (with the upper body twisting into it), and the IK keeps the hands on
 * the handle, so the arms follow the weapon round.
 */

export const CARBINE_MODEL = 'low-poly-colt-m4a1';
/**
 * The holographic sight on the carbine's carry handle (a CC BY model, see CREDITS.md): bottom of the mount at y 0, the
 * window at the +Z (rear, eye) end, 10.5 cm long. Aiming down the carbine looks through it at a red ring and dot.
 */
export const CARBINE_SIGHT_MODEL = 'holo-sight';
/** Where the sight's mount sits on the carbine, in the gun root's frame (hold frame, -Z forward). */
const OPTIC_AT: Vec3 = [0.00185, 0.066, -0.36];
/** The window's centre in the sight's own frame (measured off the model), and how far in front of the glass the reticle floats (m). */
const OPTIC_GLASS: Vec3 = [-0.00185, 0.0506, 0.00725];
const RETICLE_LIFT = 0.002;
/** The reticle's quad edge (m): its ring spans about 3 degrees at the eye. */
const RETICLE_SIZE = 0.018;
/** The sight line down the carbine's optic: the window's centre in the gun root's frame (the reticle's centre). */
const OPTIC_SIGHT: Vec3 = [OPTIC_AT[0] + OPTIC_GLASS[0], OPTIC_AT[1] + OPTIC_GLASS[1], OPTIC_AT[2] + OPTIC_GLASS[2] + RETICLE_LIFT];
/**
 * The 12-gauge: a Remington 870 (CC BY, see CREDITS.md), barrel along -Z and centred on its bounds by the pipeline. Its
 * pump and action bars are their own node, so the pump slides back and forward on each rack.
 */
export const SHOTGUN_MODEL = 'shotgun-870';
/**
 * The rocket launcher: a low-poly RPG-7 (CC BY, see CREDITS.md), 1.33 m with its rocket loaded, warhead along -Z, centred on
 * its bounds. The warhead is its own mesh, and its nose fuse is cut from the part it shares (splitLauncher), so the
 * warhead can leave the tube on a launch and come back with the reload, and fly as the rocket.
 */
export const LAUNCHER_MODEL = 'rpg-launcher';
/**
 * The flamethrower: "Flame Thrower" by Pieter Ferreira (CC BY, see CREDITS.md), 1 m long, nozzle along -Z, the barrel's
 * axis at y 0.1 and the rear grip and fuel tank hanging under its back half.
 */
export const FLAMETHROWER_MODEL = 'flamethrower';
/**
 * The lock-on launcher: "FIM-92 Stinger (Low-Poly)" by GoldbergR (CC BY, see CREDITS.md), 1.52 m, the tube's mouth
 * along -Z. Its missile is its own set of meshes (names with "Missile"), cut out like the RPG's rocket so it can leave
 * the tube, come back with the reload, and fly. Loaded only in rooms with the military base, where it's found.
 */
export const STINGER_MODEL = 'military/fim-92-stinger';
/**
 * The sniper rifle: "Accuracy International Arctic Warfare (Low-Poly)" by GoldbergR (CC BY, see CREDITS.md), 1.17 m,
 * muzzle along -Z, centred on its bounds, colour-only materials. Its bolt (and firing pin) are their own meshes, so the
 * bolt can be worked after each shot (SNIPER_BOLT). Until it loads the rifle is the code-authored one (rifleGeometry).
 */
export const SNIPER_MODEL = 'sniper-rifle';
/** The SMG: "Low-Poly HK MP5" by TastyTony (CC BY, see CREDITS.md), 0.7 m, muzzle along -Z, centred on its bounds, colour-only materials. */
export const SMG_MODEL = 'smg-mp5';
/** The LMG: "Low-Poly M249 SAW" by TastyTony (CC BY, see CREDITS.md), 1.04 m, muzzle along -Z, centred on its bounds, colour-only materials. */
export const LMG_MODEL = 'lmg-m249';
/** Where the SMG and LMG sit in the gun root: the butt at the shoulder and the bore on the root's axis (measured off the models). */
const SMG_OFFSET = new THREE.Matrix4().makeTranslation(0, -0.1, -0.33);
const LMG_OFFSET = new THREE.Matrix4().makeTranslation(0, -0.04, -0.47);
/** How much of the sky's light (indirect: ambient and reflections) the SMG and LMG keep; see setFlatGun. */
const FLAT_GUN_SKY = 0.4;
/**
 * The middle of the LMG's rear peep sight, in the gun root's frame: measured off the model, where the peep's ring is
 * centred on x -0.0035, y 0.111 at z 0.249 (its front post, at z -0.30, shows its tip in the middle of the ring from there).
 */
const LMG_PEEP: Vec3 = [-0.0035, 0.111 - 0.04, 0.249 - 0.47];
/** The sniper model's bolt meshes: the bolt body and handle ("Bolt 1", "Bolt 2") and the firing pin. */
const SNIPER_BOLT_PART = /Bolt|Firing Pin/;
/** The Stinger model's missile meshes, and where the missile's middle sits along the bore (z, model frame). */
const STINGER_MISSILE = /Missile/;
export const STINGER_MISSILE_TAIL = 0.704;
/** The launcher model's warhead mesh, and the shared mesh its nose fuse is part of (vertices ahead of FUSE_Z). */
const WARHEAD_MESH = 'Cylinder027_0';
const FUSE_MESH = 'Cylinder001_0';
const FUSE_Z = -0.55;

type Vec3 = [number, number, number];

/** Where things sit in the avatar's frame for one weapon. Points are metres. */
export interface Hold {
  /** Pivot the gun pitches about (near the right shoulder). */
  pivot: [number, number, number];
  /** Right hand on the grip, left hand on the support point, the muzzle, in the gun root's frame (before pitch, relative to pivot). */
  right: [number, number, number];
  left: [number, number, number];
  muzzle: [number, number, number];
  /**
   * How each hand turns onto the gun, in the gun root's frame: the way the fingers point, and the
   * side the thumb is on. Right hand first, then left.
   */
  grip: [Vec3, Vec3, Vec3, Vec3];
  /** How big the muzzle flash is. */
  flash: number;
  /** How far each finger joint closes round the gun (radians per joint), right then left. */
  curl: [number, number];
  /**
   * Guns you aim down: a point on the line of sight at the rear sight (the aperture or notch, or a scope's eyepiece), in
   * the gun root's frame as this hold places the gun, and how far behind it the eye sits. Aiming down the sights moves
   * the gun so that line runs straight out from the eye (SIGHT_EYE_*) along the aim.
   */
  sight?: { at: Vec3; relief: number };
  /**
   * Long guns: how far the chest turns toward the gun standing (rad about the body's up axis, the support shoulder
   * forward), as a rifleman blades his stance. It brings the support hand to the handguard with the elbow bent under it
   * instead of the arm locked straight and short of it. The gun stays in the shooting shoulder and on the aim.
   */
  blade?: number;
}

/** Where the handle sits ahead of the melee pivot: halfway between the hands. */
const MELEE_GRIP = -0.13;

function MELEE_HOLD(tip: number): Hold {
  return { pivot: [0.04, 1.22, -0.02], right: [0, 0, MELEE_GRIP - 0.08], left: [0, 0, MELEE_GRIP + 0.04], muzzle: [0, 0, MELEE_GRIP + tip], grip: [[-0.25, -1, 0], [0, 0.3, -1], [0.25, -1, 0], [0, 0.3, -1]], curl: [1.15, 1.15], flash: 0 };
}

/**
 * The launcher in the hold: the tube's axis (y 0.026 in the model) LAUNCHER_AXIS over the pivot, and the heat guard's
 * middle (z 0.2) over the shoulder.
 */
const LAUNCHER_AXIS = 0.07;
/**
 * The flamethrower's rear grip (the model's raked grip behind the fuel bottle, z 0.26 to 0.42) and the left hand's
 * place under its barrel, in the hold (the model sits FLAMER_OFFSET in).
 */
const FLAME_RIGHT: Vec3 = [0, -0.11, -0.09];
/**
 * The Stinger in the hold, as the real one is carried: turned about so the gripstock, sight and IFF box (the model's +Z end)
 * are at the FRONT, STINGER_FRONT ahead of the shoulder, out by the hands, and the long tube lies on the shoulder and runs
 * back past the head. The missile leaves the front end, by the box; the backblast leaves the rear end, STINGER_LENGTH behind.
 * The tube's axis (x 0.013, y -0.0225 in the model) is on the RPG's line over the shoulder. The pistol grip (model z 0.31,
 * y -0.14) is then 0.2 m ahead of the shoulder, under the box.
 */
const STINGER_FRONT = -0.65;
export const STINGER_LENGTH = 1.52;
const FLAME_LEFT: Vec3 = [-0.01, -0.075, -0.52];
/** The carried mortar's tube axis over the pivot, and how far its breech end sits behind the shoulder (m). */
const MORTAR_AXIS = 0.06;
const MORTAR_BACK = 0.32;
/** The carried mortar's slope (rad, muzzle up): it doesn't follow the aim, which picks its range. */
const MORTAR_CARRY_PITCH = 0.12;

/** The remote in the hands: its middle at REMOTE_AT, the grips under the fingers either side. */
const REMOTE_HOLD: Hold = { pivot: [0.16, 1.2, 0.02], right: [0.0, -0.03, -0.3], left: [-0.17, -0.03, -0.3], muzzle: [-0.085, 0, -0.32], grip: [[-0.6, -0.2, -0.75], [0, 1, 0], [0.6, -0.2, -0.75], [0, 1, 0]], curl: [1.1, 1.1], flash: 0 };
/** How far the remote is tipped toward the pilot (rad): they look down at the screen on it. */
const REMOTE_TILT = 0.35;

/**
 * How far each long gun blades the stance (Hold.blade): enough that the support hand reaches its handguard with the
 * elbow bent, more for the long sniper and LMG, whose handguards are far out.
 */
const BLADE_CARBINE = 0.35;
const BLADE_SMG = 0.3;
const BLADE_SHOTGUN = 0.45;
const BLADE_SNIPER = 0.7;
const BLADE_LMG = 0.75;

export const HOLDS: readonly Hold[] = [
  // Carbine: stock in the right shoulder pocket, barrel level, left hand forward on the handguard.
  // Right hand on the pistol grip, palm left, fingers forward and down; left hand under the handguard, palm up.
  // Its sight is the holographic sight on the carry handle (the iron sights, a rear aperture at z -0.307 and a front post
  // at z -0.685 about 66 mm over the bore, sit below its window): the eye looks through the window at the reticle.
  { pivot: [0.13, 1.4, 0.02], right: [0, -0.06, -0.28], left: [-0.01, -0.02, -0.46], muzzle: [0, 0.0, -0.86], grip: [[-0.25, -0.55, -0.8], [0, 1, 0], [0.35, 0.1, -0.93], [-0.6, 0.8, 0]], curl: [0.95, 0.75], flash: 0.22, sight: { at: OPTIC_SIGHT, relief: 0.3 }, blade: BLADE_CARBINE },
  // Sidearm: both hands together, arms out in front of the chest.
  // The wrists sit behind and either side of the grip; the left hand wraps over the right's fingers.
  // Down the sights the arms push it out to about 28 cm from the eye (as far as the arms reach), the tops of the notch and the front post level.
  { pivot: [0.13, 1.4, 0.02], right: [-0.08, -0.12, -0.38], left: [-0.15, -0.14, -0.38], muzzle: [-0.11, -0.04, -0.62], grip: [[-0.35, -0.35, -0.87], [0, 1, 0], [0.45, -0.3, -0.84], [0, 0.9, -0.3]], curl: [0.95, 0.85], flash: 0.12, sight: { at: [-0.11, -0.041, -0.418], relief: 0.28 } },
  // Sniper rifle: shouldered like the carbine (the butt pad at the shoulder, SNIPER_OFFSET), the right hand on the
  // thumbhole stock's pistol grip behind the trigger and the left out under the forend. Through the scope: the eye 9 cm
  // behind its eyepiece (the rear glass, measured off the model), on the tube's axis 62 mm over the bore. The right
  // hand leaves the grip to work the bolt after each shot (SNIPER_BOLT).
  { pivot: [0.13, 1.4, 0.02], right: [0, -0.085, -0.255], left: [-0.01, -0.065, -0.6], muzzle: [0, 0, -1.107], grip: [[-0.25, -0.55, -0.8], [0, 1, 0], [0.35, 0.1, -0.93], [-0.6, 0.8, 0]], curl: [0.95, 0.75], flash: 0.3, sight: { at: [0, 0.062, -0.2575], relief: 0.09 }, blade: BLADE_SNIPER },
  // Bat and sword: both hands on the handle, the left nearest the knob, fingers wrapped under it and thumbs along it.
  MELEE_HOLD(-0.75),
  MELEE_HOLD(-0.93),
  // Fists hold nothing (pose() returns before using this).
  MELEE_HOLD(-0.75),
  // Shotgun: shouldered like the carbine, the right hand on the wrist of the stock, the left wrapped under the pump
  // (it rides the pump back and forward on each rack: SHOTGUN_RACK).
  // Down the sights (measured off the model): the eye looks along the flat top of the receiver, which ends at z -0.28
  // about 5 mm over the bore, to the bead on the muzzle (its top 10.5 mm over the bore), the bead sitting on the receiver.
  { pivot: [0.13, 1.4, 0.02], right: [0, -0.07, -0.25], left: [-0.005, -0.06, -0.52], muzzle: [0, 0, -0.91], grip: [[-0.25, -0.55, -0.8], [0, 1, 0], [0.35, 0.1, -0.93], [-0.6, 0.8, 0]], curl: [0.95, 0.8], flash: 0.34, sight: { at: [0, 0.0105, -0.28], relief: 0.18 }, blade: BLADE_SHOTGUN },
  // Rocket launcher: the tube on top of the right shoulder (its wooden heat guard on the shoulder), the right hand on
  // the trigger grip by the cheek and the left on the forward grip, both wrapped round from the side. The muzzle is
  // the front of the tube, where the rocket leaves.
  { pivot: [0.15, 1.42, 0.03], right: [0, 0.02, -0.13], left: [-0.045, -0.035, -0.29], muzzle: [0, LAUNCHER_AXIS, -0.49], grip: [[-0.25, -0.55, -0.8], [0, 1, 0], [0.7, -0.2, -0.65], [0, 1, 0]], curl: [0.95, 0.95], flash: 0.3 },
  // Flamethrower: carried low at the hip, the butt under the right arm, the right hand on the rear grip and the left
  // forward on the barrel. The muzzle is the nozzle, where the fire comes out (no flash: the flame is fx.flame's).
  { pivot: [0.16, 1.22, 0.02], right: FLAME_RIGHT, left: FLAME_LEFT, muzzle: [0, 0, -0.9], grip: [[-0.25, -0.55, -0.8], [0, 1, 0], [0.35, 0.1, -0.93], [-0.6, 0.8, 0]], curl: [0.95, 0.85], flash: 0 },
  // Stinger: the tube on the right shoulder and back past the head, the box at the front. The right hand on the gripstock's
  // pistol grip under the box and the left forward, supporting the box. The muzzle is the front end, where the missile leaves.
  { pivot: [0.15, 1.42, 0.03], right: [0, -0.04, STINGER_FRONT + 0.45], left: [-0.03, LAUNCHER_AXIS - 0.075, STINGER_FRONT + 0.17], muzzle: [0, LAUNCHER_AXIS, STINGER_FRONT], grip: [[-0.25, -0.55, -0.8], [0, 1, 0], [0.7, -0.2, -0.65], [0, 1, 0]], curl: [0.95, 0.95], flash: 0.3 },
  // Mortar, carried: the tube over the right shoulder, the baseplate behind it, the right hand under the tube by the
  // shoulder and the left forward round the folded bipod. Fired, it's laid on the ground instead (AimDown.laid).
  { pivot: [0.15, 1.42, 0.03], right: [0, MORTAR_AXIS - 0.05, -0.08], left: [-0.03, MORTAR_AXIS - 0.05, -0.36], muzzle: [0, MORTAR_AXIS, MORTAR_BACK - 0.95], grip: [[-0.25, -0.55, -0.8], [0, 1, 0], [0.7, -0.2, -0.65], [0, 1, 0]], curl: [1.1, 1.1], flash: 0 },
  // C4: the brick held in front of the chest in both hands, the right on its near end and the left on the far end,
  // fingers round its sides. Thrown underarm from there (chargePose).
  { pivot: [0.16, 1.24, 0.02], right: [0.0, -0.02, -0.3], left: [-0.17, -0.02, -0.3], muzzle: [-0.085, 0, -0.32], grip: [[-0.6, -0.2, -0.75], [0, 1, 0], [0.6, -0.2, -0.75], [0, 1, 0]], curl: [1.1, 1.1], flash: 0 },
  // Landmine: the disc held flat in front of the waist in both hands, one on either side of its rim.
  { pivot: [0.16, 1.2, 0.02], right: [0.03, -0.06, -0.33], left: [-0.31, -0.06, -0.33], muzzle: [-0.14, 0, -0.36], grip: [[-0.85, -0.3, -0.4], [0, 1, 0], [0.85, -0.3, -0.4], [0, 1, 0]], curl: [1.0, 1.0], flash: 0 },
  // Grenade and Molotov: thrown from the hand (throwPose), not held in a hold.
  MELEE_HOLD(-0.75),
  MELEE_HOLD(-0.75),
  // A drone's remote (both kinds): held level in front of the chest in both hands, thumbs on the sticks, the phone on
  // top tipped back toward the eyes (REMOTE_TILT).
  REMOTE_HOLD,
  REMOTE_HOLD,
  // The robot dog's remote, held like the drones'.
  REMOTE_HOLD,
  // SMG: shouldered like the carbine but shorter, the left hand under the handguard. Down the sights: the rear drum to
  // the hooded front post, about 50 mm over the bore.
  { pivot: [0.13, 1.4, 0.02], right: [0, -0.07, -0.22], left: [-0.01, -0.05, -0.42], muzzle: [0, 0, -0.68], grip: [[-0.25, -0.55, -0.8], [0, 1, 0], [0.35, 0.1, -0.93], [-0.6, 0.8, 0]], curl: [0.95, 0.75], flash: 0.16, sight: { at: [0, 0.05, -0.17], relief: 0.2 }, blade: BLADE_SMG },
  // LMG: shouldered, the right hand on the pistol grip and the left forward on the handguard over the box. Down the
  // sights: the peep in the rear sight's leaf on the back of the feed cover (LMG_PEEP) to the front post, whose tip
  // sits in the middle of the peep, the cheek on the stock behind it.
  { pivot: [0.13, 1.4, 0.02], right: [0, -0.06, -0.3], left: [-0.01, -0.04, -0.62], muzzle: [0, 0, -1.0], grip: [[-0.25, -0.55, -0.8], [0, 1, 0], [0.35, 0.1, -0.93], [-0.6, 0.8, 0]], curl: [0.95, 0.75], flash: 0.26, sight: { at: LMG_PEEP, relief: 0.24 }, blade: BLADE_LMG },
];

/** A throw's arms pivot from the right shoulder, like a gun's. */
const THROW_PIVOT: Vec3 = [0.13, 1.4, 0.02];
/** From the wrist (where the IK puts the hand) into the palm, where the grenade or bottle sits. */
const THROW_PALM: Vec3 = [-0.02, -0.03, -0.065];
/** The right hand's fingers forward and down round the ball, the thumb up; the left hand open, fingers ahead. */
const THROW_GRIP: [Vec3, Vec3, Vec3, Vec3] = [[-0.2, -0.5, -0.85], [0, 1, 0], [0.1, 0.2, -1], [0, 1, 0]];
/** Most the chest turns into a throw (rad). */
const THROW_TWIST = 0.45;
/** The C4 brick between the hands (its middle at the muzzle point, its base under the fingers), and the mine likewise. */
const C4_AT: [number, number, number] = [-0.085, -0.045, -0.3];
const MINE_AT: [number, number, number] = [-0.14, -0.1, -0.33];
const REMOTE_AT: [number, number, number] = [-0.085, -0.02, -0.3];

/**
 * A plain copy of a mesh's geometry for merging: unindexed, float positions and normals (whatever the asset pipeline
 * quantised them to), and `color` on every vertex. Texture coordinates are dropped (the sniper's materials are flat colours).
 */
export function flatGeometry(source: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const src = source.index ? source.toNonIndexed() : source;
  const pos = src.getAttribute('position');
  const nor = src.getAttribute('normal');
  const n = pos.count;
  const p = new Float32Array(n * 3);
  const q = new Float32Array(n * 3);
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    p[i * 3] = pos.getX(i);
    p[i * 3 + 1] = pos.getY(i);
    p[i * 3 + 2] = pos.getZ(i);
    if (nor) {
      q[i * 3] = nor.getX(i);
      q[i * 3 + 1] = nor.getY(i);
      q[i * 3 + 2] = nor.getZ(i);
    }
    c[i * 3] = color.r;
    c[i * 3 + 1] = color.g;
    c[i * 3 + 2] = color.b;
  }
  if (src !== source) src.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(p, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(q, 3));
  out.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (!nor) out.computeVertexNormals();
  return out;
}

/** Where the pistol sits in the standing two-handed hold: in the right palm (left of the wrist, ahead of it, its top above it). */
const PISTOL_AT: [number, number, number] = [HOLDS[1]!.right[0] - 0.03, HOLDS[1]!.right[1] + 0.05, HOLDS[1]!.right[2] - 0.05];

/**
 * Where each gun's model sits in the gun root in its usual hold (the carbine and rifle at the root itself), by weapon id;
 * weapons left out are placed by their own code. A gun you aim down needs one here, or its model stays put while the
 * hold comes up to the eye. Keyed by id, not listed in order: a list once lost its place when the mortar was added,
 * and every weapon after it took its neighbour's spot (the LMG none at all).
 */
const GUN_AT_BY_WEAPON: Partial<Record<number, Vec3>> = {
  [Weapon.Carbine]: [0, 0, 0],
  [Weapon.Sidearm]: PISTOL_AT,
  [Weapon.Rifle]: [0, 0, 0],
  [Weapon.Shotgun]: [0, 0, 0],
  [Weapon.C4]: C4_AT,
  [Weapon.Mine]: MINE_AT,
  [Weapon.CameraDrone]: REMOTE_AT,
  [Weapon.BombDrone]: REMOTE_AT,
  [Weapon.RobotDog]: REMOTE_AT,
  [Weapon.Smg]: [0, 0, 0],
  [Weapon.Lmg]: [0, 0, 0],
};
export const GUN_AT: readonly (Vec3 | null)[] = WEAPONS.map((_, i) => GUN_AT_BY_WEAPON[i] ?? null);

/** Seconds to bring the gun up to the eye (or back down): quick, as a trained shooter does. */
export const ADS_TIME = 0.18;

/** From the head bone (the base of the skull) up to the middle of the head, for its shadow stand-in. */
const HEAD_SHADOW_LIFT = 0.1;

/** How far the support hand's finger joints close aiming down the sights (rad per joint). */
const ADS_SUPPORT_CURL = 1.35;

/** Where the eye sits while aiming down the sights, in the body's frame, for a stance's aim height. */
export function sightEye(aimHeight: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(SIGHT_EYE_RIGHT, aimHeight + SIGHT_EYE_LIFT, -SIGHT_EYE_FORWARD);
}

/**
 * The hold aiming down the sights, `k` of the way there (0 the usual hold, 1 fully up): the gun root pivots at the eye
 * and everything in it shifts so the sight line runs out along the root's -Z from `relief` ahead of the eye. Writes
 * `out` (and returns the shift applied to the gun's model), so a frame allocates nothing.
 */
export function aimedHold(hold: Hold, k: number, eye: THREE.Vector3, out: Hold, shift = new THREE.Vector3()): THREE.Vector3 {
  const sight = hold.sight!;
  shift.set(-sight.at[0], -sight.at[1], -sight.relief - sight.at[2]).multiplyScalar(k);
  const lerp = (a: number, b: number): number => a + (b - a) * k;
  out.pivot = [lerp(hold.pivot[0], eye.x), lerp(hold.pivot[1], eye.y), lerp(hold.pivot[2], eye.z)];
  const move = (v: readonly number[]): [number, number, number] => [v[0]! + shift.x, v[1]! + shift.y, v[2]! + shift.z];
  out.right = move(hold.right);
  out.left = move(hold.left);
  out.muzzle = move(hold.muzzle);
  out.grip = hold.grip;
  // The support hand closes round the handguard as it's pulled in tight (seen from the eye, open fingers splay).
  out.curl = [hold.curl[0], hold.curl[1] + (ADS_SUPPORT_CURL - hold.curl[1]) * Math.max(0, k)];
  out.flash = hold.flash;
  return shift;
}

/**
 * Out of a car window: the sidearm one-handed at arm's length along the aim from the shoulder (the pivot, placed on
 * the shoulder each frame), the other hand staying on the wheel. Aiming to the driver's side it's the left hand out of
 * the driver's window, as a real drive-by goes; to the other side the right hand across the cabin. Same grip and curl
 * as the two-handed hold, mirrored for the left hand.
 */
export const DRIVE_BY_HOLD: Hold = { ...HOLDS[1]!, pivot: [0, 0, 0], right: [0, -0.03, -0.6], left: [0, -0.03, -0.6], muzzle: [-0.03, 0.05, -0.84] };
const mirror = (v: readonly number[]): [number, number, number] => [-v[0]!, v[1]!, v[2]!];
const DRIVE_BY_LEFT: Hold = { ...DRIVE_BY_HOLD, muzzle: mirror(DRIVE_BY_HOLD.muzzle), grip: [DRIVE_BY_HOLD.grip[0], DRIVE_BY_HOLD.grip[1], mirror(DRIVE_BY_HOLD.grip[0]), mirror(DRIVE_BY_HOLD.grip[1])], curl: [DRIVE_BY_HOLD.curl[0], DRIVE_BY_HOLD.curl[0]] };
/** The pistol in the right palm, or mirrored into the left. */
const DRIVE_BY_PISTOL: [number, number, number] = [DRIVE_BY_HOLD.right[0] - 0.03, DRIVE_BY_HOLD.right[1] + 0.05, DRIVE_BY_HOLD.right[2] - 0.05];
const DRIVE_BY_PISTOL_LEFT = mirror(DRIVE_BY_PISTOL);
/** The hand a driver shoots with for an aim `turn` rad from the bonnet (+ to the left): the left out of their own window. */
export const driveByHand = (turn: number): 1 | -1 => (turn > 0 ? -1 : 1);
/** How far out the hand is along the aim in DRIVE_BY_HOLD (m from the shoulder). */
const DRIVE_BY_ARM = -DRIVE_BY_HOLD.right[2];
/** The most of the arm's own length (shoulder to wrist) the hand reaches out to: nearly straight, never locked. */
const DRIVE_BY_FULL_STRETCH = 0.96;
/** How far over the shoulder an aimed window gun is raised, toward the eye line (m, the avatar's frame). */
const DRIVE_BY_EYE_LINE = 0.14;

/**
 * How a seated shooter holds the window weapon (#778): aiming (along the aim) or ready (out over their own sill, low),
 * and which side of the vehicle their seat is on (1 the right, -1 the left), so ready goes out of their own window.
 */
export interface DriveByStance {
  ready: boolean;
  seatSide: 1 | -1;
}
export const DRIVE_BY_AIMING: DriveByStance = { ready: false, seatSide: -1 };

/** The ready stance's direction in the avatar's frame (-Z ahead, +X right): out to the seat's side, down and a little forward. */
export function driveByReadyDir(seatSide: 1 | -1): [number, number, number] {
  const x = seatSide * 0.85;
  const y = -0.06;
  const z = -0.5;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

/**
 * Hand distance from the shoulder (m) along the aim: full stretch out of their own window, elbow bent forward, back or
 * across the cabin (the gun stays inside the glass it shoots through), and shorter again held ready on the sill.
 */
export function driveByReach(turn: number, stance: DriveByStance): number {
  // Far enough out that the hand and gun clear the door's sill, the forearm resting on it.
  if (stance.ready) return 0.58;
  // + turn is to the left; a left-hand seat's own window is that way.
  const own = turn > 0 === (stance.seatSide === -1);
  const out = Math.abs(Math.sin(turn));
  return own ? 0.45 + 0.15 * out : 0.42;
}

/** Share of the aim's turn from the bonnet the seated chest twists with (the arm does the rest), and the most it twists (rad). */
export const DRIVE_BY_TWIST = 0.55;
export const DRIVE_BY_TWIST_MAX = 0.9;
/** Held ready the chest turns less toward the window: the arm hangs out of it. */
const DRIVE_BY_READY_TWIST = 0.25;

const LAUNCHER_OFFSET = new THREE.Matrix4().makeTranslation(0, LAUNCHER_AXIS - 0.026, -0.2);
/** The model turned about its tube's axis (its +Z end to the front), the tube's middle STINGER_LENGTH / 2 behind the front end. */
const STINGER_OFFSET = new THREE.Matrix4().makeTranslation(0, LAUNCHER_AXIS, STINGER_FRONT + STINGER_LENGTH / 2)
  .multiply(new THREE.Matrix4().makeRotationY(Math.PI))
  .multiply(new THREE.Matrix4().makeTranslation(-0.013, 0.0225, 0));
/** The missile in the tube points its nose at the front end: turned about its own middle (z 0.079) and the tube's axis. */
const STINGER_MISSILE_TURN = new THREE.Matrix4().makeTranslation(0.026, 0, 0.158).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
/**
 * The sniper model into the hold. Its bounds are centred, so (measured off the model) the bore sits 9 mm up and 7 mm
 * left of the origin and the butt pad 0.5835 m back: the bore comes onto the root's -Z and the pad to z +0.06.
 */
const SNIPER_OFFSET = new THREE.Matrix4().makeTranslation(0.007, -0.009, -0.5235);
/** The bore's axis in the sniper model's own frame (y, x), which the bolt turns about. */
const SNIPER_BORE_Y = 0.009;
const SNIPER_BORE_X = -0.007;
/**
 * Working the bolt after a sniper shot, in seconds from the shot: the handle turns up `lift` rad from `up` to
 * `upEnd`, draws back `stroke` m by `back`, runs home by `home` and turns down by `end`. The right hand leaves the grip
 * for the handle at `reach` and is back on the grip at `done`. All inside the gun's 1.5 s between shots.
 */
export const SNIPER_BOLT = { reach: 0.32, up: 0.42, upEnd: 0.52, back: 0.68, home: 0.9, end: 1.04, done: 1.2, lift: 1.05, stroke: 0.095 } as const;
/** Where the bolt is `t` s after a shot: how far it has turned up (rad) and drawn back (m), and how much of the way the hand is on it (0..1). */
export function boltPose(t: number): { turn: number; back: number; hand: number } {
  const b = SNIPER_BOLT;
  const ease = (k: number): number => {
    const c = Math.max(0, Math.min(1, k));
    return c * c * (3 - 2 * c);
  };
  if (t <= b.reach || t >= b.done) return { turn: 0, back: 0, hand: 0 };
  const hand = t < b.up ? ease((t - b.reach) / (b.up - b.reach)) : t > b.end ? 1 - ease((t - b.end) / (b.done - b.end)) : 1;
  let turn = 0;
  let back = 0;
  if (t > b.up && t < b.end) {
    turn = t < b.upEnd ? ease((t - b.up) / (b.upEnd - b.up)) : t < b.home ? 1 : 1 - ease((t - b.home) / (b.end - b.home));
    back = t < b.upEnd ? 0 : t < b.back ? ease((t - b.upEnd) / (b.back - b.upEnd)) : t < b.home ? 1 - ease((t - b.back) / (b.home - b.back)) : 0;
  }
  return { turn: turn * b.lift, back: back * b.stroke, hand };
}
/** The bolt handle's knob in the hold (measured off the model, the bolt home and turned down): where the right hand takes it. */
const SNIPER_KNOB: Vec3 = [0.06, -0.015, -0.3];
/** The flamethrower model's barrel axis on the root's -Z, its butt 0.1 m behind the pivot. */
const FLAMER_OFFSET = new THREE.Matrix4().makeTranslation(0, -0.1, -0.4);

/** Offset that puts the carbine model (barrel along +X, muzzle at x = 0) into the hold: muzzle forward, stock at the pivot. */
const CARBINE_OFFSET = new THREE.Matrix4().compose(new THREE.Vector3(0, 0.0, -0.86), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), new THREE.Vector3(1, 1, 1));

/**
 * Offset that puts the shotgun model into the hold: its bounds are centred on the origin (0.97 m long, an 18.5-inch
 * barrel), so the butt pad comes back to the shoulder (z +0.06) and the bore line, near the top of the model, to the
 * hold's y 0.
 */
const SHOTGUN_OFFSET = new THREE.Matrix4().makeTranslation(0, -0.075, -0.425);
/** The shotgun model's pump and action bars, which slide on a rack. */
const SHOTGUN_ACTION = 'action_low_remington_0';
/** The model's own scale under the hold (the action's position is in the model's frame). */
const SHOTGUN_SCALE = 1;
/** A rack after each shot: the pump starts back `start` s after the shot, is fully back (`stroke` m) at `back`, home at `end`. */
export const SHOTGUN_RACK = { start: 0.14, back: 0.3, end: 0.5, stroke: 0.085 } as const;
/** How far back the pump is (m) `t` seconds after a shot. */
export function rackOffset(t: number): number {
  const { start, back, end, stroke } = SHOTGUN_RACK;
  if (t <= start || t >= end) return 0;
  const k = t < back ? (t - start) / (back - start) : 1 - (t - back) / (end - back);
  // Eased: a snap back and a push home.
  return stroke * (k * k * (3 - 2 * k));
}
/**
 * Cuts the launcher model's rocket out: the warhead mesh, and the nose fuse's triangles from the mesh it shares (the
 * rest of that mesh stays as it was). Returns the rocket (the warhead with its fuse, in the model's frame), or null if
 * the model isn't the one we expect. Changes `model` in place; geometry is copied, not shared with the asset cache.
 */
export function splitLauncher(model: THREE.Object3D): THREE.Group | null {
  const warhead = model.getObjectByName(WARHEAD_MESH) as THREE.Mesh | undefined;
  const shared = model.getObjectByName(FUSE_MESH) as THREE.Mesh | undefined;
  if (!warhead?.isMesh || !shared?.isMesh) return null;
  model.updateMatrixWorld(true);
  const rocket = new THREE.Group();
  rocket.name = 'rocket';
  const inModel = (o: THREE.Object3D): THREE.Matrix4 => new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(o.matrixWorld);
  // The fuse: the shared mesh's triangles that lie wholly ahead of FUSE_Z (in the model's frame).
  const geo = shared.geometry;
  const pos = geo.getAttribute('position');
  const toModel = inModel(shared);
  const p = new THREE.Vector3();
  const ahead = (i: number): boolean => p.fromBufferAttribute(pos, i).applyMatrix4(toModel).z < FUSE_Z;
  const index = geo.index ? Array.from(geo.index.array as ArrayLike<number>) : Array.from({ length: pos.count }, (_, i) => i);
  const keep: number[] = [];
  const fuse: number[] = [];
  for (let t = 0; t + 2 < index.length; t += 3) {
    const tri = [index[t]!, index[t + 1]!, index[t + 2]!];
    (tri.every(ahead) ? fuse : keep).push(...tri);
  }
  if (fuse.length) {
    const body = geo.clone();
    body.setIndex(keep);
    shared.geometry = body;
    const tip = geo.clone();
    tip.setIndex(fuse);
    const fuseMesh = new THREE.Mesh(tip, shared.material);
    fuseMesh.applyMatrix4(toModel);
    rocket.add(fuseMesh);
  }
  const head = new THREE.Mesh(warhead.geometry, warhead.material);
  head.applyMatrix4(inModel(warhead));
  rocket.add(head);
  warhead.removeFromParent();
  return rocket;
}


/** Below this speed (m/s) a body counts as standing still, and its shoulder as at rest. */
export const STILL_SPEED = 0.4;
/** How fast (1/s) the rest shoulder settles onto the shoulder while standing still, and while it has never been seen still. */
const REST_SETTLE = 6;
const REST_SETTLE_UNSEEN = 0.8;
/** Where the right shoulder sits standing with a gun up (avatar frame), measured on the characters' idle clip. */
const STANDING_SHOULDER = new THREE.Vector3(0.18, 1.376, 0.02);
/** The line from the right shoulder to the left standing (avatar frame): straight across (only its heading counts). */
const STANDING_ACROSS = new THREE.Vector3(-0.33, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
/** The most the chest is turned back square to a gun (rad). */
export const SQUARE_MAX = 0.6;

/**
 * The turn about the body's up axis (avatar frame, rad) that brings the line across the shoulders back to where it lies
 * standing still: the clip's chest twist, undone. Exported for tests.
 */
export function squareTwist(rest: THREE.Vector3, across: THREE.Vector3): number {
  const twist = Math.atan2(rest.z * across.x - rest.x * across.z, rest.x * across.x + rest.z * across.z);
  return Math.max(-SQUARE_MAX, Math.min(SQUARE_MAX, -twist));
}

/**
 * Where the shoulder rests (avatar frame), for the gun to follow the shoulder away from it. It settles onto the
 * shoulder while the body stands still and holds while it moves, crouches or lies down. A body first seen crouched or
 * on the belly starts from `standing`; one first seen moving starts from where its shoulder is and settles slowly onto
 * its average (or, with `drift` off, starts from `standing` and holds it), until it is seen standing still. Also used
 * for the line across the shoulders. Exported for tests.
 */
export function settleShoulder(rest: (THREE.Vector3 & { seen?: boolean }) | undefined, shoulder: THREE.Vector3, body: 'still' | 'moving' | 'low', dt: number, standing?: THREE.Vector3, drift = true): THREE.Vector3 & { seen?: boolean } {
  if (!rest) {
    const fallback = standing && (body === 'low' || (body === 'moving' && !drift));
    const r: THREE.Vector3 & { seen?: boolean } = (fallback ? standing : shoulder).clone();
    r.seen = body === 'still';
    return r;
  }
  if (body === 'still' && !rest.seen) {
    rest.copy(shoulder);
    rest.seen = true;
  } else if (body === 'still' || (body === 'moving' && !rest.seen && drift)) rest.lerp(shoulder, 1 - Math.exp(-dt * (body === 'still' ? REST_SETTLE : REST_SETTLE_UNSEEN)));
  return rest;
}

/** Analytic two-bone IK: the elbow position for a shoulder, a target and bone lengths, bent toward `pole`. Exported for tests. */
export function solveElbow(shoulder: THREE.Vector3, target: THREE.Vector3, upper: number, lower: number, pole: THREE.Vector3, out = new THREE.Vector3()): { elbow: THREE.Vector3; reach: THREE.Vector3 } {
  const d = new THREE.Vector3().subVectors(target, shoulder);
  const len = d.length() || 1e-6;
  const dir = d.divideScalar(len);
  const c = Math.min(Math.max(len, Math.abs(upper - lower) + 1e-4), upper + lower - 1e-4);
  const cosA = THREE.MathUtils.clamp((upper * upper + c * c - lower * lower) / (2 * upper * c), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0).addScaledVector(dir, dir.y);
  perp.normalize();
  out.copy(shoulder).addScaledVector(dir, upper * cosA).addScaledVector(perp, upper * sinA);
  return { elbow: out, reach: shoulder.clone().addScaledVector(dir, c) };
}

/** A compact polymer pistol, barrel along -Z, grip below the origin, origin at the bore line over the grip. */
function sidearmGeometry(): { frame: THREE.BufferGeometry; slide: THREE.BufferGeometry } {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    return g.translate(x, y, z);
  };
  // Real-world sizes for a compact pistol: 186 mm long, 138 mm tall, 26 mm across the slide.
  const slide = mergeGeometries([
    box(0.026, 0.03, 0.186, 0, 0.008, -0.07),
    // Sights, and the barrel crown showing at the muzzle.
    box(0.006, 0.006, 0.008, 0, 0.026, -0.155),
    // The rear sight's two blades, a 6 mm notch between them for the front post.
    box(0.007, 0.006, 0.008, -0.0065, 0.026, 0.012),
    box(0.007, 0.006, 0.008, 0.0065, 0.026, 0.012),
    box(0.012, 0.012, 0.004, 0, 0.006, -0.165),
  ])!;
  const frame = mergeGeometries([
    // Dust cover under the slide, the grip raked back about 18 degrees, the trigger guard and trigger.
    box(0.024, 0.016, 0.14, 0, -0.014, -0.085),
    box(0.03, 0.1, 0.05, 0, -0.062, 0.004, 0.31),
    box(0.024, 0.006, 0.05, 0, -0.054, -0.055),
    box(0.024, 0.032, 0.005, 0, -0.04, -0.08),
    box(0.006, 0.02, 0.006, 0, -0.035, -0.045),
    // Magazine base plate.
    box(0.032, 0.008, 0.052, 0, -0.112, 0.02, 0.31),
  ])!;
  return { frame, slide };
}

interface Arm {
  upper: THREE.Bone;
  fore: THREE.Bone;
  hand: THREE.Bone;
  /** Middle finger and thumb roots, which give the hand's own frame (fingers, thumb side). */
  finger: THREE.Bone | null;
  thumb: THREE.Bone | null;
  /** Finger chains, root first: four fingers, then the thumb. */
  digits: THREE.Bone[][];
  /** The fingers' bind rotations: the curl starts from these each frame, so it never accumulates when the clips leave the fingers alone. */
  rest: THREE.Quaternion[][];
  side: 1 | -1;
}

interface View {
  avatar: THREE.Object3D;
  /** The upper spine, twisted into a swing (null on a rig without one). */
  spine: THREE.Bone | null | undefined;
  /** The lower back, twisted with the chest into a melee swing (the hips lead). */
  waist?: THREE.Bone | null;
  waistBend: BoneBend;
  /** The spine's bend state (bendBone). */
  bend: BoneBend;
  /** Seconds since this avatar's last melee swing started. */
  swingAge: number;
  /** Seconds since the weapon in hand changed: drawn from where it's worn over DRAW_TIME (draw-pose.ts). */
  drawAge: number;
  root: THREE.Group;
  guns: THREE.Object3D[];
  flash: THREE.Mesh;
  flashAge: number;
  /** The hand out of the window while shooting from a seat (1 right, -1 left). */
  driveBySide?: 1 | -1;
  arms: Arm[] | null;
  weapon: number;
  /** Where the right shoulder sits (in the avatar's frame) standing still, to move the gun with it (settleShoulder). */
  restShoulder?: THREE.Vector3 & { seen?: boolean };
  /** The line from the right shoulder to the left standing still (avatar frame), to keep the chest square to a gun. */
  restAcross?: THREE.Vector3 & { seen?: boolean };
  /** The collarbones (right, left) and their turn standing still, held there while a gun is up and the body moves. */
  clavicles?: (THREE.Bone | null)[];
  restClavicles?: THREE.Quaternion[];
  /** The avatar's world position last frame, to tell standing still from moving. */
  lastAt?: THREE.Vector3;
  /** The speargun, built the first time this avatar dives with it: the gun, its shaft and its band. */
  spear: { gun: THREE.Group; shaft: THREE.Mesh; band: THREE.Mesh } | null;
  /** The fishing rod, built the first time this avatar takes one out: the grip and reel, and the blank in three hinged lengths. */
  rod?: { group: THREE.Group; joints: THREE.Group[]; tip: THREE.Object3D } | null;
  /** Seconds since this diver's last spear shot, and the pitch it was fired at (a remote diver's gun points where it shot). */
  spearAge: number;
  spearPitch: number;
  /** The hips, which give a diver's body line whatever the clip does with it. */
  pelvis?: THREE.Bone | null;
  /** How far up to the eye the gun is (0..1, before easing), and the hold it's in this frame (null: HOLDS[weapon]). */
  ads: number;
  aimed: Hold | null;
  /** The head, which tips onto the stock aiming down the sights (null on a rig without one), and its bend state. */
  head?: THREE.Bone | null;
  headBend: BoneBend;
  /** The head was last turned back against the chest's twist or blade (tipHead), so it has a turn to let go of. */
  headTurned?: boolean;
  /** The head is shrunk away: the local player looking through the sights from inside it. */
  headHidden?: boolean;
  /** Stands in for the shrunk head in the sun's shadow (shadow camera only). */
  headShadow?: THREE.Mesh;
  /** Seconds since this avatar's last shot (for the shotgun's rack). */
  shotAge: number;
  /** The shotgun's sliding pump (null if the model has none), and where it sits home in its parent's frame. */
  action?: THREE.Object3D | null;
  /** The launcher's loaded rocket, found once the model is in. */
  rocket?: THREE.Object3D | null;
  /** The Stinger's loaded missile, likewise. */
  missile?: THREE.Object3D | null;
  actionHome?: number;
  /** A throw: how far the arm is cocked back (0..1), whether Fire is held to cock it, and seconds since the last throw. */
  wind?: number;
  winding?: boolean;
  /** The weapon out of the car window (driveBy). */
  driveWeapon?: number;
  throwAge?: number;
  /** The sniper's bolt (null if the model has none), and where it sits home along the bore. */
  bolt?: THREE.Object3D | null | undefined;
  boltHome?: number;
}

/** What pose() needs to aim a gun down its sights: whether to, the stance's aim height, and whether this is the view from the eye. */
export interface AimDown {
  on: boolean;
  aimHeight: number;
  firstPerson: boolean;
  /** The mortar is laid on the ground in front of them (mortar-view.ts draws it there): nothing in the hands. */
  laid?: boolean;
}

/** The weapon slot a diver's speargun takes in a view (no Weapon has it). */
const SPEARGUN_SLOT = -2;

/** The weapon slot a fishing rod takes in a view. */
const ROD_SLOT = -4;
/** The rod blank's three lengths (m), butt to tip, after the 0.42 m grip. */
const ROD_LENGTHS = [0.75, 0.65, 0.55] as const;
const ROD_GRIP = 0.42;

/** How a rod is held this frame (fishing-view.ts works it out from the angler's phase). */
export interface RodPose {
  /** Tipped back over the shoulder for a cast (0 forward .. 1 right back). */
  back: number;
  /** How hard the blank bends toward the line, 0 straight .. 1 hooped. */
  bend: number;
  /** Where the line leaves, relative to the body's heading (radians, + left), so the rod follows the fish. */
  turn: number;
  /** Extra lift of the rod (radians): up during a fight. */
  lift: number;
}

/** A view's weapon slot while shooting out of a car window (not a WEAPONS index), so the next standing pose re-shows its gun. */
const DRIVE_BY_SLOT = -3;
/** Seconds after a throw the arm stays thrust out past the sill. */
const THROW_FOLLOW_OUT = 0.18;
const driveByMatrix = new THREE.Matrix4();

const tmp = {
  dp: new THREE.Vector3(),
  dq: new THREE.Quaternion(),
  de: new THREE.Euler(),
  s: new THREE.Vector3(),
  e: new THREE.Vector3(),
  h: new THREE.Vector3(),
  t: new THREE.Vector3(),
  pole: new THREE.Vector3(),
  v0: new THREE.Vector3(),
  v1: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  pq: new THREE.Quaternion(),
  wq: new THREE.Quaternion(),
  g4: new THREE.Quaternion(),
  g: new THREE.Vector3(),
  cs: new THREE.Vector3(),
  ac: new THREE.Vector3(),
};

/** Turns `bone` so the direction from it to `childPos` points at `goal` instead (all world space). */
function aimBone(bone: THREE.Bone, childPos: THREE.Vector3, goal: THREE.Vector3): void {
  bone.getWorldPosition(tmp.s);
  tmp.v0.subVectors(childPos, tmp.s).normalize();
  tmp.v1.subVectors(goal, tmp.s).normalize();
  tmp.q.setFromUnitVectors(tmp.v0, tmp.v1);
  bone.getWorldQuaternion(tmp.wq);
  tmp.wq.premultiply(tmp.q);
  bone.parent!.getWorldQuaternion(tmp.pq);
  bone.quaternion.copy(tmp.pq.invert().multiply(tmp.wq));
  bone.updateMatrixWorld(true);
}

const hv = { g: new THREE.Vector3(), a: new THREE.Vector3(), f: new THREE.Vector3(), t: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Quaternion(), p: new THREE.Quaternion() };

/** Turns a hand so its fingers point along `fingers` and its thumb lies toward `thumb` (world directions, unit). */
function turnHand(arm: Arm, fingers: THREE.Vector3, thumb: THREE.Vector3): void {
  arm.hand.getWorldPosition(hv.a);
  arm.finger!.getWorldPosition(hv.f).sub(hv.a).normalize();
  arm.thumb!.getWorldPosition(hv.t).sub(hv.a);
  // Swing the finger axis onto the goal, then twist about it so the thumb side matches.
  hv.q.setFromUnitVectors(hv.f, fingers);
  hv.t.applyQuaternion(hv.q).addScaledVector(fingers, -hv.t.dot(fingers));
  const goal = hv.g.copy(thumb).addScaledVector(fingers, -thumb.dot(fingers));
  if (hv.t.lengthSq() > 1e-10 && goal.lengthSq() > 1e-10) {
    hv.t.normalize();
    goal.normalize();
    const angle = Math.atan2(hv.f.crossVectors(hv.t, goal).dot(fingers), hv.t.dot(goal));
    hv.q.premultiply(hv.w.setFromAxisAngle(fingers, angle));
  }
  arm.hand.getWorldQuaternion(hv.w).premultiply(hv.q);
  arm.hand.parent!.getWorldQuaternion(hv.p);
  arm.hand.quaternion.copy(hv.p.invert().multiply(hv.w));
  arm.hand.updateMatrixWorld(true);
}

/**
 * Closes the fingers round the gun. Each finger's joints turn about the axis across its own curl
 * plane, toward the palm; the thumb closes half as far. Works in world space, so it needs no
 * knowledge of the rig's local bone axes and suits either hand.
 */
function curlFingers(arm: Arm, angle: number): void {
  arm.digits.forEach((chain, n) => chain.forEach((b, j) => b.quaternion.copy(arm.rest[n]![j]!)));
  arm.hand.updateMatrixWorld(true);
  // The palm side: the hand's normal, signed toward where the relaxed middle finger already bends.
  arm.hand.getWorldPosition(hv.a);
  arm.finger!.getWorldPosition(hv.f).sub(hv.a).normalize();
  arm.thumb!.getWorldPosition(hv.t).sub(hv.a);
  const palm = hv.g.crossVectors(hv.f, hv.t).normalize();
  const tip = arm.digits[1]?.[2];
  if (tip) {
    tip.getWorldPosition(tmp.v1).sub(hv.a);
    if (tmp.v1.dot(palm) < 0) palm.negate();
  }
  arm.digits.forEach((chain, n) => {
    if (chain.length < 2) return;
    const a = n === 4 ? angle * 0.5 : angle;
    chain[0]!.getWorldPosition(hv.a);
    chain[1]!.getWorldPosition(hv.t).sub(hv.a);
    const axis = tmp.v1.crossVectors(hv.t, palm);
    if (axis.lengthSq() < 1e-10) return;
    axis.normalize();
    hv.q.setFromAxisAngle(axis, a);
    // The thumb's root only turns a little; its outer joints do the closing.
    chain.forEach((bone, j) => {
      const q = n === 4 && j === 0 ? hv.p.setFromAxisAngle(axis, a * 0.4) : hv.q;
      bone.getWorldQuaternion(hv.w).premultiply(q);
      bone.parent!.getWorldQuaternion(tmp.wq);
      bone.quaternion.copy(tmp.wq.invert().multiply(hv.w));
      bone.updateMatrixWorld(true);
    });
  });
}

const FLASH_LIFE = 0.05;
/** A fired launcher shows an empty tube at least this long (s), before the server's reload state arrives. */
const LAUNCH_HIDE = 0.4;
/** How much of a swing the upper body turns with: the arms do the rest. */
const SPINE_TWIST = 0.6;
/** And the lower back's share: the hips lead the shoulders into a swing. */
const WAIST_TWIST = 0.5;
/** Share of a gun's aim pitch the chest takes (leaning back to aim up, hunching over to aim down), so the arms still reach a steep gun. */
export const SPINE_AIM = 0.45;
/** The most the chest leans to aim (rad, about 35 degrees); the arms and gun do the rest. */
export const SPINE_AIM_MAX = 0.6;

/** What bendBone needs to remember about a bone between frames. */
export interface BoneBend {
  /** The bone's pose under our last bend, and the pose we left it in. */
  base: THREE.Quaternion;
  set: THREE.Quaternion;
  bent: boolean;
}
export const boneBend = (): BoneBend => ({ base: new THREE.Quaternion(), set: new THREE.Quaternion(), bent: false });

/**
 * Turns `bone` by `angle` about the world `axis`, on top of the pose the animation gave it this
 * frame. A clip that doesn't key the bone (or a mixer that didn't run) leaves our last bend in
 * place, and bending again from there would add up frame after frame (the chest spun in circles,
 * #187): when the bone still holds exactly what we set, start again from the pose under it.
 */
const bendScratch = { turn: new THREE.Quaternion(), world: new THREE.Quaternion(), parent: new THREE.Quaternion(), axis: new THREE.Vector3() };

export function bendBone(bone: THREE.Object3D, state: BoneBend, axis: THREE.Vector3, angle: number): void {
  if (state.bent && bone.quaternion.equals(state.set)) bone.quaternion.copy(state.base);
  state.base.copy(bone.quaternion);
  if (angle !== 0) {
    const turn = bendScratch.turn.setFromAxisAngle(axis, angle);
    const world = bone.getWorldQuaternion(bendScratch.world).premultiply(turn);
    const parent = bone.parent ? bone.parent.getWorldQuaternion(bendScratch.parent) : bendScratch.parent.identity();
    bone.quaternion.copy(parent.invert().multiply(world));
    bone.updateMatrixWorld(true);
  }
  state.set.copy(bone.quaternion);
  state.bent = true;
}

/** bendBone by a world-space turn given as a quaternion. */
function bendBoneBy(bone: THREE.Object3D, state: BoneBend, turn: THREE.Quaternion): void {
  const angle = 2 * Math.acos(Math.min(1, Math.abs(turn.w)));
  const sign = turn.w < 0 ? -1 : 1;
  const k = Math.sin(angle / 2) || 1;
  bendScratch.axis.set((turn.x * sign) / k, (turn.y * sign) / k, (turn.z * sign) / k);
  bendBone(bone, state, bendScratch.axis, angle);
}

/** Hands under a carried dog's belly (avatar frame: up from the feet, forward, out to each side). */
const CRADLE_HEIGHT = 0.86;
const CRADLE_FORWARD = 0.3;
const CRADLE_SPREAD = 0.17;

export class Weapons {
  private views = new Map<number, View>();
  private carbine: THREE.Object3D | null = null;
  private sight: THREE.Object3D | null = null;
  private reticle: { geometry: THREE.PlaneGeometry; material: THREE.MeshBasicNodeMaterial } | null = null;
  private shotgun: THREE.Object3D | null = null;
  /** The SMG and LMG, merged to one vertex-coloured mesh each once loaded (setFlatGun). */
  private flatGuns = new Map<number, THREE.BufferGeometry>();
  private flatGunMaterial: THREE.Material | null = null;
  private launcher: THREE.Object3D | null = null;
  private flamer: THREE.Object3D | null = null;
  private stinger: THREE.Object3D | null = null;
  /**
   * Called with each weapon a body is posed holding (every frame, for anyone in view): main fetches the models of the
   * shotgun, launcher, flamethrower and sniper rifle the first time one is held, so they stay out of the first download.
   * The stand-in shows for the moment it takes.
   */
  onWant: ((weapon: number) => void) | null = null;

  /** The sniper rifle, merged to one mesh (vertex colours), and its bolt to another (bolt frame: SNIPER_BORE_*). */
  private sniper: { body: THREE.BufferGeometry; bolt: THREE.BufferGeometry | null } | null = null;
  private sniperMaterial: THREE.MeshStandardNodeMaterial | null = null;
  /** The Stinger's missile, in the launcher model's frame: shown in the tube when loaded, and flown (rockets-view.ts). */
  missile: THREE.Group | null = null;
  /** The launcher's rocket (warhead and fuse), in the launcher model's frame: shown in the tube when loaded, and flown. */
  rocket: THREE.Group | null = null;
  /** The grenade and the Molotov, shared with their flight (throwables-view.ts). */
  readonly throwModels = new ThrowModels();
  private pistol = sidearmGeometry();
  /** The mortar's geometry and paint, shared with the laid mortars (mortar-view.ts). */
  readonly mortarParts = new MortarParts();
  private polymer = new THREE.MeshStandardNodeMaterial({ color: 0x1d1e20, roughness: 0.65, metalness: 0 });
  private steel = new THREE.MeshStandardNodeMaterial({ color: 0x2a2c2f, roughness: 0.38, metalness: 0.8 });
  private rifle = rifleGeometry();
  private bat = batGeometry();
  private sword = swordGeometry();
  private speargunParts = speargunGeometry();
  /** Oiled teak, and amber latex: a speargun's barrel and band. */
  private teak = new THREE.MeshStandardNodeMaterial({ color: 0x7a4a26, roughness: 0.5, metalness: 0 });
  private latex = new THREE.MeshStandardNodeMaterial({ color: 0xc0662a, roughness: 0.55, metalness: 0 });
  /** Olive-drab composite rifle stock. */
  private composite = new THREE.MeshStandardNodeMaterial({ color: 0x3d3f34, roughness: 0.75, metalness: 0 });
  /** A rod's cork grip and its glossy graphite blank. */
  private cork = new THREE.MeshStandardNodeMaterial({ color: 0xa8865c, roughness: 0.85, metalness: 0 });
  private blank = new THREE.MeshStandardNodeMaterial({ color: 0x14202c, roughness: 0.3, metalness: 0.1 });
  private rodParts: ReturnType<typeof rodGeometry> | null = null;
  /** Lacquered ash: a bat. */
  private ash = new THREE.MeshStandardNodeMaterial({ color: 0xc09a68, roughness: 0.42, metalness: 0 });
  /** The C4 brick and the landmine (charges-view.ts builds both), held the way they're placed. */
  private c4Geometry = c4Geometry();
  private mineGeometry = mineGeometry();
  private chargeMaterial = chargeMaterial();
  /** A drone's remote (drones-view.ts builds it). */
  private remoteGeometry = remoteGeometry();
  private remoteMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
  /** Polished blade steel, and the dark leather grip. */
  private blade = new THREE.MeshStandardNodeMaterial({ color: 0xc8ccd0, roughness: 0.22, metalness: 1 });
  private leather = new THREE.MeshStandardNodeMaterial({ color: 0x2b1d14, roughness: 0.8, metalness: 0 });
  private flashGeometry: THREE.BufferGeometry;
  /** A head-sized ellipsoid (about 19 by 24 by 22 cm) for the shadow of a head shrunk out of a first-person view. */
  private headShadowGeometry = new THREE.SphereGeometry(0.1, 12, 8).scale(0.95, 1.2, 1.1);
  private headShadowMaterial = new THREE.MeshBasicNodeMaterial({ color: 0x000000 });
  private flashMaterial = new THREE.MeshBasicNodeMaterial({ color: 0xffd28a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  /** Slows swings down for screenshots (debug only). */
  timeScale = 1;
  /** One light shared by every flash, always in the scene so the light count never changes (no shader rebuilds). */
  readonly light: THREE.PointLight | null;

  /**
   * Whether held weapons cast the sun's shadow. Low leaves them out: a gun is a shadow draw per material per person, and
   * at Low's shadow map (about 8 cm a texel round the camera) a barrel or slide is lost in the hands' and arms' shadow.
   */
  private readonly shadows: boolean;

  constructor(options: { light: boolean; shadows?: boolean }) {
    this.shadows = options.shadows ?? true;
    // Three crossed quads make a star from any side.
    const quad = () => new THREE.PlaneGeometry(1, 1).translate(0, 0, -0.5);
    const a = quad().rotateZ(Math.PI / 4);
    const b = quad().rotateX(Math.PI / 2).rotateZ(Math.PI / 4);
    const c = new THREE.PlaneGeometry(0.7, 0.7);
    this.flashGeometry = mergeGeometries([a, b, c])!;
    a.dispose();
    b.dispose();
    c.dispose();
    this.light = options.light ? new THREE.PointLight(0xffc57a, 0, 9, 2) : null;
    if (this.light) this.light.castShadow = false;
  }

  /** The carbine model, once loaded (shared geometry from the asset cache). */
  setCarbine(model: THREE.Object3D, sight?: THREE.Object3D): void {
    // The scan carries a stray line-list of edges (a 1 px wireframe nobody sees): two draws on every carbine, one of them
    // in the shadow pass.
    const lines: THREE.Object3D[] = [];
    model.traverse((o) => { if ((o as THREE.Line).isLine) lines.push(o); });
    for (const o of lines) o.removeFromParent();
    this.carbine = model;
    if (!sight) return;
    // The sight's window is a tinted pane; looking through it the world must stay clear.
    sight.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && mat.transparent) {
        mat.opacity = 0.07;
        mat.depthWrite = false;
      } else if (mat) {
        // Black anodised metal: the model's texture is bright and its metal reflects the sky as a blue sheen.
        const std = mat as THREE.MeshStandardMaterial;
        std.color?.multiplyScalar(0.15);
        std.metalness = Math.min(std.metalness ?? 0, 0.35);
        std.roughness = Math.max(std.roughness ?? 1, 0.6);
      }
    });
    this.sight = sight;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const c = canvas.getContext('2d')!;
    const halo = c.createRadialGradient(64, 64, 0, 64, 64, 9);
    halo.addColorStop(0, 'rgba(255,60,40,0.55)');
    halo.addColorStop(1, 'rgba(255,60,40,0)');
    c.fillStyle = halo;
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = 'rgb(255,20,12)';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(64, 64, 52, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = 'rgb(255,20,12)';
    c.beginPath();
    c.arc(64, 64, 4.5, 0, Math.PI * 2);
    c.fill();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    this.reticle = {
      geometry: new THREE.PlaneGeometry(RETICLE_SIZE, RETICLE_SIZE),
      material: new THREE.MeshBasicNodeMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
    };
  }

  /** The shotgun model, once loaded. */
  setShotgun(model: THREE.Object3D): void {
    this.shotgun = model;
  }

  /** The rocket launcher model, once loaded: its rocket is cut out to be shown or hidden on its own. */
  setLauncher(model: THREE.Object3D): void {
    this.rocket = splitLauncher(model);
    this.launcher = model;
  }

  /** The flamethrower model, once loaded. */
  setFlamethrower(model: THREE.Object3D): void {
    this.flamer = model;
  }

  /** The Stinger model, once loaded: its missile is taken out to be shown or hidden on its own. */
  setStinger(model: THREE.Object3D): void {
    const parts: THREE.Object3D[] = [];
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && STINGER_MISSILE.test(o.name)) parts.push(o);
    });
    const missile = new THREE.Group();
    missile.name = 'stinger-missile';
    model.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
    for (const o of parts) {
      const m = o as THREE.Mesh;
      const copy = new THREE.Mesh(m.geometry, m.material);
      copy.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      copy.name = m.name;
      missile.add(copy);
      m.removeFromParent();
    }
    this.missile = parts.length ? missile : null;
    this.stinger = model;
  }

  /**
   * The sniper rifle model, once loaded. It comes as 37 small meshes over 14 flat colours: they're merged into one mesh
   * with the colours as vertex colours (one draw per rifle), and the bolt into a second that turns and slides.
   */
  setSniper(model: THREE.Object3D): void {
    model.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const body: THREE.BufferGeometry[] = [];
    const bolt: THREE.BufferGeometry[] = [];
    const boltFrame = new THREE.Matrix4().makeTranslation(-SNIPER_BORE_X, -SNIPER_BORE_Y, 0);
    const local = new THREE.Matrix4();
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial | undefined;
      // The scope's lenses are near-clear glass: left out (the scope is seen from behind only as a dark eyepiece).
      if (mat && mat.transparent && mat.opacity < 0.5) return;
      const g = flatGeometry(m.geometry, mat?.color ?? new THREE.Color(0x222222));
      local.multiplyMatrices(inv, m.matrixWorld);
      const isBolt = SNIPER_BOLT_PART.test(m.name);
      if (isBolt) local.premultiply(boltFrame);
      g.applyMatrix4(local);
      (isBolt ? bolt : body).push(g);
    });
    const merged = body.length ? mergeGeometries(body) : null;
    const boltGeo = bolt.length ? mergeGeometries(bolt) : null;
    for (const g of [...body, ...bolt]) g.dispose();
    if (!merged) return;
    // Parkerised steel and a polymer stock: a little sheen, not the source's chalky matte.
    this.sniperMaterial ??= new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
    this.sniper = { body: merged, bolt: boltGeo };
  }

  /**
   * A gun model with colour-only materials (the SMG, the LMG), once loaded: its meshes merged into one with the colours
   * as vertex colours, so each costs one draw.
   */
  setFlatGun(weapon: number, model: THREE.Object3D): void {
    model.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const parts: THREE.BufferGeometry[] = [];
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial | undefined;
      if (mat && mat.transparent && mat.opacity < 0.5) return;
      const g = flatGeometry(m.geometry, mat?.color ?? new THREE.Color(0x222222));
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      parts.push(g);
    });
    const merged = parts.length ? mergeGeometries(parts) : null;
    for (const g of parts) g.dispose();
    if (!merged) return;
    merged.applyMatrix4(weapon === Weapon.Lmg ? LMG_OFFSET : SMG_OFFSET);
    // Their colours are near black (2 to 4 percent), but the sky's reflection off any surface is about 10 percent, which
    // turned the guns a pale blue-grey, worst up close down the sights. The sources ask for no specular at all; this
    // keeps the sun's highlights and dims what the sky lends them (indirect light only) so they read as black steel.
    if (!this.flatGunMaterial) {
      const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
      mat.aoNode = float(FLAT_GUN_SKY);
      this.flatGunMaterial = mat;
    }
    this.flatGuns.get(weapon)?.dispose();
    this.flatGuns.set(weapon, merged);
  }

  /** A fresh mesh group for one weapon, sharing geometry and materials (no carbine until it has loaded). */
  model(weapon: number): THREE.Group {
    const g = new THREE.Group();
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = this.shadows;
      g.add(m);
      return m;
    };
    if (weapon === Weapon.Carbine && this.carbine) {
      const m = this.carbine.clone();
      m.applyMatrix4(CARBINE_OFFSET);
      m.traverse((o) => { o.castShadow = this.shadows; });
      g.add(m);
      if (this.sight && this.reticle) {
        const optic = this.sight.clone();
        optic.position.set(...OPTIC_AT);
        optic.traverse((o) => { o.castShadow = this.shadows; });
        g.add(optic);
        // The reticle floats just ahead of the glass on the sight line, facing the shooter (and so seen from behind by others).
        const dot = new THREE.Mesh(this.reticle.geometry, this.reticle.material);
        dot.position.set(...OPTIC_SIGHT);
        dot.renderOrder = 10;
        // Small-feature culling (Low) would drop a 2 cm quad at any range; it is the one thing in the picture that must stay.
        dot.frustumCulled = false;
        g.add(dot);
      }
    } else if (weapon === Weapon.Shotgun && this.shotgun) {
      const m = this.shotgun.clone();
      m.applyMatrix4(SHOTGUN_OFFSET);
      m.traverse((o) => { o.castShadow = this.shadows; });
      g.add(m);
    } else if (weapon === Weapon.Launcher && this.launcher) {
      const m = this.launcher.clone();
      if (this.rocket) m.add(this.rocket.clone());
      m.applyMatrix4(LAUNCHER_OFFSET);
      m.traverse((o) => { o.castShadow = this.shadows; });
      g.add(m);
    } else if (weapon === Weapon.Stinger && this.stinger) {
      const m = this.stinger.clone();
      if (this.missile) {
        const loaded = this.missile.clone();
        loaded.applyMatrix4(STINGER_MISSILE_TURN);
        m.add(loaded);
      }
      m.applyMatrix4(STINGER_OFFSET);
      m.traverse((o) => { o.castShadow = this.shadows; });
      g.add(m);
    } else if (weapon === Weapon.Flamethrower && this.flamer) {
      const m = this.flamer.clone();
      m.applyMatrix4(FLAMER_OFFSET);
      m.traverse((o) => { o.castShadow = this.shadows; });
      g.add(m);
    } else if ((weapon === Weapon.Smg || weapon === Weapon.Lmg) && this.flatGuns.has(weapon) && this.flatGunMaterial) {
      mesh(this.flatGuns.get(weapon)!, this.flatGunMaterial);
    } else if (weapon === Weapon.Grenade || weapon === Weapon.Molotov) {
      g.add(this.throwModels.mesh(weapon === Weapon.Grenade ? ThrownKind.Grenade : ThrownKind.Molotov));
    } else if (weapon === Weapon.Mortar) {
      const m = this.mortarParts.carried();
      m.position.set(0, MORTAR_AXIS, MORTAR_BACK);
      g.add(m);
    } else if (weapon === Weapon.Sidearm) {
      mesh(this.pistol.frame, this.polymer);
      mesh(this.pistol.slide, this.steel);
    } else if (weapon === Weapon.Rifle && this.sniper && this.sniperMaterial) {
      const body = mesh(this.sniper.body, this.sniperMaterial);
      body.applyMatrix4(SNIPER_OFFSET);
      if (this.sniper.bolt) {
        const bolt = mesh(this.sniper.bolt, this.sniperMaterial);
        bolt.name = 'sniper-bolt';
        // On the bore's axis, so turning it about Z lifts the handle and moving it along Z works the action.
        bolt.applyMatrix4(new THREE.Matrix4().makeTranslation(SNIPER_BORE_X, SNIPER_BORE_Y, 0).premultiply(SNIPER_OFFSET));
      }
      g.userData.sniper = true;
    } else if (weapon === Weapon.Rifle) {
      mesh(this.rifle.stock, this.composite);
      mesh(this.rifle.metal, this.steel);
    } else if (weapon === Weapon.Bat) mesh(this.bat, this.ash);
    else if (weapon === Weapon.C4) mesh(this.c4Geometry, this.chargeMaterial);
    else if (weapon === Weapon.Mine) mesh(this.mineGeometry, this.chargeMaterial);
    else if (weapon === Weapon.CameraDrone || weapon === Weapon.BombDrone || weapon === Weapon.RobotDog) mesh(this.remoteGeometry, this.remoteMaterial);
    else if (weapon === Weapon.Sword) {
      mesh(this.sword.blade, this.blade);
      mesh(this.sword.hilt, this.steel);
      mesh(this.sword.grip, this.leather);
    }
    return g;
  }

  private view(id: number, avatar: THREE.Object3D): View {
    let v = this.views.get(id);
    if (v && v.avatar === avatar) return v;
    if (v) this.remove(id);
    const root = new THREE.Group();
    root.name = 'gun-root';
    const pistol = this.model(Weapon.Sidearm);
    pistol.position.set(...PISTOL_AT);
    const carbine = new THREE.Group();
    const flash = new THREE.Mesh(this.flashGeometry, this.flashMaterial);
    flash.visible = false;
    flash.frustumCulled = false;
    const rifle = this.model(Weapon.Rifle);
    // Melee weapons sit between the hands, pointing straight out along the root's -Z.
    const bat = this.model(Weapon.Bat);
    const sword = this.model(Weapon.Sword);
    bat.position.z = sword.position.z = MELEE_GRIP;
    // Indexed by weapon: fists hold nothing, and the shotgun fills in once its model has loaded (like the carbine).
    const guns = [carbine, pistol, rifle, bat, sword, new THREE.Group(), this.model(Weapon.Shotgun), this.model(Weapon.Launcher), this.model(Weapon.Flamethrower), this.model(Weapon.Stinger), this.model(Weapon.Mortar), this.model(Weapon.C4), this.model(Weapon.Mine), this.model(Weapon.Grenade), this.model(Weapon.Molotov), this.model(Weapon.CameraDrone), this.model(Weapon.BombDrone), this.model(Weapon.RobotDog), this.model(Weapon.Smg), this.model(Weapon.Lmg)];
    for (const g of guns) g.visible = false;
    root.add(...guns, flash);
    avatar.add(root);
    v = { avatar, root, guns, flash, flashAge: FLASH_LIFE, arms: null, weapon: -1, spine: undefined, bend: boneBend(), waistBend: boneBend(), swingAge: Infinity, drawAge: Infinity, spear: null, spearAge: Infinity, spearPitch: 0, ads: 0, aimed: null, headBend: boneBend(), shotAge: Infinity };
    this.views.set(id, v);
    return v;
  }

  private findArms(avatar: THREE.Object3D): Arm[] | null {
    const get = (n: string) => avatar.getObjectByName(n) as THREE.Bone | undefined;
    const arms: Arm[] = [];
    for (const [s, side] of [['R', 1], ['L', -1]] as const) {
      const upper = get(`Bip01_${s}_UpperArm`);
      const fore = get(`Bip01_${s}_Forearm`);
      const hand = get(`Bip01_${s}_Hand`);
      if (!upper || !fore || !hand) return null;
      const digits = [1, 2, 3, 4, 0].map((n) => [get(`Bip01_${s}_Finger${n}`), get(`Bip01_${s}_Finger${n}1`), get(`Bip01_${s}_Finger${n}2`)].filter((b): b is THREE.Bone => !!b));
      const rest = digits.map((chain) => chain.map((b) => b.quaternion.clone()));
      arms.push({ upper, fore, hand, side, finger: get(`Bip01_${s}_Finger2`) ?? null, thumb: get(`Bip01_${s}_Finger0`) ?? null, digits, rest });
    }
    return arms;
  }

  /**
   * Places one avatar's gun for this frame and poses its arms onto it. Call after the avatar's
   * transform and animation are set. `pitch` is the aim, up positive; `reloading` dips the gun. `low` (crouched or
   * prone) moves the gun with the shoulder from where it sits standing, so it stays in the shoulder however low the body.
   */
  pose(id: number, avatar: THREE.Object3D, weapon: number, pitch: number, reloading: boolean, dt: number, low = false, aim?: AimDown): void {
    const v = this.view(id, avatar);
    const base = HOLDS[weapon] ?? HOLDS[0]!;
    // Aiming down the sights: the gun comes up to the eye over ADS_TIME (and goes back down for a reload).
    const up = !!aim?.on && !!base.sight && !reloading && WEAPONS[weapon]?.kind === 'gun';
    v.ads = Math.max(0, Math.min(1, v.ads + (up ? dt : -dt) / ADS_TIME));
    if (!base.sight) v.ads = 0;
    const k = v.ads * v.ads * (3 - 2 * v.ads);
    let hold = base;
    const gunAt = GUN_AT[weapon];
    if (k > 0) {
      v.aimed ??= { ...base };
      const shift = aimedHold(base, k, sightEye(aim?.aimHeight ?? AIM_HEIGHT, tmp.g), v.aimed, tmp.v1);
      hold = v.aimed;
      if (gunAt) v.guns[weapon]!.position.set(gunAt[0] + shift.x, gunAt[1] + shift.y, gunAt[2] + shift.z);
    } else if (gunAt) v.guns[weapon]!.position.set(...gunAt);
    v.aimed = k > 0 ? v.aimed : null;
    this.tipHead(v, avatar, k, !!aim?.firstPerson);
    if (v.weapon !== weapon) {
      // Drawn from its holster, except the first weapon an avatar is seen with (it was already out).
      v.drawAge = v.weapon === -1 ? Infinity : 0;
      v.weapon = weapon;
      v.swingAge = Infinity;
      // A shot from the last gun doesn't rack or work this one's action.
      v.shotAge = Infinity;
      v.guns.forEach((g, i) => (g.visible = i === weapon));
      if (v.spear) v.spear.gun.visible = false;
      if (v.rod) v.rod.group.visible = false;
    }
    const def = WEAPONS[weapon];
    const draw = drawBlend(v.drawAge);
    v.drawAge += dt * this.timeScale;
    this.onWant?.(weapon);
    if (weapon === Weapon.Mortar) {
      v.guns[weapon]!.visible = !aim?.laid;
      pitch = MORTAR_CARRY_PITCH;
    }
    // Bare fists: nothing in hand and no arm IK; the jab and cross clips pose the arms. Likewise beside a laid mortar.
    if (weapon === Weapon.Fists || (weapon === Weapon.Mortar && aim?.laid)) {
      v.flash.visible = false;
      if (v.waist) bendBone(v.waist, v.waistBend, tmp.v0.set(0, 1, 0), 0);
      // Let go of a lean the gun left, or it stays when the fists' clips don't key the spine.
      if (v.spine) bendBone(v.spine, v.bend, tmp.v0.set(1, 0, 0), 0);
      return;
    }
    const melee = def?.kind === 'melee';
    if (this.carbine && v.guns[0]!.children.length === 0) v.guns[0]!.add(...this.model(Weapon.Carbine).children);
    if (this.shotgun && v.guns[Weapon.Shotgun]!.children.length === 0) v.guns[Weapon.Shotgun]!.add(...this.model(Weapon.Shotgun).children);
    for (const w of [Weapon.Smg, Weapon.Lmg]) if (this.flatGuns.has(w) && v.guns[w]!.children.length === 0) v.guns[w]!.add(...this.model(w).children);
    if (this.launcher && v.guns[Weapon.Launcher]!.children.length === 0) v.guns[Weapon.Launcher]!.add(...this.model(Weapon.Launcher).children);
    if (this.flamer && v.guns[Weapon.Flamethrower]!.children.length === 0) v.guns[Weapon.Flamethrower]!.add(...this.model(Weapon.Flamethrower).children);
    if (this.stinger && v.guns[Weapon.Stinger]!.children.length === 0) v.guns[Weapon.Stinger]!.add(...this.model(Weapon.Stinger).children);
    if (this.sniper && !v.guns[Weapon.Rifle]!.userData.sniper) {
      // The real rifle is in: it takes the stand-in's place.
      const rifle = v.guns[Weapon.Rifle]!;
      const stand = [...rifle.children];
      rifle.clear();
      for (const o of stand) releaseClone(o);
      rifle.add(...this.model(Weapon.Rifle).children);
      rifle.userData.sniper = true;
      v.bolt = undefined;
    }
    if (def?.kind === 'throw') {
      this.throwPose(v, avatar, weapon, pitch, reloading, dt);
      return;
    }
    v.root.position.set(...hold.pivot);
    v.swingAge += dt * this.timeScale;
    const swing = melee ? swingPose(def, v.swingAge) : READY;
    if (melee) {
      v.root.position.set(...swing.at);
      v.root.rotation.set(swing.pitch, swing.yaw, swing.roll, 'YXZ');
    }
    else if (def?.kind === 'charge') {
      // A throw (C4) or a lay (mine): the arms swing it out and it's gone from the hands until the next is ready.
      const t = chargePose(weapon === Weapon.Mine, v.swingAge, def.interval * TICK_DT);
      v.root.rotation.set(t.pitch, t.yaw, 0, 'YXZ');
      v.root.position.y += t.drop;
      for (const c of v.guns[weapon]!.children) c.visible = t.held;
    }
    // Reloading tips the muzzle down and in, like a magazine change.
    if (def?.kind === 'drone') v.root.rotation.set(-REMOTE_TILT, 0, 0, 'YXZ');
    else if (!melee && def?.kind !== 'charge') v.root.rotation.set(reloading ? -0.7 : pitch, reloading ? 0.35 : 0, 0, 'YXZ');
    if (weapon === Weapon.Launcher) {
      // The rocket sits in the tube until it's fired, and is back once the reload is done.
      v.shotAge += dt * this.timeScale;
      const rocket = (v.rocket ??= v.guns[Weapon.Launcher]!.getObjectByName('rocket') ?? null);
      if (rocket) rocket.visible = !reloading && v.shotAge > LAUNCH_HIDE;
    } else if (weapon === Weapon.Stinger) {
      v.shotAge += dt * this.timeScale;
      const missile = (v.missile ??= v.guns[Weapon.Stinger]!.getObjectByName('stinger-missile') ?? null);
      if (missile) missile.visible = !reloading && v.shotAge > LAUNCH_HIDE;
    }
    v.flash.position.set(...hold.muzzle);
    v.flashAge += dt;
    v.flash.visible = v.flashAge < FLASH_LIFE && avatar.visible;
    if (v.flash.visible) {
      const k = hold.flash * (1 - v.flashAge / FLASH_LIFE * 0.5);
      v.flash.scale.set(k, k, k * 1.4);
    }
    if (!avatar.visible) return;
    v.arms ??= this.findArms(avatar);
    if (!v.arms) return;
    avatar.updateMatrixWorld(true);
    // Where the clip put the shooting shoulder this frame (in the avatar's frame, before the aim's lean), and where it
    // sits standing still: the gun rides the difference, so the arms holding it keep their shape (#719).
    avatar.getWorldPosition(tmp.v1);
    const speed = v.lastAt ? tmp.v1.distanceTo(v.lastAt) / Math.max(dt, 1e-3) : Infinity;
    (v.lastAt ??= new THREE.Vector3()).copy(tmp.v1);
    const still = !low && speed < STILL_SPEED;
    const body = low ? 'low' : still ? 'still' : 'moving';
    // A long gun, or a launcher carried on the shoulder (the RPG, the Stinger, the mortar until it's laid): it rides the
    // shoulder and keeps the chest square to it, or the arms holding it stretch and fold every stride (#719, #1073).
    const gun = def?.kind === 'gun' || def?.kind === 'launcher';
    // A gun up holds the collarbones where they sit standing: the run clip's shoulder swing is for free arms.
    v.clavicles ??= v.arms.map((a) => (a.upper.parent as THREE.Bone | null)?.name.includes('Clavicle') ? (a.upper.parent as THREE.Bone) : null);
    v.arms.forEach((a, i) => {
      const clav = v.clavicles![i];
      if (!clav) return;
      const rest = (v.restClavicles ??= [])[i];
      if (still || !rest) v.restClavicles[i] = rest ? rest.slerp(clav.quaternion, 1 - Math.exp(-dt * REST_SETTLE)) : clav.quaternion.clone();
      else if (gun && !low) clav.quaternion.copy(rest);
    });
    v.spine ??= (avatar.getObjectByName('Bip01_Spine1') as THREE.Bone | undefined) ?? null;
    if (melee) v.waist ??= (avatar.getObjectByName('Bip01_Spine') as THREE.Bone | undefined) ?? null;
    // Measure the clip's pose, not last frame's bend still on a chest the clip doesn't key (bendBone does the same).
    if (v.spine && v.bend.bent && v.spine.quaternion.equals(v.bend.set)) v.spine.quaternion.copy(v.bend.base);
    avatar.updateMatrixWorld(true);
    const clipShoulder = avatar.worldToLocal(v.arms[0]!.upper.getWorldPosition(tmp.cs));
    // The run and strafe clips twist the chest with each stride (and a strafe holds it turned). With a gun up the chest
    // stays square to it instead, the hips doing the turning: the support shoulder stays as far from the handguard as
    // it is standing, so the support arm doesn't straighten and fold.
    let square = 0;
    if (gun && !low && v.spine && v.arms[1]) {
      const across = avatar.worldToLocal(v.arms[1].upper.getWorldPosition(tmp.ac)).sub(clipShoulder);
      v.restAcross = settleShoulder(v.restAcross, across, body, dt, STANDING_ACROSS, false);
      square = squareTwist(v.restAcross, across);
      if (square !== 0) {
        // Where the shooting shoulder ends up once the chest turns back about the spine.
        const spine = avatar.worldToLocal(v.spine.getWorldPosition(tmp.v0));
        clipShoulder.sub(spine).applyAxisAngle(UP, square).add(spine);
      }
    }
    v.restShoulder = settleShoulder(v.restShoulder, clipShoulder, body, dt, STANDING_SHOULDER);
    // A bladed stance turns the chest further, and the gun goes with the shooting shoulder (not learnt into the rest).
    // Crouched or on the belly too: about the body's up axis the chest still turns the support shoulder forward.
    const blade = def?.kind === 'gun' && v.spine ? (hold.blade ?? 0) : 0;
    if (blade !== 0) {
      const spine = avatar.worldToLocal(v.spine!.getWorldPosition(tmp.v0));
      clipShoulder.sub(spine).applyAxisAngle(UP, -blade).add(spine);
    }
    let twist = 0;
    if (v.spine) {
      avatar.getWorldQuaternion(tmp.pq);
      // A swing twists the chest about the body's up axis. A gun leans it about the body's right
      // axis (+X; forward is -Z, so a positive turn tips the chest up to aim high).
      if (melee) bendBone(v.spine, v.bend, tmp.v0.set(0, 1, 0).applyQuaternion(tmp.pq), swing.twist * SPINE_TWIST);
      if (v.waist) bendBone(v.waist, v.waistBend, tmp.v0.set(0, 1, 0).applyQuaternion(tmp.pq), swing.twist * WAIST_TWIST);
      else {
        const lean = reloading ? 0 : Math.max(-SPINE_AIM_MAX, Math.min(SPINE_AIM_MAX, pitch * SPINE_AIM));
        // Bladed: the chest turns toward the gun about the body's up axis, the left shoulder forward. With the chest
        // squared to the gun and the lean for the aim: one bend of the combined turn.
        twist = square - blade;
        if (twist !== 0) {
          tmp.wq.setFromAxisAngle(tmp.v0.set(0, 1, 0).applyQuaternion(tmp.pq), twist).multiply(tmp.g4.setFromAxisAngle(tmp.v1.set(1, 0, 0).applyQuaternion(tmp.pq), lean));
          bendBoneBy(v.spine, v.bend, tmp.wq);
        } else bendBone(v.spine, v.bend, tmp.v0.set(1, 0, 0).applyQuaternion(tmp.pq), lean);
        if (v.waist) bendBone(v.waist, v.waistBend, tmp.v0.set(0, 1, 0), 0);
      }
    }
    // The head keeps looking where the clip has it look (down the aim), however the chest was turned under it.
    if (twist !== 0 || v.headTurned) this.tipHead(v, avatar, k, !!aim?.firstPerson, -twist);
    // The gun rides the shoulder away from where it sits standing still: down into a crouch or onto the belly, and (a
    // gun) with each stride's bob and lean. Down the sights the gun is at the eye, which already sits at the stance's
    // aim height.
    if ((low || gun) && k < 1) {
      v.root.position.set(...(melee ? swing.at : hold.pivot)).addScaledVector(tmp.v0.subVectors(clipShoulder, v.restShoulder), 1 - k);
      v.root.updateMatrixWorld(true);
    }
    const worn = draw ? wornPose(weapon) : null;
    if (draw && worn) {
      // The draw: from where the weapon is worn into the hold, the right hand on it first, the left joining it late.
      tmp.dp.copy(v.root.position);
      tmp.dq.copy(v.root.quaternion);
      tmp.de.set(worn.turn[0], worn.turn[1], worn.turn[2], 'YXZ');
      // The worn place is the grip's: the root sits back from it by the hold's grip, turned as worn.
      v.root.quaternion.setFromEuler(tmp.de);
      v.root.position.set(...worn.at).sub(tmp.t.set(...hold.right).applyQuaternion(v.root.quaternion)).lerp(tmp.dp, draw.t);
      v.root.quaternion.slerp(tmp.dq, draw.t);
      v.root.updateMatrixWorld(true);
      if (!draw.twoHands) {
        this.reachArms(v, avatar, hold, 1);
        return;
      }
    }
    if (weapon === Weapon.Rifle) {
      // Working the bolt: the handle turns up, draws back and runs home, and the right hand leaves the grip to ride it.
      v.shotAge += dt * this.timeScale;
      const pose = boltPose(v.shotAge);
      const bolt = (v.bolt ??= v.guns[Weapon.Rifle]!.getObjectByName('sniper-bolt') ?? null);
      if (bolt) {
        v.boltHome ??= bolt.position.z;
        bolt.position.z = v.boltHome + pose.back;
        // The handle is on the right (+X): turning about +Z lifts it.
        bolt.rotation.z = pose.turn;
      }
      if (pose.hand > 0) {
        const r = Math.hypot(SNIPER_KNOB[0], SNIPER_KNOB[1]);
        const a = Math.atan2(SNIPER_KNOB[1], SNIPER_KNOB[0]) + pose.turn;
        const knob: Vec3 = [r * Math.cos(a), r * Math.sin(a), SNIPER_KNOB[2] + pose.back];
        // The knob is where the gun's bolt sits now (ADS shifts the whole gun; the knob goes with it).
        const shift = hold === base ? [0, 0, 0] : [hold.right[0] - base.right[0], hold.right[1] - base.right[1], hold.right[2] - base.right[2]];
        const h = pose.hand;
        const right: Vec3 = [hold.right[0] + (knob[0] + shift[0]! - hold.right[0]) * h, hold.right[1] + (knob[1] + shift[1]! - hold.right[1]) * h, hold.right[2] + (knob[2] + shift[2]! - hold.right[2]) * h];
        this.reachArms(v, avatar, { ...hold, right });
        return;
      }
      this.reachArms(v, avatar, hold);
      return;
    }
    if (weapon === Weapon.Shotgun) {
      // The rack: the pump slides back along the bore and home again, and the left hand rides it.
      v.shotAge += dt * this.timeScale;
      const back = rackOffset(v.shotAge);
      const action = (v.action ??= v.guns[Weapon.Shotgun]!.getObjectByName(SHOTGUN_ACTION) ?? null);
      if (action) {
        v.actionHome ??= action.position.z;
        action.position.z = v.actionHome + back / SHOTGUN_SCALE;
      }
      this.reachArms(v, avatar, back ? { ...hold, left: [hold.left[0], hold.left[1], hold.left[2] + back] } : hold);
      return;
    }
    this.reachArms(v, avatar, hold);
  }

  /**
   * A grenade or a Molotov in the right hand (throw-pose.ts): held at the chest, cocked back behind the head while Fire
   * is held, whipped over the top on the throw. Gone from the hand from the release until the next one comes out.
   */
  private throwPose(v: View, avatar: THREE.Object3D, weapon: number, pitch: number, reloading: boolean, dt: number): void {
    v.flash.visible = false;
    v.wind = Math.max(0, Math.min(1, (v.wind ?? 0) + ((v.winding && !reloading ? dt : -dt) * this.timeScale) / THROW_WIND_TIME));
    v.throwAge = (v.throwAge ?? Infinity) + dt * this.timeScale;
    const hands = throwHands(v.wind, v.throwAge);
    v.root.position.set(...THROW_PIVOT);
    // The throw follows the aim up and down, half as much as a gun does.
    v.root.rotation.set(pitch * 0.5, 0, 0, 'YXZ');
    const item = v.guns[weapon]!;
    item.visible = hands.holding && !reloading && avatar.visible;
    item.position.set(hands.right[0] + THROW_PALM[0], hands.right[1] + THROW_PALM[1], hands.right[2] + THROW_PALM[2]);
    // A bottle is held round the body, neck up and tipped back; the grenade sits in the palm, spoon under the fingers.
    item.rotation.set(weapon === Weapon.Molotov ? 0.5 : 0.2, 0, weapon === Weapon.Molotov ? -0.25 : 0);
    if (!avatar.visible) return;
    v.arms ??= this.findArms(avatar);
    if (!v.arms) return;
    avatar.updateMatrixWorld(true);
    v.spine ??= (avatar.getObjectByName('Bip01_Spine1') as THREE.Bone | undefined) ?? null;
    if (v.spine) {
      // The chest coils back to the right as the arm cocks, and unwinds through the throw.
      avatar.getWorldQuaternion(tmp.pq);
      bendBone(v.spine, v.bend, tmp.v0.set(0, 1, 0).applyQuaternion(tmp.pq), -hands.twist * THROW_TWIST);
    }
    v.root.updateMatrixWorld(true);
    const hold: Hold = { pivot: THROW_PIVOT, right: hands.right, left: hands.left, muzzle: hands.right, grip: THROW_GRIP, curl: [hands.holding ? 1.15 : 0.35, 0.25], flash: 0 };
    this.reachArms(v, avatar, hold);
  }

  /** Fire held with a grenade or Molotov out (or let go): the arm cocks back, or comes forward again without a throw. */
  windUp(id: number, on: boolean): void {
    const v = this.views.get(id);
    if (v) v.winding = on;
  }

  /** Every lit Molotov in someone's hand (winding up to throw it): the rag's tip in the world, by player. */
  litRags(): [number, THREE.Vector3][] {
    const out: [number, THREE.Vector3][] = [];
    for (const [id, v] of this.views) {
      if ((v.weapon === DRIVE_BY_SLOT ? v.driveWeapon : v.weapon) !== Weapon.Molotov || !v.winding || !v.avatar.visible) continue;
      const item = v.guns[Weapon.Molotov]!;
      if (!item.visible) continue;
      item.updateWorldMatrix(true, false);
      out.push([id, new THREE.Vector3(0, ThrowModels.RAG_TIP, 0).applyMatrix4(item.matrixWorld)]);
    }
    return out;
  }

  /** A grenade or Molotov thrown: the arm whips through and lets go. */
  threw(id: number): void {
    const v = this.views.get(id);
    if (!v) return;
    v.winding = false;
    v.throwAge = 0;
  }

  /** How far up to the eye this player's gun is, eased (0 the usual hold, 1 looking down the sights). */
  aimedDown(id: number): number {
    const a = this.views.get(id)?.ads ?? 0;
    return a * a * (3 - 2 * a);
  }

  /**
   * Down the sights the head tips forward and over onto the stock (`k` of the way). From the local player's own eye the
   * head is shrunk away instead, so the camera inside it sees the sights and not the inside of the face.
   */
  /**
   * Down the sights (`k`) the head tips onto the stock; `turn` (rad, about the body's up axis) turns it back against a
   * chest the gun turned, so it keeps facing down the aim. Called again after the chest turns, the turn replaces the
   * first call's bend.
   */
  private tipHead(v: View, avatar: THREE.Object3D, k: number, firstPerson: boolean, turn = 0): void {
    v.head ??= (avatar.getObjectByName('Bip01_Head') as THREE.Bone | undefined) ?? null;
    const head = v.head;
    if (!head) return;
    const hide = firstPerson && k > 0.4;
    if (hide !== !!v.headHidden) {
      head.scale.setScalar(hide ? 0.001 : 1);
      v.headHidden = hide;
      // The shrunk head would leave the body's shadow headless: a head-sized shape only the sun's shadow camera draws stands in.
      if (hide && !v.headShadow) {
        v.headShadow = new THREE.Mesh(this.headShadowGeometry, this.headShadowMaterial);
        v.headShadow.name = 'head-shadow';
        v.headShadow.castShadow = true;
        v.headShadow.layers.set(SHADOW_ONLY_LAYER);
        avatar.add(v.headShadow);
      }
      if (v.headShadow) v.headShadow.visible = hide;
    }
    if (hide && v.headShadow) {
      // From the base of the skull up the head bone's own up, in the avatar's frame.
      head.getWorldPosition(tmp.t);
      avatar.worldToLocal(tmp.t);
      v.headShadow.position.set(tmp.t.x, tmp.t.y + HEAD_SHADOW_LIFT, tmp.t.z - 0.02);
    }
    v.headTurned = turn !== 0;
    if (k === 0 && turn === 0 && !v.headBend.bent) return;
    avatar.updateMatrixWorld(true);
    avatar.getWorldQuaternion(tmp.pq);
    // Forward and down onto the comb, then rolled toward the right cheek: one bend about an axis between the two.
    tmp.wq.setFromAxisAngle(tmp.v0.set(-0.55, 0, -0.85).normalize().applyQuaternion(tmp.pq), 0.3 * k);
    if (turn !== 0) tmp.wq.premultiply(tmp.g4.setFromAxisAngle(tmp.v0.set(0, 1, 0).applyQuaternion(tmp.pq), turn));
    bendBoneBy(head, v.headBend, tmp.wq);
    if (k === 0 && turn === 0) v.headBend.bent = false;
  }

  /**
   * Both hands on a basketball instead of a weapon (guns hidden): at the chest with `lift` 0, rising to the set point
   * over the forehead at 1, the right hand sliding under and behind the ball for the shot. Matches the client's
   * heldBall(), so the ball sits between the palms.
   */
  ball(id: number, avatar: THREE.Object3D, lift: number): void {
    const v = this.view(id, avatar);
    if (v.weapon !== -1) {
      v.weapon = -1;
      v.guns.forEach((g) => (g.visible = false));
      if (v.spear) v.spear.gun.visible = false;
      if (v.rod) v.rod.group.visible = false;
    }
    v.flash.visible = false;
    v.root.position.set(0, 0, 0);
    v.root.rotation.set(0, 0, 0);
    if (!avatar.visible) return;
    v.arms ??= this.findArms(avatar);
    if (!v.arms) return;
    avatar.updateMatrixWorld(true);
    const by = 1.34 + lift * 0.62;
    const bz = -(0.3 - lift * 0.06);
    const k = lift;
    const hold: Hold = {
      pivot: [0, 0, 0],
      right: [0.125 - k * 0.09, by - 0.02 - k * 0.07, bz + 0.03 + k * 0.08],
      left: [-0.125, by - 0.01, bz + 0.02],
      muzzle: [0, by, bz],
      grip: [[-0.2 + k * 0.1, 0.3 + k * 0.6, -0.9 + k * 0.5], [0, 1 - k * 0.6, k * 0.6], [0.2, 0.3, -0.9], [0, 1, 0]],
      curl: [0.35, 0.35],
      flash: 0,
    };
    this.reachArms(v, avatar, hold);
  }

  /**
   * Both arms under a dog held across the chest (no weapon in hand), forearms level under its belly. `push` (0..1)
   * straightens them out and up through a throw.
   */
  cradle(id: number, avatar: THREE.Object3D, push = 0): void {
    const v = this.view(id, avatar);
    if (v.weapon !== -1) {
      v.weapon = -1;
      v.guns.forEach((g) => (g.visible = false));
      if (v.spear) v.spear.gun.visible = false;
      if (v.rod) v.rod.group.visible = false;
    }
    v.flash.visible = false;
    v.root.position.set(0, 0, 0);
    v.root.rotation.set(0, 0, 0);
    if (!avatar.visible) return;
    v.arms ??= this.findArms(avatar);
    if (!v.arms) return;
    avatar.updateMatrixWorld(true);
    const k = Math.max(0, Math.min(1, push));
    const by = CRADLE_HEIGHT + k * 0.42;
    const bz = -(CRADLE_FORWARD + k * 0.3);
    const hold: Hold = {
      pivot: [0, 0, 0],
      right: [CRADLE_SPREAD - k * 0.05, by, bz],
      left: [-CRADLE_SPREAD + k * 0.05, by + 0.03, bz + 0.04],
      muzzle: [0, by, bz],
      // Palms up under the belly, fingers in toward each other, thumbs out; pushed, the fingers come up after it.
      grip: [[-0.45, k * 0.8, -0.9], [1, k * 0.4, 0], [0.45, k * 0.8, -0.9], [-1, k * 0.4, 0]],
      curl: [0.25, 0.25],
      flash: 0,
    };
    this.reachArms(v, avatar, hold);
  }

  /**
   * A driver's sidearm out of the window for this frame: the right arm out along the aim (`yaw` in the world, `pitch`
   * up), the chest twisted part of the way toward it. Call after seatAvatar, which put the hands on the wheel; this
   * takes the right one off it.
   */
  driveBy(id: number, avatar: THREE.Object3D, yaw: number, pitch: number, dt: number, weapon: number = Weapon.Sidearm, reloading = false, stance: DriveByStance = DRIVE_BY_AIMING): void {
    const v = this.view(id, avatar);
    const throwing = weapon === Weapon.Grenade || weapon === Weapon.Molotov;
    if (v.weapon !== DRIVE_BY_SLOT || v.driveWeapon !== weapon) {
      v.weapon = DRIVE_BY_SLOT;
      v.driveWeapon = weapon;
      v.guns.forEach((g, i) => (g.visible = i === weapon));
      if (v.spear) v.spear.gun.visible = false;
      if (v.rod) v.rod.group.visible = false;
    }
    // Which hand: from the aim in the avatar's own frame (it's turned, tipped and scaled with the vehicle).
    avatar.getWorldQuaternion(tmp.pq);
    const cp = Math.cos(pitch);
    // Ready (holding it, not aiming): out over their own sill, low and a little ahead, in the avatar's own frame.
    if (stance.ready) tmp.g.set(...driveByReadyDir(stance.seatSide));
    else tmp.g.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp).applyQuaternion(tmp.wq.copy(tmp.pq).invert());
    const turn = Math.atan2(-tmp.g.x, -tmp.g.z);
    const side = driveByHand(turn);
    const hold = side === 1 ? DRIVE_BY_HOLD : DRIVE_BY_LEFT;
    v.driveBySide = side;
    // A throw: the arm cocks back in toward the shoulder while Fire is held and whips out along the aim on the release.
    let reach: Vec3 | null = null;
    if (throwing) {
      v.flash.visible = false;
      v.wind = Math.max(0, Math.min(1, (v.wind ?? 0) + ((v.winding && !reloading ? dt : -dt) * this.timeScale) / THROW_WIND_TIME));
      v.throwAge = (v.throwAge ?? Infinity) + dt * this.timeScale;
      const w = v.wind * v.wind * (3 - 2 * v.wind);
      const out = v.throwAge < THROW_FOLLOW_OUT ? 0.12 : 0;
      reach = [0, -0.03 + 0.2 * w, -0.6 + 0.46 * w - out];
      const item = v.guns[weapon]!;
      item.visible = throwHands(v.wind, v.throwAge).holding && !reloading && avatar.visible;
      item.position.set(reach[0] - 0.02, reach[1] + 0.02, reach[2] - 0.05);
      item.rotation.set(weapon === Weapon.Molotov ? 0.5 : 0.2, 0, weapon === Weapon.Molotov ? -0.25 : 0);
    } else v.guns[Weapon.Sidearm]!.position.set(...(side === 1 ? DRIVE_BY_PISTOL : DRIVE_BY_PISTOL_LEFT));
    if (!throwing) v.flash.position.set(...hold.muzzle);
    v.flashAge += dt;
    v.flash.visible = !throwing && v.flashAge < FLASH_LIFE && avatar.visible;
    if (v.flash.visible) {
      const k = DRIVE_BY_HOLD.flash * (1 - v.flashAge / FLASH_LIFE * 0.5);
      v.flash.scale.set(k, k, k * 1.4);
    }
    if (!avatar.visible) return;
    v.arms ??= this.findArms(avatar);
    if (!v.arms) return;
    avatar.updateMatrixWorld(true);
    v.spine ??= (avatar.getObjectByName('Bip01_Spine1') as THREE.Bone | undefined) ?? null;
    if (v.spine) bendBone(v.spine, v.bend, tmp.v0.set(0, 1, 0).applyQuaternion(tmp.pq), Math.max(-DRIVE_BY_TWIST_MAX, Math.min(DRIVE_BY_TWIST_MAX, turn * (stance.ready ? DRIVE_BY_READY_TWIST : DRIVE_BY_TWIST))));
    const arm = v.arms.find((a) => a.side === side);
    if (!arm) return;
    // The gun pivots on the shooting shoulder, pointing along the aim: at full stretch out of their own window, the
    // elbow bent to keep it inside the glasshouse forward, back or across the cabin, and resting on the sill held ready.
    // Never past the arm's own length, or the hand stops short and the gun floats ahead of it.
    const armLength = arm.upper.getWorldPosition(tmp.s).distanceTo(arm.fore.getWorldPosition(tmp.e)) + tmp.e.distanceTo(arm.hand.getWorldPosition(tmp.h));
    // (In the avatar's own frame, where the gun root sits: it's scaled with the character.)
    const stretch = Math.min(driveByReach(turn, stance), (armLength / avatar.getWorldScale(tmp.t).x) * DRIVE_BY_FULL_STRETCH);
    v.root.position.copy(avatar.worldToLocal(arm.upper.getWorldPosition(tmp.t)));
    tmp.v0.copy(tmp.g).normalize().multiplyScalar(stretch - DRIVE_BY_ARM);
    v.root.position.add(tmp.v0);
    // Aiming, the gun comes up toward the eye line (over the wheel ahead, the seat back behind), so it's in view from
    // the camera just behind the head; held ready it rests on the sill.
    if (!stance.ready) v.root.position.y += DRIVE_BY_EYE_LINE;
    driveByMatrix.lookAt(tmp.s.set(0, 0, 0), tmp.g, tmp.h.set(0, 1, 0));
    v.root.quaternion.setFromRotationMatrix(driveByMatrix);
    v.root.updateMatrixWorld(true);
    this.reachArms(v, avatar, reach ? { ...hold, right: reach, left: reach } : hold, side);
  }

  /** Two-bone IK for the arms onto `hold` (in the gun root's frame); `only` limits it to one side. */
  private reachArms(v: View, avatar: THREE.Object3D, hold: Hold, only?: 1 | -1): void {
    for (const arm of v.arms ?? []) {
      if (only && arm.side !== only) continue;
      const local = arm.side === 1 ? hold.right : hold.left;
      tmp.t.set(...local);
      v.root.localToWorld(tmp.t);
      arm.upper.getWorldPosition(tmp.s);
      arm.fore.getWorldPosition(tmp.e);
      arm.hand.getWorldPosition(tmp.h);
      const a = tmp.s.distanceTo(tmp.e);
      const b = tmp.e.distanceTo(tmp.h);
      // Elbows hang down and out to their own side, a little back.
      tmp.pole.set(arm.side * 0.7, -1, 0.35).transformDirection(avatar.matrixWorld);
      const { elbow, reach } = solveElbow(tmp.s, tmp.t, a, b, tmp.pole, new THREE.Vector3());
      aimBone(arm.upper, tmp.e, elbow);
      arm.hand.getWorldPosition(tmp.h);
      arm.fore.getWorldPosition(tmp.e);
      aimBone(arm.fore, tmp.h, reach);
      if (arm.finger && arm.thumb) {
        const [rf, rt, lf, lt] = hold.grip;
        v.root.getWorldQuaternion(tmp.pq);
        tmp.v0.set(...(arm.side === 1 ? rf : lf)).normalize().applyQuaternion(tmp.pq);
        tmp.v1.set(...(arm.side === 1 ? rt : lt)).normalize().applyQuaternion(tmp.pq);
        turnHand(arm, tmp.v0, tmp.v1);
        curlFingers(arm, hold.curl[arm.side === 1 ? 0 : 1]);
      }
    }
  }

  /**
   * A diver's speargun for this frame, in place of a gun: held out ahead in the right hand at arm's length
   * along the aim, the left arm trailing at the side. After a shot it kicks, then the diver draws it in, a
   * fresh shaft slides into the track and the left hand pulls the band back to the notch (speargunPose).
   * Call after the swim clips have run; the arm IK overrides only the arms, so the legs keep kicking.
   */
  speargun(id: number, avatar: THREE.Object3D, pitch: number | null, dt: number): void {
    const v = this.view(id, avatar);
    if (v.weapon !== SPEARGUN_SLOT) {
      v.weapon = SPEARGUN_SLOT;
      v.guns.forEach((g) => (g.visible = false));
    }
    v.flash.visible = false;
    v.spear ??= this.buildSpeargun(v);
    v.spear.gun.visible = true;
    v.spearAge += dt * this.timeScale;
    const pose = speargunPose(v.spearAge);
    // A remote diver's gun follows the shot it fired, then settles level.
    const aim = pitch ?? v.spearPitch * Math.max(0, 1 - v.spearAge / 2);
    v.spear.shaft.visible = pose.shaft !== null;
    v.spear.shaft.position.z = SPEARGUN.muzzleZ - 0.25 + (1 - (pose.shaft ?? 1)) * -0.7;
    v.spear.band.scale.z = pose.band;
    if (!avatar.visible) return;
    v.arms ??= this.findArms(avatar);
    if (!v.arms) return;
    avatar.updateMatrixWorld(true);
    const [right, left] = v.arms;
    // The gun root sits at the right wrist: out from the shoulder along the aim, nearer the chest while loading.
    right!.upper.getWorldPosition(tmp.s);
    avatar.worldToLocal(tmp.s);
    const reach = 0.5 - 0.22 * pose.tuck - 0.05 * pose.kick;
    const p = aim + 0.25 * pose.kick;
    v.root.position.set(tmp.s.x - 0.04 * pose.tuck, tmp.s.y - 0.05 - 0.1 * pose.tuck, tmp.s.z).addScaledVector(tmp.v0.set(0, Math.sin(p), -Math.cos(p)), reach);
    v.root.rotation.set(p, 0.12 * pose.tuck, 0, 'YXZ');
    v.root.updateMatrixWorld(true);
    // Right hand round the pistol grip; the left either on the band or trailing back along the body.
    this.reachWorld(right!, avatar, v.root.localToWorld(tmp.t.set(0, 0, 0)), v.root, [[-0.25, -0.55, -0.8], [0, 1, 0]], 0.95);
    if (pose.pull !== null) {
      const z = SPEARGUN.muzzleZ + pose.pull * SPEARGUN.bandLength * pose.band;
      this.reachWorld(left!, avatar, v.root.localToWorld(tmp.t.set(-0.06, 0.1, z - 0.05)), v.root, [[0.3, -0.3, 0.9], [0, 1, 0]], 0.9);
    } else {
      // Down along the body toward the hip, whether the clip has the diver upright (treading) or flat (finning).
      v.pelvis ??= (avatar.getObjectByName('Bip01_Pelvis') as THREE.Bone | undefined) ?? null;
      left!.upper.getWorldPosition(tmp.t);
      if (v.pelvis) {
        v.pelvis.getWorldPosition(tmp.v1);
        right!.upper.getWorldPosition(tmp.e);
        tmp.v1.sub(tmp.e.add(tmp.t).multiplyScalar(0.5)).normalize();
      } else tmp.v1.set(0, -1, 0).transformDirection(avatar.matrixWorld);
      tmp.t.addScaledVector(tmp.v1, 0.5).add(tmp.e.set(-0.07, 0, 0).transformDirection(avatar.matrixWorld).multiplyScalar(0.07));
      this.reachWorld(left!, avatar, tmp.t, avatar, [[0, -1, 0.2], [0, 0, -1]], 0.3);
    }
  }

  /** A spear shot from this diver: the kick and the reload play from now. `pitch` is where it went. */
  spearFired(id: number, pitch: number): void {
    const v = this.views.get(id);
    if (!v) return;
    v.spearAge = 0;
    v.spearPitch = pitch;
  }

  /** The speargun's muzzle in the world, for a diver holding one now (null otherwise). */
  spearMuzzle(id: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const v = this.views.get(id);
    if (!v?.spear?.gun.visible || v.weapon !== SPEARGUN_SLOT) return null;
    v.root.updateMatrixWorld(true);
    return v.spear.gun.localToWorld(out.set(0, SPEARGUN.shaftY, SPEARGUN.muzzleZ));
  }

  private buildSpeargun(v: View): { gun: THREE.Group; shaft: THREE.Mesh; band: THREE.Mesh } {
    const gun = new THREE.Group();
    gun.name = 'speargun';
    // The grip sits in the palm, like the sidearm's: ahead of the wrist and above it.
    gun.position.set(-0.03, 0.05, -0.05);
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      gun.add(m);
      return m;
    };
    mesh(this.speargunParts.wood, this.teak);
    mesh(this.speargunParts.fittings, this.polymer);
    const shaft = mesh(this.speargunParts.shaft, this.steel);
    shaft.position.y = SPEARGUN.shaftY;
    const band = mesh(this.speargunParts.band, this.latex);
    band.position.set(0, SPEARGUN.shaftY, SPEARGUN.muzzleZ);
    v.root.add(gun);
    return { gun, shaft, band };
  }

  /**
   * A fishing rod in place of a gun: the grip in the right hand at the hip, the left hand up the blank, the rod pointing out
   * ahead and up (`pose` tips it back for a cast, lifts it in a fight and bends the blank toward the line). Call after the
   * clips (and after a seat's pose); the IK overrides only the arms.
   */
  rod(id: number, avatar: THREE.Object3D, pose: RodPose): void {
    const v = this.view(id, avatar);
    if (v.weapon !== ROD_SLOT) {
      v.weapon = ROD_SLOT;
      v.guns.forEach((g) => (g.visible = false));
      if (v.spear) v.spear.gun.visible = false;
    }
    v.flash.visible = false;
    v.rod ??= this.buildRod(v);
    v.rod.group.visible = true;
    if (!avatar.visible) return;
    v.arms ??= this.findArms(avatar);
    if (!v.arms) return;
    avatar.updateMatrixWorld(true);
    const [right, left] = v.arms;
    right!.upper.getWorldPosition(tmp.s);
    avatar.worldToLocal(tmp.s);
    // Ready: the butt at the right hip, the rod 40 degrees up. A cast swings it back past upright; a fight lifts it.
    const pitch = 0.7 + pose.lift + pose.back * 1.55;
    v.root.position.set(tmp.s.x - 0.12, tmp.s.y - 0.42 + pose.back * 0.25, tmp.s.z - 0.22 + pose.back * 0.12);
    v.root.rotation.set(pitch, pose.turn, 0, 'YXZ');
    // The blank bows toward the line: each length turns down a little more than the last.
    v.rod.joints.forEach((j, i) => (j.rotation.x = -pose.bend * (0.12 + 0.16 * i)));
    v.root.updateMatrixWorld(true);
    this.reachWorld(right!, avatar, v.root.localToWorld(tmp.t.set(0, -0.02, -0.12)), v.root, [[0, -1, -0.2], [0, 0, -1]], 0.95);
    this.reachWorld(left!, avatar, v.root.localToWorld(tmp.t.set(0, -0.02, -ROD_GRIP - 0.05)), v.root, [[0, -1, 0.2], [0, 0, -1]], 0.9);
  }

  /** The rod tip in the world (where the line leaves), for an angler holding one now; null otherwise. */
  rodTip(id: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const v = this.views.get(id);
    if (!v?.rod?.group.visible || v.weapon !== ROD_SLOT) return null;
    v.root.updateMatrixWorld(true);
    return v.rod.tip.getWorldPosition(out);
  }

  private buildRod(v: View): { group: THREE.Group; joints: THREE.Group[]; tip: THREE.Object3D } {
    this.rodParts ??= rodGeometry();
    const parts = this.rodParts;
    const group = new THREE.Group();
    group.name = 'fishing-rod';
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    add(group, parts.grip, this.cork);
    add(group, parts.reel, this.steel);
    add(group, parts.seat, this.polymer);
    const joints: THREE.Group[] = [];
    let parent: THREE.Object3D = group;
    let at = -ROD_GRIP;
    ROD_LENGTHS.forEach((length, i) => {
      const joint = new THREE.Group();
      joint.position.z = at;
      parent.add(joint);
      add(joint, parts.blanks[i]!, this.blank);
      joints.push(joint);
      parent = joint;
      at = -length;
    });
    const tip = new THREE.Object3D();
    tip.position.z = -ROD_LENGTHS[2];
    parent.add(tip);
    v.root.add(group);
    return { group, joints, tip };
  }

  /** Two-bone IK of one arm to a world point, the hand turned by `grip` (fingers, thumb side) in `frame`'s axes and its fingers curled. */
  private reachWorld(arm: Arm, avatar: THREE.Object3D, target: THREE.Vector3, frame: THREE.Object3D, grip: [Vec3, Vec3], curl: number): void {
    const goal = tmp.g.copy(target);
    arm.upper.getWorldPosition(tmp.s);
    arm.fore.getWorldPosition(tmp.e);
    arm.hand.getWorldPosition(tmp.h);
    const a = tmp.s.distanceTo(tmp.e);
    const b = tmp.e.distanceTo(tmp.h);
    tmp.pole.set(arm.side * 0.7, -1, 0.35).transformDirection(avatar.matrixWorld);
    const { elbow, reach } = solveElbow(tmp.s, goal, a, b, tmp.pole, new THREE.Vector3());
    aimBone(arm.upper, tmp.e, elbow);
    arm.hand.getWorldPosition(tmp.h);
    arm.fore.getWorldPosition(tmp.e);
    aimBone(arm.fore, tmp.h, reach);
    if (arm.finger && arm.thumb) {
      frame.getWorldQuaternion(tmp.pq);
      tmp.v0.set(...grip[0]).normalize().applyQuaternion(tmp.pq);
      tmp.v1.set(...grip[1]).normalize().applyQuaternion(tmp.pq);
      turnHand(arm, tmp.v0, tmp.v1);
      curlFingers(arm, curl);
    }
  }

  /** The muzzle's world position for a player's gun, or null before the avatar has one. */
  muzzle(id: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const v = this.views.get(id);
    if (!v) return null;
    v.root.updateMatrixWorld(true);
    const hold = v.weapon === DRIVE_BY_SLOT ? (v.driveBySide === -1 ? DRIVE_BY_LEFT : DRIVE_BY_HOLD) : v.aimed ?? HOLDS[v.weapon] ?? HOLDS[0]!;
    return v.root.localToWorld(out.set(...hold.muzzle));
  }

  /** Which way a player's gun points in the world (unit, along its root's -Z), or null before the avatar has one. */
  pointing(id: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const v = this.views.get(id);
    if (!v) return null;
    v.root.updateMatrixWorld(true);
    return out.set(0, 0, -1).transformDirection(v.root.matrixWorld);
  }

  /** Debug: puts a swing `age` seconds in. */
  swingTo(id: number, age: number): void {
    const v = this.views.get(id);
    if (v) v.swingAge = age;
  }

  /** Screenshots only (with timeScale 0): holds a draw from the holster at this many seconds in. */
  drawTo(id: number, age: number): void {
    const v = this.views.get(id);
    if (v) v.drawAge = age;
  }

  /** A melee swing starting: the wind-up, the whip through and the follow-through play from now. */
  swing(id: number): void {
    const v = this.views.get(id);
    if (v) v.swingAge = 0;
  }

  /** A shot from this player's gun: flash at the muzzle, and the shared light if this tier has it. */
  fire(id: number): void {
    const v = this.views.get(id);
    if (!v) return;
    // A shotgun's nine pellets come as nine shots at once: one rack for them.
    if (v.shotAge > 0.05) v.shotAge = 0;
    v.flashAge = 0;
    v.flash.rotation.z = Math.random() * Math.PI;
    if (this.light && v.avatar.visible) {
      this.muzzle(id, this.light.position);
      this.light.intensity = 6;
    }
  }

  /**
   * Draws the sidearm once, far under the world, so its geometry is on the GPU before the first officer carries it. Officers
   * walk the streets from the start now, and a first draw mid-game reads as a hitch and as GPU memory that seems to grow.
   */
  async warm(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, hurry: Hurry = (draw) => draw()): Promise<void> {
    const holder = new THREE.Group();
    holder.position.y = -1000;
    const id = -1;
    const v = this.view(id, holder);
    v.guns[Weapon.Sidearm]!.visible = true;
    scene.add(holder);
    await renderer.compileAsync(holder, camera, scene).catch((e: unknown) => console.warn('weapon warm-up failed', e));
    // With every shader built at once, so a background build can't skip the gun in these frames.
    await hurry(() => framesDrawn(renderer, 2));
    scene.remove(holder);
    this.remove(id);
  }

  /** Fades the shared light; call once a frame. */
  update(dt: number): void {
    if (this.light) this.light.intensity = Math.max(0, this.light.intensity - dt * 120);
  }

  remove(id: number): void {
    const v = this.views.get(id);
    if (!v) return;
    if (v.headHidden && v.head) v.head.scale.setScalar(1);
    v.headShadow?.removeFromParent();
    v.avatar.remove(v.root);
    releaseClone(v.root);
    this.views.delete(id);
  }

  dispose(): void {
    for (const id of [...this.views.keys()]) this.remove(id);
    this.pistol.frame.dispose();
    this.pistol.slide.dispose();
    this.rifle.stock.dispose();
    this.rifle.metal.dispose();
    this.sniper?.body.dispose();
    this.sniper?.bolt?.dispose();
    this.sniperMaterial?.dispose();
    for (const g of this.flatGuns.values()) g.dispose();
    this.flatGunMaterial?.dispose();
    this.bat.dispose();
    if (this.rodParts) for (const g of [this.rodParts.grip, this.rodParts.reel, this.rodParts.seat, ...this.rodParts.blanks]) g.dispose();
    this.cork.dispose();
    this.blank.dispose();
    this.c4Geometry.dispose();
    this.mineGeometry.dispose();
    this.chargeMaterial.dispose();
    this.remoteGeometry.dispose();
    this.remoteMaterial.dispose();
    this.sword.blade.dispose();
    this.sword.hilt.dispose();
    this.sword.grip.dispose();
    for (const g of Object.values(this.speargunParts)) g.dispose();
    for (const m of [this.polymer, this.steel, this.composite, this.ash, this.blade, this.leather, this.teak, this.latex]) m.dispose();
    this.flashGeometry.dispose();
    this.headShadowGeometry.dispose();
    this.headShadowMaterial.dispose();
    this.reticle?.geometry.dispose();
    this.reticle?.material.map?.dispose();
    this.reticle?.material.dispose();
    this.flashMaterial.dispose();
    this.throwModels.dispose();
    this.mortarParts.dispose();
    this.light?.dispose();
  }
}

/**
 * A spinning rod, built in code along -Z from the butt: a cork grip, a reel seat with the reel hanging under it, and the
 * blank in three tapering lengths (each starts at its own origin, so they hinge where they meet), with a guide ring
 * near the end of each.
 */
export function rodGeometry(): { grip: THREE.BufferGeometry; reel: THREE.BufferGeometry; seat: THREE.BufferGeometry; blanks: THREE.BufferGeometry[] } {
  const along = (g: THREE.BufferGeometry, from: number, length: number): THREE.BufferGeometry => g.rotateX(-Math.PI / 2).translate(0, 0, from - length / 2);
  const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => (g.index ? g.toNonIndexed() : g);
  const grip = along(new THREE.CylinderGeometry(0.016, 0.018, ROD_GRIP, 10), 0, ROD_GRIP);
  const seat = along(new THREE.CylinderGeometry(0.013, 0.013, 0.1, 8), -0.1, 0.1);
  // The reel: a spool under the seat on a short stem, with its handle on the left.
  const spool = new THREE.CylinderGeometry(0.035, 0.035, 0.045, 14).rotateZ(Math.PI / 2).translate(0, -0.075, -0.15);
  const stem = new THREE.BoxGeometry(0.01, 0.06, 0.02).translate(0, -0.04, -0.15);
  const handle = new THREE.BoxGeometry(0.05, 0.006, 0.006).translate(-0.045, -0.075, -0.15);
  const reel = mergeGeometries([flat(spool), flat(stem), flat(handle)])!;
  const radii = [0.011, 0.0075, 0.0048, 0.0022];
  const blanks = ROD_LENGTHS.map((length, i) => {
    const blank = along(new THREE.CylinderGeometry(radii[i + 1]!, radii[i]!, length, 6), 0, length);
    const ring = new THREE.TorusGeometry(0.012 - i * 0.002, 0.0015, 4, 10).translate(0, -0.016 + i * 0.002, -length + 0.05);
    return mergeGeometries([flat(blank), flat(ring)])!;
  });
  return { grip, reel, seat, blanks };
}
