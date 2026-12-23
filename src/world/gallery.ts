import * as T from 'three'
import { texture } from './assets'
import { front } from './worktop'

// The original HMI lettering faces -Z. Reuse its vertex buffers without
// modifying the screen or introducing a second texture for the plinth.
export function podiumMark(device: T.Object3D) {
  const label = device.getObjectByName('HMI_LABEL_WORDMARK')
  if (!(label instanceof T.Mesh)) return
  const geometry: T.BufferGeometry = label.geometry
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  const width = bounds.max.x - bounds.min.x
  if (width <= 0) return
  const print = new T.Mesh(geometry, new T.MeshBasicMaterial({ color: 0xd0e4e8, side: T.DoubleSide }))
  print.name = 'Opentrons wordmark'
  print.rotation.y = Math.PI
  print.scale.setScalar(.64 / width)
  const center = bounds.getCenter(new T.Vector3()).multiplyScalar(print.scale.x).applyQuaternion(print.quaternion)
  print.position.set(0, -.197, front - .0004).sub(center)
  return print
}

// The lightbox-free Cycles capture and the lighting probe share an origin.
// Project onto the actual receivers so that the wall, floor and reveals stay
// anchored when moving off-centre. Each bank of fins stands clear of the wall.
export async function gallery(): Promise<T.Group> {
  const shell = await texture('gallery.webp')
  shell.wrapS = T.RepeatWrapping
  shell.anisotropy = 4
  const group = new T.Group()
  group.name = 'Circular exhibition hall'
  const finish = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { radiance: { value: shell } },
    vertexShader: `
      varying vec3 local;
      varying float factor;
      void main() {
        vec4 p = vec4(position, 1.);
        factor = 1.;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          // Satin baffles have a narrow lit edge and deep returns.
          factor = normal.z > .5 ? .75 : (normal.x > .5 ? .24 : .41);
        #endif
        local = p.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 local;
      varying float factor;
      uniform sampler2D radiance;
      void main() {
        vec3 dir = normalize(local - vec3(0., .4, 0.));
        vec2 uv = vec2(.5 + atan(dir.x, -dir.z) * .159154943,
                       .5 + asin(clamp(dir.y,-1.,1.)) * .318309886);
        // Derivatives of the wrapped angle jump by one at the seam.
        vec2 dx = dFdx(uv), dy = dFdy(uv);
        dx.x -= round(dx.x);
        dy.x -= round(dy.x);
        vec3 light = textureGrad(radiance, uv, dx, dy).rgb;
        float gain = .28 * factor;
        // Flag the lower wall wash so the cove stays dimmer than the status lamp.
        gain *= .56 + .44 * smoothstep(-.97, -.35, local.y);
        if (local.y < -.965) {
          gain *= .42 + .58 * smoothstep(.81, 1.70, length(local.xz));
        }
        gl_FragColor = vec4(1.7 * light * light * gain, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const section = [
    [0, -0.969],
    [4.87, -0.969],
    [4.87, -0.82],
    [4.82, -0.82],
    [4.82, -0.696],
    [4.801, -0.696],
    [4.801, -0.684],
    [4.82, -0.684],
    [4.82, -0.54],
    [4.9, -0.54],
    [4.9, 3.34],
    [4.81, 3.34],
    [4.81, 3.36],
    [4.85, 3.36],
    [4.85, 4.2],
    [0, 4.2],
  ].map(([r, y]) => new T.Vector2(r, y))
  const room = new T.Mesh(new T.LatheGeometry(section, 384), finish)
  room.name = 'Slate floor, cove and continuous curved wall'
  group.add(room)

  const spans = [
    [5, 17],
    [39, 51],
    [79, 107],
    [146, 166],
    [203, 215],
    [245, 266],
    [299, 315],
    [336, 346],
  ]
  const angles: number[] = []
  for (const [from, to] of spans) {
    for (let i = from; i <= to; i += 0.85) angles.push(T.MathUtils.degToRad(i))
  }
  const fins = new T.InstancedMesh(new T.BoxGeometry(0.031, 3.86, 0.102), finish, angles.length)
  const placement = new T.Matrix4()
  angles.forEach((angle, i) => {
    placement.makeRotationY(-angle + 0.18)
    placement.setPosition(4.82 * Math.sin(angle), 1.405, -4.82 * Math.cos(angle))
    fins.setMatrixAt(i, placement)
  })
  fins.name = 'Recessed vertical baffles'
  group.add(fins)
  return group
}
