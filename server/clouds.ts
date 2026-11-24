/**
 * NASA GIBS VIIRS (NOAA-20) daytime visible-band Cloud Optical Thickness processor.
 *
 * Why: geostationary IR cloud composites cannot distinguish cold land (high latitudes >35°,
 * Tibetan Plateau, winter continents) from high cold cloud tops. NASA GIBS publishes a daily
 * 1 km Level-2 VIIRS Cloud Optical Thickness (COT) retrieval from visible/SWIR bands with
 * zero cold-land, snow, desert, or ocean sun-glint contamination.
 *
 * Pipeline:
 *  1. Probe recent UTC dates (d-1..d-4) at low resolution to find the latest published mosaic.
 *  2. Fetch the 4096×2048 paletted RGBA PNG from NASA GIBS WMS (EPSG:4326).
 *  3. Invert NASA's official MODIS_VIIRS_Cloud_Optical_Thickness colormap (252 entries: 126 ice
 *     phase + 126 liquid phase) back to physical optical depth τ, then map τ → cloud opacity
 *     via Beer-Lambert / two-stream reflectance α = 1 - exp(-(τ / 8)^0.82).
 *  4. Apply a subtle 1 px Gaussian smooth to the opacity channel (removes WMS nearest-neighbour
 *     speckle in broken cumulus without blurring cyclone spirals).
 *  5. Encode a 4096×2048 4:4:4 JPEG with:
 *       R = physical cloud opacity (0..255)
 *       G = polar sunlit validity mask (0..255, feathered over 6° at the winter polar-night edge)
 *       B = 0
 *     so the Earth shader blends day-side VIIRS clouds seamlessly with the night-side 3-hourly IR deck.
 */
import sharp from 'sharp';

const UA = 'OrbitalAtlas/1.0 (live dashboard; contact via repo)';
const W = 4096;
const H = 2048;

// Official NASA GIBS colormap: MODIS_VIIRS_Cloud_Optical_Thickness.xml (v1.3)
// Format: [R, G, B, midpoint tau] — 126 ice-cloud entries + 126 liquid-cloud entries.
const COT_LUT: readonly [number, number, number, number][] = [
  [184, 0, 185, 0.505], [182, 0, 184, 1.019], [180, 0, 183, 1.058], [178, 0, 182, 1.098],
  [176, 0, 181, 1.139], [174, 0, 180, 1.182], [172, 0, 179, 1.227], [170, 0, 178, 1.273],
  [168, 0, 177, 1.321], [166, 0, 176, 1.372], [164, 0, 175, 1.423], [162, 0, 174, 1.478],
  [160, 0, 173, 1.534], [158, 0, 172, 1.591], [156, 0, 171, 1.651], [154, 0, 170, 1.714],
  [152, 0, 169, 1.779], [150, 0, 168, 1.846], [148, 0, 167, 1.915], [146, 0, 166, 1.988],
  [144, 0, 165, 2.063], [142, 0, 165, 2.141], [140, 0, 164, 2.223], [138, 0, 163, 2.306],
  [136, 0, 162, 2.394], [134, 0, 161, 2.485], [132, 0, 160, 2.579], [130, 0, 159, 2.676],
  [128, 0, 158, 2.777], [126, 0, 157, 2.883], [124, 0, 156, 2.992], [122, 0, 155, 3.104],
  [120, 0, 154, 3.222], [118, 0, 153, 3.344], [116, 0, 152, 3.471], [114, 0, 151, 3.602],
  [112, 0, 150, 3.739], [110, 0, 149, 3.88], [108, 0, 148, 4.027], [106, 0, 147, 4.178],
  [104, 0, 146, 4.337], [102, 0, 145, 4.5], [100, 0, 145, 4.671], [97, 0, 147, 4.848],
  [95, 0, 150, 5.031], [92, 0, 152, 5.222], [90, 3, 155, 5.419], [88, 6, 158, 5.624],
  [85, 9, 160, 5.838], [83, 12, 163, 6.059], [80, 15, 165, 6.287], [78, 18, 168, 6.525],
  [76, 22, 171, 6.772], [73, 25, 173, 7.028], [71, 28, 176, 7.294], [69, 31, 179, 7.571],
  [66, 34, 181, 7.857], [64, 37, 184, 8.154], [61, 40, 186, 8.462], [59, 44, 189, 8.783],
  [57, 47, 192, 9.115], [54, 50, 194, 9.46], [52, 53, 197, 9.817], [50, 56, 200, 10.189],
  [47, 59, 202, 10.575], [45, 62, 205, 10.975], [42, 66, 207, 11.39], [40, 69, 210, 11.822],
  [38, 72, 213, 12.268], [35, 75, 215, 12.732], [33, 78, 218, 13.215], [30, 81, 220, 13.715],
  [28, 85, 223, 14.233], [26, 88, 226, 14.771], [23, 91, 228, 15.331], [21, 94, 231, 15.91],
  [19, 97, 234, 16.512], [16, 100, 236, 17.137], [14, 103, 239, 17.786], [11, 107, 241, 18.459],
  [9, 110, 244, 19.157], [7, 113, 247, 19.882], [4, 116, 249, 20.635], [2, 119, 252, 21.416],
  [0, 122, 254, 22.226], [0, 125, 248, 23.067], [0, 129, 242, 23.94], [0, 132, 236, 24.845],
  [0, 135, 230, 25.785], [0, 138, 224, 26.761], [0, 141, 218, 27.773], [0, 144, 212, 28.824],
  [0, 147, 206, 29.915], [0, 151, 200, 31.047], [0, 154, 194, 32.221], [0, 157, 188, 33.44],
  [0, 160, 182, 34.706], [0, 163, 176, 36.019], [0, 166, 170, 37.382], [0, 170, 163, 38.796],
  [0, 173, 157, 40.264], [0, 176, 151, 41.788], [0, 179, 145, 43.368], [0, 182, 139, 45.01],
  [0, 185, 133, 46.712], [0, 188, 127, 48.48], [0, 192, 121, 50.314], [0, 195, 115, 52.218],
  [0, 198, 109, 54.194], [0, 201, 103, 56.245], [0, 204, 97, 58.373], [0, 207, 91, 60.581],
  [0, 210, 85, 62.873], [0, 214, 78, 65.252], [0, 217, 72, 67.721], [0, 220, 66, 70.283],
  [0, 223, 60, 72.942], [0, 226, 54, 75.703], [0, 229, 48, 78.567], [0, 232, 42, 81.54],
  [0, 236, 36, 84.625], [0, 239, 30, 87.826], [0, 242, 24, 91.149], [0, 245, 18, 94.599],
  [0, 248, 12, 98.178], [0, 255, 0, 125.001],
  [255, 255, 0, 0.505], [255, 255, 4, 1.019], [255, 255, 8, 1.058], [255, 255, 12, 1.098],
  [255, 255, 17, 1.139], [255, 255, 21, 1.182], [255, 255, 25, 1.227], [255, 255, 30, 1.273],
  [255, 255, 34, 1.321], [255, 255, 38, 1.372], [255, 255, 42, 1.423], [255, 255, 47, 1.478],
  [255, 255, 51, 1.534], [255, 255, 55, 1.591], [255, 255, 60, 1.651], [255, 255, 64, 1.714],
  [255, 255, 68, 1.779], [255, 255, 72, 1.846], [255, 255, 77, 1.915], [255, 255, 81, 1.988],
  [255, 255, 85, 2.063], [255, 255, 90, 2.141], [255, 255, 94, 2.223], [255, 255, 98, 2.306],
  [255, 255, 102, 2.394], [255, 255, 107, 2.485], [255, 255, 111, 2.579], [255, 255, 115, 2.676],
  [255, 255, 120, 2.777], [255, 255, 124, 2.883], [255, 255, 128, 2.992], [255, 255, 132, 3.104],
  [255, 255, 137, 3.222], [255, 255, 141, 3.344], [255, 255, 145, 3.471], [255, 255, 150, 3.602],
  [255, 255, 154, 3.739], [255, 255, 158, 3.88], [255, 255, 162, 4.027], [255, 255, 167, 4.178],
  [255, 255, 171, 4.337], [255, 255, 175, 4.5], [255, 255, 180, 4.671], [255, 255, 181, 4.848],
  [255, 250, 180, 5.031], [255, 245, 180, 5.222], [255, 240, 180, 5.419], [255, 235, 180, 5.624],
  [255, 230, 180, 5.838], [255, 230, 181, 6.059], [255, 227, 174, 6.287], [255, 224, 169, 6.525],
  [255, 221, 164, 6.772], [255, 218, 159, 7.028], [255, 216, 154, 7.294], [255, 213, 149, 7.571],
  [255, 210, 144, 7.857], [255, 207, 138, 8.154], [255, 205, 133, 8.462], [255, 202, 128, 8.783],
  [255, 199, 123, 9.115], [255, 196, 118, 9.46], [255, 193, 113, 9.817], [255, 191, 108, 10.189],
  [255, 188, 102, 10.575], [255, 185, 97, 10.975], [255, 182, 92, 11.39], [255, 180, 87, 11.822],
  [255, 177, 82, 12.268], [255, 174, 77, 12.732], [255, 171, 72, 13.215], [255, 169, 66, 13.715],
  [255, 166, 61, 14.233], [255, 163, 56, 14.771], [255, 160, 51, 15.331], [255, 157, 46, 15.91],
  [255, 155, 41, 16.512], [255, 152, 36, 17.137], [255, 149, 30, 17.786], [255, 146, 25, 18.459],
  [255, 144, 20, 19.157], [255, 141, 15, 19.882], [255, 138, 10, 20.635], [255, 135, 5, 21.416],
  [255, 133, 2, 22.226], [255, 133, 0, 23.067], [255, 125, 0, 23.94], [255, 118, 0, 24.845],
  [255, 110, 0, 25.785], [255, 103, 0, 26.761], [255, 96, 0, 27.773], [255, 88, 0, 28.824],
  [255, 81, 0, 29.915], [255, 73, 0, 31.047], [255, 66, 0, 32.221], [255, 59, 0, 33.44],
  [255, 51, 0, 34.706], [255, 44, 0, 36.019], [255, 36, 0, 37.382], [255, 29, 0, 38.796],
  [255, 22, 0, 40.264], [255, 14, 0, 41.788], [255, 7, 0, 43.368], [255, 3, 0, 45.01],
  [255, 0, 0, 46.712], [249, 0, 0, 48.48], [243, 0, 0, 50.314], [237, 0, 0, 52.218],
  [232, 0, 0, 54.194], [226, 0, 0, 56.245], [220, 0, 0, 58.373], [215, 0, 0, 60.581],
  [209, 0, 0, 62.873], [203, 0, 0, 65.252], [198, 0, 0, 67.721], [192, 0, 0, 70.283],
  [186, 0, 0, 72.942], [181, 0, 0, 75.703], [175, 0, 0, 78.567], [169, 0, 0, 81.54],
  [164, 0, 0, 84.625], [158, 0, 0, 87.826], [152, 0, 0, 91.149], [147, 0, 0, 94.599],
  [141, 0, 0, 98.178], [135, 0, 0, 125.001],
];

// Precompute exact RGB (24-bit int) -> 8-bit cloud opacity [0..255] via Beer-Lambert curve.
const RGB_TO_OPACITY = new Map<number, number>();
const LUT_OPACITY = new Uint8Array(COT_LUT.length);
for (let i = 0; i < COT_LUT.length; i++) {
  const [r, g, b, tau] = COT_LUT[i];
  const alpha = Math.max(0, Math.min(1, 1 - Math.exp(-Math.pow(tau / 8.0, 0.82))));
  const u8 = Math.round(alpha * 255);
  LUT_OPACITY[i] = u8;
  RGB_TO_OPACITY.set((r << 16) | (g << 8) | b, u8);
}

function nearestOpacity(r: number, g: number, b: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < COT_LUT.length; i++) {
    const dr = COT_LUT[i][0] - r;
    const dg = COT_LUT[i][1] - g;
    const db = COT_LUT[i][2] - b;
    const d = dr * dr + dg * dg + db * db;
    if (d < bestD) {
      bestD = d;
      best = LUT_OPACITY[i];
    }
  }
  return best;
}

function gibsUrl(layer: string, date: string, width: number, height: number) {
  return (
    `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0` +
    `&LAYERS=${layer}&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&CRS=EPSG:4326&BBOX=-90,-180,90,180` +
    `&WIDTH=${width}&HEIGHT=${height}&TIME=${date}`
  );
}

async function fetchBuf(url: string, timeoutMs: number): Promise<Buffer> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'image/png,*/*' }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} from gibs.earthdata.nasa.gov`);
    const ct = res.headers.get('content-type') ?? '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (ct.includes('xml') || buf.length < 512) throw new Error(`unexpected GIBS response (${ct}, ${buf.length} B)`);
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

function utcDateOffset(daysBack: number): string {
  const d = new Date(Date.now() - daysBack * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const GIBS_LAYERS = ['VIIRS_NOAA20_Cloud_Optical_Thickness', 'MODIS_Terra_Cloud_Optical_Thickness'] as const;

/** Fetch and decode the latest daily NASA GIBS VIIRS Cloud Optical Thickness mosaic into a 4K RG JPEG. */
export async function fetchVisibleDayClouds(): Promise<{ body: Buffer; contentType: string }> {
  let chosenLayer: string | null = null;
  let chosenDate: string | null = null;

  // Step 1: fast 512×256 probe across d-1..d-4 to find the most recent published daily mosaic.
  for (const layer of GIBS_LAYERS) {
    for (let daysBack = 1; daysBack <= 4; daysBack++) {
      const date = utcDateOffset(daysBack);
      try {
        const probeBuf = await fetchBuf(gibsUrl(layer, date, 512, 256), 15_000);
        const { data } = await sharp(probeBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        let opaque = 0;
        const total = data.length >> 2;
        for (let i = 3; i < data.length; i += 4) if (data[i] > 127) opaque++;
        if (opaque / total > 0.15) {
          chosenLayer = layer;
          chosenDate = date;
          break;
        }
      } catch {
        // try older date or fallback sensor
      }
    }
    if (chosenLayer) break;
  }
  if (!chosenLayer || !chosenDate) {
    throw new Error('No recent NASA GIBS VIIRS/MODIS Cloud Optical Thickness mosaic available');
  }

  // Step 2: fetch full 4096×2048 paletted PNG for the chosen date.
  const pngBuf = await fetchBuf(gibsUrl(chosenLayer, chosenDate, W, H), 45_000);
  const { data: rgba, info } = await sharp(pngBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;

  // Step 3: decode RGB -> physical cloud opacity (R) and measure per-row coverage for polar validity (G).
  const opacity = Buffer.allocUnsafe(w * h);
  const fallbackCache = new Map<number, number>();
  let northRow = h - 1;
  let southRow = 0;

  for (let y = 0; y < h; y++) {
    let rowOpaque = 0;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const p = rowOff + x;
      const i = p << 2;
      const a = rgba[i + 3];
      if (a <= 16) {
        opacity[p] = 0;
        continue;
      }
      if (a > 127) rowOpaque++;
      const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
      let val = RGB_TO_OPACITY.get(key);
      if (val === undefined) {
        val = fallbackCache.get(key);
        if (val === undefined) {
          val = nearestOpacity(rgba[i], rgba[i + 1], rgba[i + 2]);
          fallbackCache.set(key, val);
        }
      }
      opacity[p] = a >= 250 ? val : Math.round((val * a) / 255);
    }
    if (rowOpaque / w > 0.05) {
      if (y < northRow) northRow = y;
      if (y > southRow) southRow = y;
    }
  }

  // Step 4: gentle Gaussian smoothing on opacity only (eliminates WMS nearest-neighbour cumulus speckle).
  // Use b-w colorspace AND respect returned channel stride so sharp never misaligns the buffer.
  const { data: smoothOpacity, info: smoothInfo } = await sharp(opacity, {
    raw: { width: w, height: h, channels: 1 },
  })
    .toColorspace('b-w')
    .blur(1.05)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const stride = smoothInfo.channels;

  // Step 5: compute smooth polar sunlit validity channel G (feathered over 6° inside any polar-night cutoff).
  const latNorth = 90 - (northRow / h) * 180;
  const latSouth = 90 - (southRow / h) * 180;
  const hasNorthCutoff = latNorth < 86;
  const hasSouthCutoff = latSouth > -86;

  const rgb = Buffer.allocUnsafe(w * h * 3);
  for (let y = 0; y < h; y++) {
    const lat = 90 - ((y + 0.5) / h) * 180;
    const vn = hasNorthCutoff ? smoothstep(latNorth - 0.3, latNorth - 3.8, lat) : 1;
    const vs = hasSouthCutoff ? smoothstep(latSouth + 0.3, latSouth + 3.8, lat) : 1;
    const validU8 = Math.round(vn * vs * 255);
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const p = rowOff + x;
      const o = p * 3;
      rgb[o] = smoothOpacity[p * stride];
      rgb[o + 1] = validU8;
      rgb[o + 2] = 0;
    }
  }

  // 4:4:4 JPEG keeps R (cloud opacity) and G (validity) completely crisp without chroma subsampling bleed.
  const body = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } })
    .jpeg({ quality: 88, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toBuffer();

  console.log(
    `[clouds-day] ${chosenLayer} ${chosenDate}: ${w}×${h} (${(body.length / 1024).toFixed(0)} KB, lat ${latSouth.toFixed(1)}°..${latNorth.toFixed(1)}°)`,
  );
  return { body, contentType: 'image/jpeg' };
}
