import * as THREE from 'three/webgpu';

/** One texture on the GPU, as the renderer's memory info counts it. */
export interface TextureEntry {
  bytes: number;
  width: number;
  height: number;
  /** The texture's name, its image's file name, or the first mesh/material found using it. */
  label: string;
  /** Render target attachments (shadow maps, post passes, reflections) rather than loaded images. */
  target: boolean;
  /** The texture's class (Texture, DataTexture, FramebufferTexture, DepthTexture...). */
  kind: string;
}

interface InfoLike {
  createTexture(t: THREE.Texture): void;
  destroyTexture(t: THREE.Texture): void;
  memoryMap: WeakMap<object, unknown>;
  _getTextureMemorySize(t: THREE.Texture): number;
}

/** Block-compressed formats that pack a 4x4 block into 8 bytes; every other compressed format three loads uses 16. */
const EIGHT_BYTE_BLOCKS = new Set<number>([
  THREE.RGB_S3TC_DXT1_Format, THREE.RGBA_S3TC_DXT1_Format, THREE.RGB_ETC1_Format, THREE.RGB_ETC2_Format,
  THREE.RED_RGTC1_Format, THREE.SIGNED_RED_RGTC1_Format, THREE.R11_EAC_Format, THREE.SIGNED_R11_EAC_Format,
  THREE.RGB_PVRTC_4BPPV1_Format, THREE.RGBA_PVRTC_4BPPV1_Format,
]);

/**
 * GPU bytes of a block-compressed texture (KTX2, DDS...), which three's memory info counts as 1 byte each. The transcoded
 * mip levels carry their own data, whose length is exactly what's uploaded; without it, blocks x block size per level.
 */
export function compressedTextureBytes(t: THREE.Texture): number {
  const mips = (t.mipmaps ?? []) as { data?: ArrayBufferView; width?: number; height?: number }[];
  const img = t.image as { width?: number; height?: number; depth?: number } | undefined;
  const layers = (t as { isCubeTexture?: boolean }).isCubeTexture ? 6 : Math.max(1, img?.depth ?? 1);
  const block = EIGHT_BYTE_BLOCKS.has(t.format as number) ? 8 : 16;
  const levels = mips.length > 0 ? mips : [{ width: img?.width ?? 1, height: img?.height ?? 1 }];
  let bytes = 0;
  for (const m of levels) {
    if (m.data) bytes += m.data.byteLength;
    else bytes += Math.ceil((m.width ?? 1) / 4) * Math.ceil((m.height ?? 1) / 4) * block * layers;
  }
  return bytes;
}

/**
 * Keeps a list of the textures the renderer has on the GPU and the bytes it counts for each (renderer.info.memory), so a
 * texture budget that's over can say which textures are the cost. Debug only: it reads, never changes, what's uploaded.
 */
export function trackTextures(renderer: THREE.WebGPURenderer): { list(scene: THREE.Object3D): TextureEntry[] } {
  const info = renderer.info as unknown as InfoLike;
  // three counts each compressed texture as 1 byte, which would make KTX2 look free in every texture budget.
  const size = info._getTextureMemorySize.bind(info);
  info._getTextureMemorySize = (t) => ((t as { isCompressedTexture?: boolean }).isCompressedTexture ? compressedTextureBytes(t) : size(t));
  const live = new Set<THREE.Texture>();
  const create = info.createTexture.bind(info);
  const destroy = info.destroyTexture.bind(info);
  info.createTexture = (t) => { create(t); live.add(t); };
  info.destroyTexture = (t) => { destroy(t); live.delete(t); };
  return {
    list(scene) {
      const users = new Map<THREE.Texture, string>();
      scene.traverse((o) => {
        const mats = (o as THREE.Mesh).material;
        if (!mats) return;
        for (const m of Array.isArray(mats) ? mats : [mats]) {
          for (const v of Object.values(m)) {
            if (v instanceof THREE.Texture && !users.has(v)) users.set(v, `${o.name || o.type}/${m.name || m.type}`);
          }
        }
      });
      const out: TextureEntry[] = [];
      for (const t of live) {
        const bytes = Number(info.memoryMap.get(t) ?? 0);
        const img = t.image as { width?: number; height?: number; src?: string } | undefined;
        const file = typeof img?.src === 'string' ? img.src.split('/').pop() ?? '' : '';
        out.push({
          bytes,
          width: img?.width ?? 0,
          height: img?.height ?? 0,
          label: t.name || file || users.get(t) || rtName(t) || '?',
          target: Boolean((t as { isRenderTargetTexture?: boolean }).isRenderTargetTexture),
          kind: kindOf(t),
        });
      }
      return out.sort((a, b) => b.bytes - a.bytes);
    },
  };
}

/** A texture's kind from three's type flags (class names don't survive minifying). */
function kindOf(t: THREE.Texture): string {
  const f = t as unknown as Record<string, unknown>;
  for (const k of ['isFramebufferTexture', 'isDepthTexture', 'isCubeTexture', 'isDataArrayTexture', 'isData3DTexture', 'isDataTexture', 'isCanvasTexture', 'isVideoTexture', 'isCompressedTexture', 'isStorageTexture']) {
    if (f[k]) return k.slice(2, -7) || k;
  }
  return 'Image';
}

/** For a render target's attachment (its depth buffer, say): `rt:` and the name of the target's colour texture. */
function rtName(t: THREE.Texture): string {
  const rt = (t as unknown as { renderTarget?: { texture?: THREE.Texture; width?: number } | null }).renderTarget;
  return rt ? `rt:${rt.texture?.name || '?'}` : '';
}
