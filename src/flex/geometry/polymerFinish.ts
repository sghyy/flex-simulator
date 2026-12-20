import { Color, FrontSide, type MeshStandardMaterial, type Texture } from 'three'

export type PolymerDetail = { map?: Texture; strength: { value: number } }

// Appearance profiles under the two studio environments, not measured optical
// constants. Coverage, roughness, environment gain, rim gain, diffuse, milk, grain.
const films = {
  tip:    [.365, .232, 1.12, 1.46, .65, .17, .38],
  collar: [.735, .235, 1.16,  .48, .59, .22, .46],
  lid:    [.128, .117, 1.20, 3.50, .55, .024, 0],
  lip:    [ .37, .195, 1.09, 1.04, .71, .09, .25],
  well:   [.595, .250, 1.09,  .53, .71, .20, .54],
  rim:    [ .84, .248, 1.11,  .18, .89, .31, .72],
  tray:   [ .75, .286, 1.07,  .32, .70, .22, .60],
  formed: [ .74, .285, 1.07,  .30, .76, .23, .58],
  deep:   [ .81, .340, 1.05,  .18, .75, .37, .59],
  trough: [ .70, .298, 1.05,  .38, .70, .25, .56],
} as const
export type Polymer = keyof typeof films

export function finishRole(role: Polymer, key: string): Polymer {
  if (role === 'formed' || role === 'tray' || role === 'well') {
    if (key.includes('deep')) return 'deep'
    if (key.includes('reservoir')) return 'trough'
  }
  return role
}

const white = new Color(0xffffff)

// Reuse the signed powder texture. Project local metres so UV-less custom
// plates, glTF mouldings and scaled instanced tips use the same pattern scale.
const grainVertex = /* glsl */ `
  mat3 ppBasis = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    ppBasis *= mat3(instanceMatrix);
  #endif
  vec3 local = position * vec3(length(ppBasis[0]), length(ppBasis[1]), length(ppBasis[2]));
  vReliefAxis = normalize(mat3(viewMatrix) * ppBasis * vec3(.87, .48, .21));
  vResin = vec2(local.x + .64 * local.z, local.y - .75 * local.z) * 82.;
`
const grainFragment = /* glsl */ `
  vec3 relief = clamp((texture2D(ppNoise, vResin).rgb - .502) * 7.96, -2., 2.);
  float detail = ppAmount * ppStrength * (1. - smoothstep(.006, .021, length(fwidth(vResin))));
  flakes = relief.b * detail;
  roughnessFactor = clamp(roughnessFactor + .031 * flakes, .10, 1.);
`

// The collar has an open throat. Show its inner surface when looking through
// the mouth, attenuate it across the far wall. All eight tip variants use
// the same authored local Y axis and seating plane (metres).
const mouthVertex = /* glsl */ `
  mat4 tipView = modelViewMatrix;
  #ifdef USE_INSTANCING
    tipView *= instanceMatrix;
  #endif
  vec3 axis = normalize(tipView[1].xyz);
  vec3 mouth = tipView[3].xyz;
  float sight = dot(normalize(-mvPosition.xyz), axis);
  float distanceRatio = dot(mouth, axis) / min(-.00001, dot(mvPosition.xyz, axis));
  float radius = length(mouth - distanceRatio * mvPosition.xyz);
  float visible = (1. - smoothstep(.00265, .00318, radius)) * smoothstep(.0, .18, sight);
  vBore = dot(normal.xz, position.xz) < -.15 * length(position.xz) ? mix(.14, 1., visible) : 1.;
`

/** The shell never writes transparent depth. Scale the incoming opacity so
 * inspection, highlights and zero-opacity handoffs keep their normal meaning. */
export function coatPlastic(m: MeshStandardMaterial, role: Polymer, detail?: PolymerDetail) {
  const [alpha, satin, environment, gain, base, milk, noise] = films[role]
  const collar = role === 'collar'
  const wall = ['tray', 'well', 'formed', 'deep', 'trough'].includes(role)
  const map = noise ? detail?.map : undefined
  m.color.set(0xc2cbcf).lerp(white, milk)
  m.side = FrontSide
  m.transparent = true
  m.depthWrite = false
  m.metalness = 0
  m.roughness = satin
  m.envMapIntensity = environment
  m.opacity = alpha
  m.customProgramCacheKey = () => 'flex-polymer-v2' + (map ? '-fine' : '') + (collar ? '-mouth' : '')
  m.onBeforeCompile = shader => {
    shader.uniforms.ppEdge = { value: gain }
    shader.uniforms.ppBase = { value: base }
    shader.uniforms.ppTop = { value: wall ? .31 : 0 }
    shader.uniforms.ppFlare = { value: role === 'tip' || collar ? .94 : .28 }
    let varyings = ''
    if (map) {
      varyings += 'varying vec2 vResin; varying vec3 vReliefAxis;\n'
      shader.uniforms.ppNoise = { value: map }
      shader.uniforms.ppStrength = detail!.strength
      shader.uniforms.ppAmount = { value: noise }
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + grainVertex)
    }
    if (collar) {
      varyings += 'varying float vBore;\n'
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + mouthVertex)
    }
    shader.vertexShader = varyings + shader.vertexShader
    if (map) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */ `
        #include <normal_fragment_maps>
        vec3 tangentPP = cross(vReliefAxis, normal);
        normal = normalize(normal + .009 * detail * (relief.r * tangentPP + relief.g * cross(normal, tangentPP)));
      `)
    }
    shader.fragmentShader = varyings +
      (map ? 'uniform sampler2D ppNoise; uniform float ppAmount, ppStrength;\n' : '') +
      'uniform float ppEdge, ppBase, ppTop, ppFlare;\n' + shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nfloat flakes = 0.;\n' + (map ? grainFragment : ''))
        .replace('#include <opaque_fragment>', /* glsl */ `
          float glancing = 1. - saturate(dot(normal, normalize(vViewPosition)));
          float side = pow(glancing, 2.5);
          float upper = smoothstep(.55, .98, dot(normal, viewMatrix[1].xyz));
          float top = upper * ppTop;
          float density = 1. + ppEdge * side + top;
          float weight = ppBase + .19 * top + .040 * flakes;
          ${collar ? 'density *= vBore; weight += .24 * upper - .05 * side;' : ''}
          diffuseColor.a = min(.975, diffuseColor.a * (density + .024 * flakes));
          vec3 lobe = totalSpecular * (1. + ppFlare * glancing);
          outgoingLight = totalDiffuse * weight + lobe / (1. + .2 * lobe) + totalEmissiveRadiance;
          #include <opaque_fragment>
        `)
  }
  return m
}
