import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, type NodeIO } from '@gltf-transform/core';
import { groundSpeed, facingAlignment, retargetFrame, sourcePose, TARGET_RIG, type RetargetedFrame } from './retarget';

/** Clips baked for the game: output name → Quaternius source file. */
export const CLIPS: Record<string, string> = {
  idle: 'idle.glb',
  walk: 'walk.glb',
  jog: 'jog-fwd.glb',
  sprint: 'sprint.glb',
  drive: 'driving.glb',
};

const FPS = 30;

export interface AnimationEntry {
  file: string;
  clips: Record<string, { duration: number; groundSpeed: number }>;
}

export function animationSourceHash(root: string): string {
  const hash = createHash('sha256');
  for (const file of Object.values(CLIPS)) hash.update(readFileSync(join(root, file)));
  hash.update(readFileSync(new URL('./retarget.ts', import.meta.url)));
  return hash.digest('hex');
}

/** Bakes every clip onto the 14-bone rig into one glb. */
export async function bakeAnimations(io: NodeIO, root: string): Promise<{ bytes: Uint8Array; clips: AnimationEntry['clips'] }> {
  const out = new Document();
  const buffer = out.createBuffer();
  const scene = out.createScene('rig');
  const nodes = new Map<string, ReturnType<Document['createNode']>>();
  for (const bone of TARGET_RIG) {
    const node = out.createNode(bone.name).setTranslation(bone.t);
    nodes.set(bone.name, node);
    if (bone.parent) nodes.get(bone.parent)!.addChild(node);
    else scene.addChild(node);
  }
  const clips: AnimationEntry['clips'] = {};
  for (const [name, file] of Object.entries(CLIPS)) {
    const src = await io.read(join(root, file));
    const animation = src.getRoot().listAnimations()[0];
    if (!animation) throw new Error(`${file} has no animation`);
    let duration = 0;
    for (const channel of animation.listChannels()) duration = Math.max(duration, channel.getSampler()?.getInput()?.getMax([0])[0] ?? 0);
    const bind = sourcePose(src, null, 0);
    const align = facingAlignment(bind);
    const count = Math.max(2, Math.round(duration * FPS) + 1);
    const frames: RetargetedFrame[] = [];
    const times = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const t = Math.min(duration, i / FPS);
      times[i] = t;
      frames.push(retargetFrame(sourcePose(src, animation, t), bind, align));
    }
    const anim = out.createAnimation(name);
    const input = out.createAccessor().setType('SCALAR').setArray(times).setBuffer(buffer);
    for (const bone of TARGET_RIG) {
      const values = new Float32Array(count * 4);
      let previous: number[] | null = null;
      frames.forEach((f, i) => {
        const q = f.rotations.get(bone.name)!.toArray();
        // Keep neighbouring quaternions in the same hemisphere so interpolation takes the short way.
        if (previous && q[0]! * previous[0]! + q[1]! * previous[1]! + q[2]! * previous[2]! + q[3]! * previous[3]! < 0) for (let k = 0; k < 4; k++) q[k] = -q[k]!;
        values.set(q, i * 4);
        previous = q;
      });
      const output = out.createAccessor().setType('VEC4').setArray(values).setBuffer(buffer);
      const sampler = out.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
      anim.addSampler(sampler).addChannel(out.createAnimationChannel().setTargetNode(nodes.get(bone.name)!).setTargetPath('rotation').setSampler(sampler));
    }
    const bob = new Float32Array(count * 3);
    frames.forEach((f, i) => bob.set([TARGET_RIG[0]!.t[0] + f.bodyOffset.x, TARGET_RIG[0]!.t[1] + f.bodyOffset.y, TARGET_RIG[0]!.t[2] + f.bodyOffset.z], i * 3));
    const bobOut = out.createAccessor().setType('VEC3').setArray(bob).setBuffer(buffer);
    const bobSampler = out.createAnimationSampler().setInput(input).setOutput(bobOut).setInterpolation('LINEAR');
    anim.addSampler(bobSampler).addChannel(out.createAnimationChannel().setTargetNode(nodes.get('body')!).setTargetPath('translation').setSampler(bobSampler));
    clips[name] = { duration, groundSpeed: +groundSpeed(frames, 1 / FPS).toFixed(3) };
  }
  return { bytes: await io.writeBinary(out), clips };
}
