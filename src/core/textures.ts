/**
 * Image textures decoded off the main thread (createImageBitmap) so 8K maps don't freeze the first frame.
 * Single-channel masks are stored as R8 on the GPU (a quarter of RGBA8).
 */
import { LinearMipmapLinearFilter, LinearFilter, RedFormat, RGFormat, SRGBColorSpace, Texture, type WebGLRenderer } from 'three';

export interface BitmapTexOpts {
  /** 'r' / 'rg' = shaders only read .r / .rg: upload as R8 / RG8. */
  channels?: 'rgba' | 'rg' | 'r';
  srgb?: boolean;
  /** Decode straight to at most this width (GPU memory cap on lower quality tiers; the file is unchanged). */
  maxWidth?: number;
}

/** Compressed source of every bitmap texture (a few MB in total), kept to rebuild the GPU copy after context loss. */
const sources = new WeakMap<Texture, Blob>();
/** Textures whose decoded bitmap was freed after upload: they must be re-decoded if the GL context is restored. */
const released = new Set<Texture>();

// Same orientation as TextureLoader (flipY): image row 0 (north / top) ends up at v = 1. No colour-space conversion,
// like three.js does for same-primaries images (TextureLoader → UNPACK_COLORSPACE_CONVERSION_WEBGL = NONE).
const decode = (blob: Blob) => createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
/** Capped widths per texture, so a context restore decodes to the same size. */
const capped = new WeakMap<Texture, number>();
async function decodeCapped(blob: Blob, maxWidth: number | undefined): Promise<ImageBitmap> {
  const bmp = await decode(blob);
  if (!maxWidth || bmp.width <= maxWidth) return bmp;
  const h = Math.round((bmp.height * maxWidth) / bmp.width);
  bmp.close();
  return createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: maxWidth, resizeHeight: h, resizeQuality: 'high' });
}

export async function loadBitmapTexture(url: string, opts: BitmapTexOpts = {}): Promise<Texture> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
  const blob = await r.blob();
  const t = new Texture((await decodeCapped(blob, opts.maxWidth)) as unknown as HTMLImageElement);
  sources.set(t, blob);
  if (opts.maxWidth) capped.set(t, opts.maxWidth);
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
 * Upload a large bitmap texture a strip at a time inside a per-frame time budget, then build its mipmaps once, so a
 * 4K / 8K map never lands as one 100–500 ms texSubImage2D (a dropped frame, or seconds on a slow phone). Configure the
 * sampler (filters, wrap, anisotropy, colour space) before calling, and give the texture to a material only after the
 * promise resolves (its pixels arrive over several frames). Same end state as uploadAndRelease.
 */
export interface StripOpts {
  /** Upload time (synchronous texSubImage2D work) allowed per frame before yielding to the next one. */
  budgetMs?: number;
  /** Source pixels per strip, in MB (RGBA). */
  stripMB?: number;
}
/** Behind the boot screen nothing is interactive: bigger strips and a bigger slice per frame finish sooner. */
export const BOOT_STRIPS: StripOpts = { budgetMs: 30, stripMB: 8 };

export async function uploadInStrips(renderer: WebGLRenderer, t: Texture, { budgetMs = 8, stripMB = 2 }: StripOpts = {}): Promise<void> {
  const img = t.image as unknown;
  if (!(img instanceof ImageBitmap)) throw new Error('uploadInStrips: texture has no decoded ImageBitmap');
  const max = renderer.capabilities.maxTextureSize;
  if (img.width > max || img.height > max) throw new Error(`texture ${img.width}×${img.height} exceeds this GPU's ${max} px limit`);
  const { width, height } = img;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const fmt = t.format === RedFormat ? gl.RED : t.format === RGFormat ? gl.RG : gl.RGBA;
  // Strip height from the source size (an ImageBitmap is RGBA whatever the GPU format).
  const rows = Math.max(16, Math.min(height, Math.floor((stripMB * 1048576) / (width * 4))));
  // three allocates the whole mip chain (texStorage2D) and applies the sampler state, without uploading pixels.
  t.image = { width, height } as unknown as HTMLImageElement;
  t.source.dataReady = false;
  renderer.initTexture(t);
  t.source.dataReady = true;
  const glTex = (renderer.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture;
  if (!glTex) throw new Error('uploadInStrips: three did not allocate the texture');
  // Registered before the first strip: a context loss mid-upload re-decodes it from its blob like any other.
  if (!released.has(t)) {
    released.add(t);
    t.addEventListener('dispose', () => released.delete(t));
  }
  let disposed = false;
  const onDispose = () => (disposed = true);
  t.addEventListener('dispose', onDispose);
  // Crops of the decoded bitmap (no re-decode); row y of the bitmap is texture row y (it was flipped at decode).
  // One crop is prepared ahead while the current one uploads: at most two strips exist at a time (iOS keeps
  // ImageBitmaps in the same memory budget as the page).
  const ys: number[] = [];
  for (let y = 0; y < height; y += rows) ys.push(y);
  const crop = (i: number) => createImageBitmap(img, 0, ys[i], width, Math.min(rows, height - ys[i]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  let next: Promise<ImageBitmap> | null = crop(0);
  try {
    let spent = 0;
    for (let i = 0; i < ys.length; i++) {
      const strip = await next!;
      next = i + 1 < ys.length ? crop(i + 1) : null;
      // Only the synchronous upload work counts against the frame's slice.
      if (spent > budgetMs) {
        await nextFrame();
        spent = 0;
      }
      // Disposed (replaced) while uploading, or the context went away: stop; a restore re-uploads from the blob.
      if (disposed || gl.isContextLost()) {
        strip.close();
        return;
      }
      const t0 = performance.now();
      renderer.state.bindTexture(gl.TEXTURE_2D, glTex);
      renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      renderer.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      renderer.state.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, ys[i], width, strip.height, fmt, gl.UNSIGNED_BYTE, strip);
      strip.close();
      spent += performance.now() - t0;
    }
    if (t.generateMipmaps) {
      await nextFrame();
      if (disposed || gl.isContextLost()) return;
      renderer.state.bindTexture(gl.TEXTURE_2D, glTex);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
  } finally {
    // An early return leaves the prepared crop behind: close it once it exists.
    void next?.then((b) => b.close(), () => {});
    t.removeEventListener('dispose', onDispose);
    img.close();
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
    // One texture at a time: a context lost under memory pressure must not get every map decoded at once again.
    const list = [...released];
    let done = 0;
    for (const t of list) {
      if (renderer.getContext().isContextLost()) return; // lost again: the next restore starts over
      if (!released.has(t)) continue; // disposed meanwhile
      const blob = sources.get(t);
      if (!blob) throw new Error('context restore: bitmap texture without a source blob');
      const bmp = await decodeCapped(blob, capped.get(t));
      if (!released.has(t) || renderer.getContext().isContextLost()) {
        bmp.close();
        continue;
      }
      t.image = bmp as unknown as HTMLImageElement;
      t.needsUpdate = true;
      uploadAndRelease(renderer, t);
      done++;
    }
    console.info(`[textures] WebGL context restored: re-uploaded ${done} textures`);
    onSuspend(false);
  });
}

/** Resolve on the next animation frame (spreads GPU uploads over frames). */
export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
