import * as T from 'three'
import { worktopGeometry } from './worktop.ts'

// Standalone playback has no panorama, furniture, baked counter or mirror.
// A small linear studio probe supplies broad highlights on metal and glass.
// Keep it CPU-backed so the shared PMREM restore path can rebuild after loss.
export function replaySet(group: T.Group) {
  const w = 256, h = 128
  const data = new Uint8Array(w * h * 4)
  for (let y=0; y<h; y++) {
    const elevation = (y+.5)/h
    for (let x=0; x<w; x++) {
      const phi = 2*Math.PI*(x+.5)/w
      const side = Math.abs(Math.cos(phi+.35))**28
      const softbox = Math.exp(-((elevation-.64)**2)/.013)
      const gain = .08 + .28*elevation + .64*side*softbox
      data.set([220*gain,238*gain,255*gain,255],(y*w+x)*4)
    }
  }
  const map = new T.DataTexture(data,w,h)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  const sky = new T.Mesh(new T.SphereGeometry(10,32,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,toneMapped:false,
    vertexShader:`
      varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position.z=gl_Position.w;
      }`,
    fragmentShader:`
      varying vec3 ray;
      void main(){
        float falloff=smoothstep(0.,.85,abs(normalize(ray).y+.08));
        gl_FragColor=vec4(mix(vec3(.028,.061,.096),vec3(.003,.008,.019),falloff),1.);
        #include <colorspace_fragment>
      }`,
  }))
  sky.name='Playback backdrop'
  sky.frustumCulled=false
  sky.renderOrder=-100
  const base = new T.Mesh(worktopGeometry(true).rotateX(-Math.PI/2),
    new T.MeshStandardMaterial({color:0x293948,roughness:.91,metalness:.04}))
  base.name='Playback shadow receiver'
  base.receiveShadow=true
  group.name='Protocol Replay'
  group.add(sky,base)
  return {map,sky}
}
