import {
  ACESFilmicToneMapping,
  Mesh,
  PlaneGeometry,
  type ShaderMaterial,
  HalfFloatType,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Uniform,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { tierPixelRatio } from './device';

/** Final grade in display space: vignette, very light grain, slight chromatic fringe at the edges. */
const GradeShader = {
  uniforms: {
    tDiffuse: new Uniform(null),
    time: new Uniform(0),
    resolution: new Uniform(new Vector2(1, 1)),
    vignette: new Uniform(0.38),
    grain: new Uniform(0.022),
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform vec2 resolution;
    uniform float vignette;
    uniform float grain;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * r2 * 0.006;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      col *= 1.0 - vignette * smoothstep(0.08, 0.55, r2);
      float n = hash(vUv * resolution + fract(time) * 91.7) - 0.5;
      col += n * grain;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class Renderer {
  renderer: WebGLRenderer;
  scene = new Scene();
  camera: PerspectiveCamera;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  maxTexture: number;

  constructor(canvas: HTMLCanvasElement) {
    // No MSAA on the canvas: every frame reaches it through the composer as one full-screen quad, so a multisampled
    // default framebuffer would only cost memory (4 samples × the canvas size).
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.setPixelRatio(tierPixelRatio());
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.maxTexture = this.renderer.capabilities.maxTextureSize;

    this.camera = new PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.002, 6000);

    // Scene target: half float for HDR bloom plus a stencil buffer (terrain marks its pixels so the sky shell
    // skips them). No MSAA: a multisampled target here renders black through the pass chain.
    const pr = this.renderer.getPixelRatio();
    const rt = new WebGLRenderTarget(window.innerWidth * pr, window.innerHeight * pr, {
      type: HalfFloatType,
      depthBuffer: true,
      stencilBuffer: true,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new Vector2(window.innerWidth, window.innerHeight), 0.7, 0.5, 1.7);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    const pr = this.renderer.getPixelRatio();
    this.grade.uniforms.resolution.value.set(w * pr, h * pr);
  }

  /** Dynamic resolution: change the canvas / composer pixel ratio at runtime. */
  setPixelRatio(pr: number) {
    if (Math.abs(pr - this.renderer.getPixelRatio()) < 0.01) return;
    this.renderer.setPixelRatio(pr);
    this.resize();
  }

  /**
   * Link every program the next frame needs without blocking (KHR_parallel_shader_compile). Scene materials must be
   * compiled against the composer's linear HDR target, or the frame uses different (sRGB / tone-mapped) variants.
   */
  async compileAsync() {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const jobs: Promise<unknown>[] = [];
    try {
      r.setRenderTarget(this.composer.renderTarget1);
      jobs.push(r.compileAsync(this.scene, this.camera));
      if (!this.postWarm) {
        // Bloom chain (high-pass, blur kernels, composite, blend) renders into linear targets as well.
        const post = new Scene();
        const quad = new PlaneGeometry(2, 2);
        for (const v of Object.values(this.bloom) as unknown[]) {
          for (const m of Array.isArray(v) ? v : [v]) if ((m as ShaderMaterial)?.isShaderMaterial) post.add(new Mesh(quad, m as ShaderMaterial));
        }
        jobs.push(r.compileAsync(post, this.camera));
        r.setRenderTarget(null);
        jobs.push(r.compileAsync(new Scene().add(new Mesh(quad, this.grade.material)), this.camera));
        this.postWarm = true;
      }
    } finally {
      r.setRenderTarget(prev);
    }
    await Promise.all(jobs);
  }
  private postWarm = false;

  /** True while the WebGL context is lost or its textures are being rebuilt (see restoreBitmapsOnContextLoss). */
  suspended = false;

  render(time: number) {
    if (this.suspended) return;
    this.grade.uniforms.time.value = time;
    this.composer.render();
  }

  /** Compute clamped high-resolution capture pixel ratio and exact pixel dimensions (<= 3840 max edge). */
  captureDimensions(scale = 2) {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    const prevPr = this.renderer.getPixelRatio();
    const maxEdge = Math.min(3840, this.maxTexture || 4096);
    const targetPr = Math.min(Math.max(prevPr, scale), maxEdge / w, maxEdge / h, 3);
    return {
      targetPr,
      prevPr,
      width: Math.round(w * targetPr),
      height: Math.round(h * targetPr),
    };
  }

  /**
   * Synchronously renders a high-resolution frame and copies it to a detached 2D canvas
   * before the WebGL drawing buffer is cleared. Restores normal viewport resolution afterward.
   */
  captureFrame(
    time: number,
    scale = 2,
    onScaleChange?: (pixelRatio: number) => void,
  ): HTMLCanvasElement {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const { targetPr, prevPr } = this.captureDimensions(scale);
    const changed = Math.abs(targetPr - prevPr) > 0.01;

    if (changed) {
      this.renderer.setPixelRatio(targetPr);
      this.renderer.setSize(w, h);
      this.composer.setPixelRatio(targetPr);
      this.composer.setSize(w, h);
      this.grade.uniforms.resolution.value.set(w * targetPr, h * targetPr);
      onScaleChange?.(targetPr);
    }

    this.grade.uniforms.time.value = time;
    this.composer.render();

    const src = this.renderer.domElement;
    const out = document.createElement('canvas');
    out.width = src.width;
    out.height = src.height;
    const ctx2d = out.getContext('2d')!;
    ctx2d.drawImage(src, 0, 0, out.width, out.height);

    if (changed) {
      this.renderer.setPixelRatio(prevPr);
      this.renderer.setSize(w, h);
      this.composer.setPixelRatio(prevPr);
      this.composer.setSize(w, h);
      this.grade.uniforms.resolution.value.set(w * prevPr, h * prevPr);
      onScaleChange?.(prevPr);
      this.composer.render();
    }

    return out;
  }
}
