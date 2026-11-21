import './style.css';
import { Clock as FrameClock, Texture, TextureLoader, Vector3 } from 'three';
import { Renderer } from './core/renderer';
import { CameraRig } from './core/rig';
import { clock } from './core/clock';
import { moonState, precessionMatrix, siderealAngle, sunVector } from './astro/astro';
import { Earth } from './globe/earth';
import { Atmosphere } from './globe/atmosphere';
import { Sky, type Constellation, type StarCatalog } from './space/sky';
import { Moon, Sun } from './space/bodies';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const R = new Renderer(canvas);
const loader = new TextureLoader();
const res = R.maxTexture >= 8192 ? '8k' : '4k';

function loadTex(url: string): Promise<Texture> {
  return new Promise((resolve, reject) =>
    loader.load(url, resolve, undefined, () => reject(new Error(`texture failed: ${url}`))),
  );
}
async function loadJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

async function boot() {
  const [day, lights, normal, ocean, skyTex, moonTex, stars, consts] = await Promise.all([
    loadTex(`/assets/earth_day_${res}.jpg`),
    loadTex(`/assets/earth_lights_${res}.jpg`),
    loadTex(`/assets/earth_normal_${res}.jpg`),
    loadTex(`/assets/earth_ocean_${res}.png`),
    loadTex(`/assets/sky_${res}.jpg`),
    loadTex('/assets/moon_4k.jpg'),
    loadJson<StarCatalog>('/assets/stars.json'),
    loadJson<Constellation[]>('/assets/constellations.json'),
  ]);

  const earth = new Earth({ day, lights, normal, ocean }, R.renderer);
  const atmosphere = new Atmosphere();
  const sky = new Sky(skyTex, stars, consts, R.renderer.getPixelRatio());
  const sun = new Sun();
  const moon = new Moon(moonTex);
  R.scene.add(sky.group, sun.mesh, earth.group, atmosphere.mesh, moon.group);

  loadTex('/api/clouds').then((t) => earth.setClouds(t, R.renderer));

  const rig = new CameraRig(R.camera, canvas);
  const params = new URLSearchParams(location.search);
  rig.set({
    kind: 'globe',
    lat: Number(params.get('lat') ?? 25),
    lon: Number(params.get('lon') ?? 30),
    dist: Number(params.get('dist') ?? 3.4),
  });
  if (params.has('t')) clock.jumpTo(Date.parse(params.get('t')!));

  const frame = new FrameClock();
  const sunDir = new Vector3();
  const moonPos = new Vector3();
  const tick = () => {
    const dt = Math.min(frame.getDelta(), 0.1);
    const t = frame.elapsedTime;
    const date = clock.date();
    const theta = siderealAngle(date);
    earth.group.rotation.y = theta;
    rig.earthAngle = theta;
    sunVector(date, sunDir);
    moonState(date, moonPos);
    precessionMatrix(date, sky.group.matrix);
    sky.group.matrixWorldNeedsUpdate = true;
    earth.update(sunDir, t);
    atmosphere.update(sunDir);
    moon.update(moonPos, sunDir);
    sky.update(t);
    rig.update(dt);
    sun.update(sunDir, t, R.camera.position);
    R.render(t);
    requestAnimationFrame(tick);
  };
  tick();
  (window as any).__atlas = { R, rig, clock, earth, atmosphere, sky };
}

boot().catch((e) => {
  console.error(e);
  document.getElementById('ui')!.textContent = `Failed to start: ${e.message}`;
});
