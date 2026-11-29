// In-page WebGL2 memory accounting (init script): wraps the allocation calls and tracks live bytes per
// texture / buffer / renderbuffer, so leaks show up as live objects or bytes that never come back down.
export function glMemInit() {
  const BPP = {
    0x8229: 1, 0x822b: 2, 0x8051: 4, 0x8058: 4, 0x8c41: 4, 0x8c43: 4, 0x822d: 2, 0x822f: 4, 0x881b: 8, 0x881a: 8,
    0x822e: 4, 0x8230: 8, 0x8814: 16, 0x8815: 16, 0x81a5: 2, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x8cad: 8,
    0x1908: 4, 0x1907: 4, 0x1909: 1, 0x190a: 2, 0x1906: 1, 0x8c3a: 4, 0x8059: 4, 0x8232: 1, 0x8d7c: 4, 0x8234: 2,
    0x8236: 4, 0x8d70: 16, 0x8235: 4, 0x8d76: 8, 0x8d82: 4, 0x8d88: 16, 0x8d8e: 4, 0x823c: 8,
  };
  const unknown = new Set();
  const bpp = (f) => {
    if (BPP[f] === undefined) unknown.add(f);
    return BPP[f] ?? 4;
  };
  const tex = new Map(); // WebGLTexture -> Map(levelKey -> bytes)
  const buf = new Map();
  const rb = new Map();
  const state = new WeakMap(); // gl -> { unit, tex: {unit:target:obj}, buf: {target:obj}, rb }
  // Owner context of every object: a lost / destroyed context (forceContextLoss) frees all of its objects at once,
  // so they must stop counting as live.
  const owner = new WeakMap();
  const purge = (gl) => {
    for (const m of [tex, buf, rb]) for (const o of [...m.keys()]) if (owner.get(o) === gl) m.delete(o);
  };
  const S = (gl) => {
    let s = state.get(gl);
    if (!s) {
      state.set(gl, (s = { unit: 0, tex: {}, buf: {}, rb: null }));
      gl.canvas?.addEventListener?.('webglcontextlost', () => purge(gl));
    }
    return s;
  };
  const P = WebGL2RenderingContext.prototype;
  const wrap = (name, fn) => {
    const orig = P[name];
    P[name] = function (...a) {
      const r = orig.apply(this, a);
      try {
        fn(this, a, r);
      } catch (e) {
        console.error('[glmem]', name, e);
      }
      return r;
    };
  };
  const FACE0 = 0x8515; // TEXTURE_CUBE_MAP_POSITIVE_X
  const texTargetOf = (t) => (t >= FACE0 && t < FACE0 + 6 ? 0x8513 : t);
  const bound = (gl, target) => S(gl).tex[`${S(gl).unit}:${texTargetOf(target)}`];
  wrap('activeTexture', (gl, [u]) => (S(gl).unit = u));
  wrap('bindTexture', (gl, [t, o]) => (S(gl).tex[`${S(gl).unit}:${t}`] = o));
  wrap('bindBuffer', (gl, [t, o]) => (S(gl).buf[t] = o));
  wrap('bindRenderbuffer', (gl, [, o]) => (S(gl).rb = o));
  for (const n of ['createTexture', 'createBuffer', 'createRenderbuffer']) wrap(n, (gl, a, o) => (S(gl), o && owner.set(o, gl)));
  const setLevel = (o, key, bytes) => {
    if (!o) return;
    let m = tex.get(o);
    if (!m) tex.set(o, (m = new Map()));
    m.set(key, bytes);
  };
  wrap('texStorage2D', (gl, [t, levels, f, w, h]) => {
    const o = bound(gl, t);
    let b = 0;
    for (let l = 0; l < levels; l++) b += Math.max(1, w >> l) * Math.max(1, h >> l) * bpp(f);
    if (t === 0x8513) b *= 6;
    setLevel(o, 'storage', b);
  });
  wrap('texStorage3D', (gl, [t, levels, f, w, h, d]) => {
    const o = bound(gl, t);
    let b = 0;
    for (let l = 0; l < levels; l++) b += Math.max(1, w >> l) * Math.max(1, h >> l) * (t === 0x806f ? Math.max(1, d >> l) : d) * bpp(f);
    setLevel(o, 'storage', b);
  });
  wrap('texImage2D', (gl, a) => {
    const [t, level, f] = a;
    let w, h;
    if (a.length >= 8) [w, h] = [a[3], a[4]];
    else {
      const src = a[5];
      w = src.width ?? src.videoWidth;
      h = src.height ?? src.videoHeight;
    }
    setLevel(bound(gl, t), `${t}:${level}`, w * h * bpp(f));
  });
  wrap('texImage3D', (gl, [t, level, f, w, h, d]) => setLevel(bound(gl, t), `${t}:${level}`, w * h * d * bpp(f)));
  wrap('compressedTexImage2D', (gl, a) => {
    const data = a[6];
    setLevel(bound(gl, a[0]), `${a[0]}:${a[1]}`, typeof data === 'number' ? data : data.byteLength);
  });
  wrap('deleteTexture', (gl, [o]) => tex.delete(o));
  wrap('bufferData', (gl, [t, d]) => {
    const o = S(gl).buf[t];
    if (o) buf.set(o, typeof d === 'number' ? d : d.byteLength);
  });
  wrap('deleteBuffer', (gl, [o]) => buf.delete(o));
  wrap('renderbufferStorage', (gl, [, f, w, h]) => S(gl).rb && rb.set(S(gl).rb, w * h * bpp(f)));
  wrap('renderbufferStorageMultisample', (gl, [, s, f, w, h]) => S(gl).rb && rb.set(S(gl).rb, w * h * bpp(f) * Math.max(1, s)));
  wrap('deleteRenderbuffer', (gl, [o]) => rb.delete(o));
  const sum = (m) => {
    let b = 0;
    for (const v of m.values()) b += typeof v === 'number' ? v : [...v.values()].reduce((x, y) => x + y, 0);
    return b;
  };
  window.__glmem = () => ({
    textures: tex.size,
    textureMB: +(sum(tex) / 1048576).toFixed(1),
    buffers: buf.size,
    bufferMB: +(sum(buf) / 1048576).toFixed(1),
    renderbuffers: rb.size,
    renderbufferMB: +(sum(rb) / 1048576).toFixed(1),
    totalMB: +((sum(tex) + sum(buf) + sum(rb)) / 1048576).toFixed(1),
    unknownFormats: [...unknown].map((f) => '0x' + f.toString(16)),
  });
  window.__glmemTop = (n = 12) =>
    [...tex.values()]
      .map((m) => [...m.values()].reduce((x, y) => x + y, 0))
      .sort((a, b) => b - a)
      .slice(0, n)
      .map((b) => +(b / 1048576).toFixed(1));
}
