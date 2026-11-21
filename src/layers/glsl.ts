/** Shared GLSL snippets for surface-anchored instanced markers (Earth body-fixed frame). */
export const TANGENT_FRAME = /* glsl */ `
  // East / north unit vectors at a body-fixed unit normal n (local +Y = north pole).
  void tangentFrame(vec3 n, out vec3 east, out vec3 north) {
    vec3 axis = abs(n.y) > 0.9995 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    east = normalize(cross(axis, n));
    north = cross(n, east);
  }
`;

/** Age (hours) → colour ramp shared by earthquakes and timeline: white-hot → amber → ember. */
export const AGE_COLOR = /* glsl */ `
  vec3 ageColor(float ageH) {
    vec3 hot = vec3(1.0, 0.93, 0.78);
    vec3 amber = vec3(1.0, 0.52, 0.16);
    vec3 ember = vec3(0.85, 0.16, 0.10);
    vec3 c = mix(hot, amber, smoothstep(0.0, 3.0, ageH));
    return mix(c, ember, smoothstep(6.0, 72.0, ageH));
  }
`;
