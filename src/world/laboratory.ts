import * as T from 'three'
import { bytes, texture } from './assets'

// Printed cabinet indices are sampled only on the front laminate. The
// built-in cabinets retain their baked contact and need no decal passes.
function cabinetIndices() {
  const canvas = document.createElement('canvas')
  canvas.width = 1536
  canvas.height = 96
  const c = canvas.getContext('2d')!
  for (let i = 0; i < 6; i++) {
    c.fillStyle = '#253b42'
    c.beginPath()
    c.roundRect(7, 7, 242, 82, 7)
    c.fill()
    c.fillStyle = '#8ec5b6'
    c.fillRect(17, 15, 9, 66)
    c.fillStyle = '#eef5ed'
    c.font = 'bold 56px sans-serif'
    c.fillText('B – 0' + (i + 1), 45, 68)
    c.translate(256, 0)
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// One indexed draw for all the stationary architecture. The atlas stores
// square-root encoded radiance, including the light through the frosted glass.
export async function laboratory(surface: Promise<T.Texture>): Promise<T.Group> {
  const [data, atlas, grain] = await Promise.all([bytes('lab-room.bin'), texture('lab-room.webp'), surface])
  // Little-endian counts, signed XYZ in 1/4096 m steps, UNORM16 UVs,
  // then unsigned triangle indices. Up-axis and origin are set on export.
  const [count, indices] = new Uint32Array(data, 0, 2)
  if (!count || !indices || indices % 3 || data.byteLength !== 8 + 10 * count + 2 * indices)
    throw new Error('实验室网格数据不完整')
  const geometry = new T.BufferGeometry()
  const xyz = new Int16Array(data, 8, 3 * count)
  const uv = new Uint16Array(data, 8 + count * 6, count * 2)
  const triangles = new Uint16Array(data, 8 + count * 10, indices)
  geometry.setAttribute(
    'position',
    new T.BufferAttribute(
      Float32Array.from(xyz, (x) => x / 4096),
      3,
    ),
  )
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2, true))
  geometry.setIndex(new T.BufferAttribute(triangles, 1))
  atlas.anisotropy = 4
  const material = new T.ShaderMaterial({
    uniforms: { baked: { value: atlas }, finish: { value: grain }, labels: { value: cabinetIndices() } },
    vertexShader: `
      varying vec2 coords;
      varying float clearance;
      varying vec3 roomP;
      varying vec3 viewRay;
      void main() {
        coords = uv;
        roomP = position;
        viewRay = (modelMatrix * vec4(position, 1.)).xyz - cameraPosition;
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        // Only the elevated workbench views may need to see through a wall.
        // A walking observer must never lose nearby cabinets while turning.
        float centre = -(modelViewMatrix * vec4(0., .40, 0., 1.)).z;
        clearance = cameraPosition.y < .9 ? 1. : -eye.z - max(.30, centre - 1.65);
        gl_Position = projectionMatrix * eye;
      }
    `,
    fragmentShader: `
      uniform sampler2D baked;
      uniform sampler2D finish;
      uniform sampler2D labels;
      varying vec2 coords;
      varying float clearance;
      varying vec3 roomP;
      varying vec3 viewRay;

      // The light atlas captures the fixed diffuse component beautifully.
      // Move just the reflection of the daylight opening and ceiling panels
      // with the eye. Coordinates come from the exported room in bench space.
      vec3 reflections(vec3 n, float blur) {
        vec3 ray = reflect(normalize(viewRay), n);
        float x = (-3.45 - roomP.x) / min(-.001, ray.x);
        vec2 window = abs(roomP.yz + x * ray.yz - vec2(.882, 0.));
        vec2 falloff = vec2(.12 + blur * max(x, 0.));
        vec2 daylight = 1. - smoothstep(vec2(.82, 2.82) - falloff, vec2(.82, 2.82) + falloff, window);
        float t = (2.13 - roomP.y) / max(.001, ray.y);
        vec2 panel = abs(abs(roomP.xz + t * ray.xz) - 1.2);
        vec2 spread = vec2(.07 + blur * t);
        vec2 overhead = 1. - smoothstep(vec2(.60, .18) - spread, vec2(.60, .18) + spread, panel);
        return vec3(.79,.89,1.) * daylight.x * daylight.y * step(0., x)
          + vec3(.65,.65,.61) * overhead.x * overhead.y;
      }

      void main() {
        if (clearance < 0.) discard;
        vec3 texel = texture2D(baked, coords).rgb;
        // Grade only the room. The machine and the island keep their own exposure.
        vec3 radiance = 2.25 * texel * texel;
        // The exported island is never baked into a moving surface. Match
        // the floor and the two glass banks by their actual planar datums.
        bool floorFace = abs(roomP.y + .9) < .0004;
        bool east = abs(roomP.x - 3.527) < .0008;
        bool cabinet = abs(roomP.z + 3.0525) < .0008;
        bool door = abs(roomP.z - 2.874) < .0006;
        bool counter = abs(roomP.y - .003) < .0005 && roomP.z < -2.732;
        bool splash = abs(roomP.z + 3.436) < .0006;
        if (floorFace || east || cabinet || door || counter || splash) {
          vec3 n = floorFace || counter ? vec3(0.,1.,0.) : east ? vec3(-1.,0.,0.)
            : vec3(0.,0., door ? -1. : 1.);
          vec2 uv = floorFace || counter ? roomP.xz : east ? roomP.zy : roomP.xy;
          float grain = texture2D(finish, uv * 2.7).b - .5;
          float grazing = 1. - clamp(dot(n, normalize(-viewRay)), 0., 1.);
          float gloss = (floorFace ? .022 : door ? .034 : .085) * (1. + 1.4 * grazing * grazing);
          vec3 specular = reflections(n, floorFace ? .25 : door ? .17 : .075);
          radiance *= 1. + grain * (floorFace ? .19 : .12);
          radiance += specular * gloss * smoothstep(.015, .19, radiance.g);
          if (counter) {
            float falloff = smoothstep(-3.36, -2.75, roomP.z);
            radiance += vec3(.024,.019,.012) * (1. - falloff) * smoothstep(.006,.026,radiance.g);
          }
          if (splash) {
            float wash = smoothstep(.31,.91,roomP.y) * (.86 - .14 * cos(roomP.x * 6.28318));
            radiance *= 1. + vec3(.25,.13,.04) * wash;
          }
          if (door) {
            // Six pairs of 490 mm doors on the storage wall. Put a tag
            // on each pair, away from both the inset pull and door seam.
            float bay = (2.94-roomP.x)/.98;
            vec2 tag = vec2((fract(bay) - .25) * .98,roomP.y - .67)/vec2(.176,.066) + .5;
            if (all(lessThan(abs(tag-.5),vec2(.5)))) {
              vec4 ink = texture2D(labels,vec2((tag.x + floor(bay))/6.,tag.y));
              radiance = mix(radiance, ink.rgb * (.21 + .62 * radiance.g), ink.a);
            }
          }
          if (floorFace) {
            // A soft contact strip beneath the recessed toe kick connects
            // the cabinet to the vinyl without stamping shadows onto doors.
            vec2 edge = abs(roomP.xz - vec2(0., -.183)) - vec2(1.71, .439);
            radiance *= .63 + .37 * smoothstep(0., .205, length(max(edge, 0.)));
          }
        }
        gl_FragColor = vec4(.76 * radiance, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const group = new T.Group()
  const room = new T.Mesh(geometry, material)
  room.name = 'Baked laboratory interior'
  group.add(room)
  return group
}
