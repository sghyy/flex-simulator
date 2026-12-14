import * as T from 'three'
import { worktopGeometry } from './worktop'
import { Reflector } from 'three/addons/objects/Reflector.js'

// A low-resolution mirrored camera catches the chassis in the polished coating.
// Roughness attenuates fine details as the reflection recedes from the contact.
export function coating(show: boolean) {
  const mirror = new Reflector(worktopGeometry(show, 0.001), {
    textureWidth: 640,
    textureHeight: 400,
    clipBias: 0.0001,
    multisample: 0,
    shader: {
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        gain: { value: show ? 0.72 : 0.52 },
      },
      vertexShader: `
       uniform mat4 textureMatrix;
       varying vec4 projected;
       varying vec3 world;
       void main(){
         projected=textureMatrix*vec4(position,1.);
         world=(modelMatrix*vec4(position,1.)).xyz;
         gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
       }`,
      fragmentShader: `
       uniform sampler2D tDiffuse;
       uniform float gain;
       varying vec4 projected;
       varying vec3 world;
       void main(){
         vec2 uv=projected.xy/projected.w;
         vec2 delta=abs(world.xz-vec2(.232,-.254))-vec2(.435,.35);
         float d=length(max(delta,0.));
         float lod=1.7+3.8*smoothstep(.01,.31,d);
         vec3 reflected=textureLod(tDiffuse,uv,lod).rgb;
         float facing=max(0.,normalize(cameraPosition-world).y);
         float fresnel=.04+.88*pow(1.-facing,5.);
         float fade=smoothstep(0.,.065,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
         gl_FragColor=vec4(reflected,gain*fade*fresnel);
         #include <tonemapping_fragment>
         #include <colorspace_fragment>
       }`,
    },
  })
  const reflectionCamera = mirror.getReflectionCamera
  mirror.getReflectionCamera = (camera) => {
    const reflected = reflectionCamera.call(mirror, camera)
    reflected.layers.set(0)
    return reflected
  }
  const target = mirror.getRenderTarget()
  target.texture.generateMipmaps = true
  target.texture.minFilter = T.LinearMipmapLinearFilter
  const mat = mirror.material as T.ShaderMaterial
  mat.transparent = true
  mat.depthWrite = false
  mat.polygonOffset = true
  mat.polygonOffsetFactor = -1
  mat.polygonOffsetUnits = -1
  mirror.rotation.x = -Math.PI / 2
  mirror.renderOrder = -2
  mirror.name = 'Satin reflection'
  return mirror
}
