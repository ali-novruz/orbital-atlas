/**
 * Image textures decoded off the main thread (createImageBitmap) so 8K maps don't freeze the first frame.
 * Single-channel masks are stored as R8 on the GPU (a quarter of RGBA8).
 */
import { LinearMipmapLinearFilter, LinearFilter, RedFormat, RGFormat, SRGBColorSpace, Texture, type WebGLRenderer } from 'three';

export interface BitmapTexOpts {
  /** 'r' / 'rg' = shaders only read .r / .rg: upload as R8 / RG8. */
  channels?: 'rgba' | 'rg' | 'r';
  srgb?: boolean;
}

/** Compressed source of every bitmap texture (a few MB in total), kept to rebuild the GPU copy after context loss. */
const sources = new WeakMap<Texture, Blob>();
/** Textures whose decoded bitmap was freed after upload: they must be re-decoded if the GL context is restored. */
const released = new Set<Texture>();

// Same orientation as TextureLoader (flipY): image row 0 (north / top) ends up at v = 1. No colour-space conversion,
// like three.js does for same-primaries images (TextureLoader → UNPACK_COLORSPACE_CONVERSION_WEBGL = NONE).
const decode = (blob: Blob) => createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });

export async function loadBitmapTexture(url: string, opts: BitmapTexOpts = {}): Promise<Texture> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
  const blob = await r.blob();
  const t = new Texture((await decode(blob)) as unknown as HTMLImageElement);
  sources.set(t, blob);
  t.flipY = false; // ignored for ImageBitmap; the flip happened at decode
  if (opts.channels === 'r') t.format = RedFormat;
  if (opts.channels === 'rg') t.format = RGFormat;
  if (opts.srgb) t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Upload now and free the decoded ImageBitmap (it holds the full RGBA bitmap in CPU memory).
 * Sampler state (wrap, filters, anisotropy) is applied at upload: configure the texture first.
 */
export function uploadAndRelease(renderer: WebGLRenderer, t: Texture) {
  const img = t.image as unknown;
  if (!(img instanceof ImageBitmap)) throw new Error('uploadAndRelease: texture has no decoded ImageBitmap');
  // three would resize through a canvas, which inherits a stale UNPACK_FLIP_Y and lands upside down.
  const max = renderer.capabilities.maxTextureSize;
  if (img.width > max || img.height > max) throw new Error(`texture ${img.width}×${img.height} exceeds this GPU's ${max} px limit`);
  renderer.initTexture(t);
  // three re-uploads only on needsUpdate / context restore (handled below); keep the dimensions for readers of t.image.
  const { width, height } = img;
  img.close();
  t.image = { width, height } as unknown as HTMLImageElement;
  if (!released.has(t)) {
    released.add(t);
    t.addEventListener('dispose', () => released.delete(t));
  }
}

/**
 * WebGL context loss: three.js restores programs and buffers by itself, but released bitmap textures have nothing left
 * to upload. Rendering is suspended (onSuspend) from loss until every one of them has been decoded and uploaded again.
 */
export function restoreBitmapsOnContextLoss(renderer: WebGLRenderer, onSuspend: (suspended: boolean) => void) {
  const canvas = renderer.domElement;
  canvas.addEventListener('webglcontextlost', () => onSuspend(true));
  canvas.addEventListener('webglcontextrestored', async () => {
    const list = [...released];
    const bitmaps = await Promise.all(
      list.map((t) => {
        const blob = sources.get(t);
        if (!blob) throw new Error('context restore: bitmap texture without a source blob');
        return decode(blob);
      }),
    );
    list.forEach((t, i) => {
      t.image = bitmaps[i] as unknown as HTMLImageElement;
      t.needsUpdate = true;
      uploadAndRelease(renderer, t);
    });
    console.info(`[textures] WebGL context restored: re-uploaded ${list.length} textures`);
    onSuspend(false);
  });
}

/** Resolve on the next animation frame (spreads GPU uploads over frames). */
export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
