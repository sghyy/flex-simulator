// Shoulder in linear light. Keep the original slope below the knee and
// preserve the RGB ratios above it. Indirect reflections remain untouched.
export function softenDirectHighlights(fragment: string, surface: 'insert' | 'polymer') {
  const [knee, range] = surface === 'insert' ? [.08, .215] : [.06, .15]
  return fragment.replace('#include <aomap_fragment>', /* glsl */ `
    #include <aomap_fragment>
    {
      vec3 glint = reflectedLight.directSpecular;
      float peak = max(max(glint.r, glint.g), glint.b);
      float excess = max(peak - ${knee}, 0.);
      reflectedLight.directSpecular *= (${knee} + ${range} * excess / (${range} + excess)) / (${knee} + excess);
      #ifdef USE_CLEARCOAT
        vec3 coat = clearcoatSpecularDirect;
        clearcoatSpecularDirect /= 1. + max(max(coat.r, coat.g), coat.b);
      #endif
    }
  `)
}
