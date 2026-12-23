import * as T from 'three'
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

// Display-space image adjustments run before the HUD, including for PNG captures.
type Lens = {gains:readonly [number,number,number]; aspect:number}
type Quality = { msaa: number; fxaa: boolean; ao: boolean; dof: boolean; renderScale?: number }

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }
`

const depthFunctions = /* glsl */ `
  varying vec2 vUv;
  uniform highp sampler2D sceneDepth;
  uniform vec2 clipRange;
  uniform vec4 frustum;

  // Positive camera distance along the view axis, in metres.
  float distanceAt(vec2 uv) {
    float d = textureLod(sceneDepth, uv, 0.).r;
    return clipRange.x * clipRange.y / mix(clipRange.y, clipRange.x, d);
  }
`

const occlusionShader =
  depthFunctions +
  /* glsl */ `
  uniform vec2 pixel;

  vec3 positionAt(vec2 uv) {
    vec2 ray = (uv * 2. - 1. + frustum.zw) * frustum.xy;
    return vec3(ray, -1.) * distanceAt(uv);
  }

  // Use the side least likely to cross a silhouette when estimating a tangent.
  vec3 tangentAt(vec2 uv, vec3 p, vec2 stepUV) {
    vec3 a = p - positionAt(uv - stepUV);
    vec3 b = positionAt(uv + stepUV) - p;
    return abs(a.z) < abs(b.z) ? a : b;
  }

  void main() {
    vec2 uv = (floor(vUv / pixel) + .5) * pixel;
    vec3 p = positionAt(uv);
    float z = -p.z;
    if (z > clipRange.y * .99) {
      gl_FragColor = vec4(0., z, 0., 1.);
      return;
    }

    vec3 dx = tangentAt(uv, p, vec2(pixel.x, 0.));
    vec3 dy = tangentAt(uv, p, vec2(0., pixel.y));
    vec3 n = normalize(cross(dx, dy));

    // Keep the footprint local at close inspection distances.
    float metresPerPixel = 2. * z * frustum.y * pixel.y;
    float radius = min(.052, 62. * metresPerPixel);
    float angle = 6.2831853 * fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    vec2 direction = vec2(cos(angle), sin(angle));
    const mat2 rotateGolden = mat2(-.737369, .675490, -.675490, -.737369);
    const int taps = 20;
    float sum = 0.;
    for (int i = 0; i < taps; ++i) {
      float t = (float(i) + .5) / float(taps);
      vec2 offset = round(direction * (1. + t * t * radius / metresPerPixel));
      direction = rotateGolden * direction;
      vec2 q = uv + offset * pixel;
      if (any(lessThan(q, vec2(0.))) || any(greaterThan(q, vec2(1.)))) continue;
      vec3 delta = positionAt(q) - p;
      float d2 = max(dot(delta, delta), 1.e-12);
      float falloff = max(0., 1. - d2 / (radius * radius));
      float cosine = dot(n, delta) * inversesqrt(d2);
      sum += max(0., cosine - .08) * falloff * falloff;
    }
    // Store the corresponding depth alongside AO for bilateral upsampling.
    gl_FragColor = vec4(min(.58, 3.56 * sum / float(taps)), z, 0., 1.);
  }
`

const compositeShader =
  depthFunctions +
  /* glsl */ `
  #include <tonemapping_pars_fragment>
  uniform sampler2D sceneColor;
  uniform sampler2D occlusion;
  uniform bool enableAO;
  uniform bool enableDOF;
  uniform vec2 aoSize;
  uniform float focalDistance;
  uniform vec2 pixel;

  // Only the distant set softens. Keep the entire case in the sharp interval
  // and reject near taps so that a bright edge cannot bleed into the backdrop.
  vec3 backgroundLens(vec3 centre, float depth) {
    float farSide = focalDistance + .78;
    float radius = min(4.5, .0035 / pixel.y) * smoothstep(farSide, farSide+2.45, depth);
    if (radius < .4) return centre;
    if (distanceAt(vUv + vec2(pixel.x,0.)) <= farSide ||
        distanceAt(vUv - vec2(pixel.x,0.)) <= farSide ||
        distanceAt(vUv + vec2(0.,pixel.y)) <= farSide ||
        distanceAt(vUv - vec2(0.,pixel.y)) <= farSide) return centre;
    vec2 axis = vec2(1., 0.);
    const mat2 turn = mat2(-.737369,.675490,-.675490,-.737369);
    vec3 sum = centre;
    float weight = 1.;
    for (int i=0; i<15; i++) {
      vec2 uv = vUv + sqrt((float(i)+1.) / 15.) * radius * axis * pixel;
      float take = smoothstep(farSide-.06, farSide+.08, distanceAt(uv));
      sum += textureLod(sceneColor, uv, 0.).rgb * take;
      weight += take;
      axis = turn * axis;
    }
    // The resolved depth takes one sample from a multisampled silhouette.
    // Leave its colour coverage intact where the lens intersects the case.
    return mix(centre, sum / weight, smoothstep(10., 15., weight));
  }

  float ambientVisibility(float z) {
    float tolerance = .001 + 4. * z * frustum.y / aoSize.y;
    vec2 centre = vUv * aoSize;
    float ao = 0.;
    float weight = .01;
    for (int y = -1; y <= 1; ++y) {
      for (int x = -1; x <= 1; ++x) {
        vec2 q = floor(centre) + .5 + vec2(float(x), float(y));
        vec2 tap = texture2D(occlusion, q / aoSize).rg;
        float dz = (tap.g - z) / tolerance;
        vec2 offset = centre - q;
        float w = exp2(-.66 * dot(offset, offset) - dz * dz);
        ao += tap.r * w;
        weight += w;
      }
    }
    return 1. - ao / weight;
  }

  void main() {
    vec4 source = texture2D(sceneColor, vUv);
    float z = (enableAO || enableDOF) ? distanceAt(vUv) : 0.;
    if (enableDOF) source.rgb = backgroundLens(source.rgb, z);
    float visibility = enableAO ? ambientVisibility(z) : 1.;
    // FXAA detects contrast in display space. Transform exactly once here.
    // The LCD writes zero alpha. Keep its calibrated whites and sharp glyphs.
    vec3 mapped = ACESFilmicToneMapping(source.rgb * visibility);
    gl_FragColor = sRGBTransferOETF(vec4(mix(source.rgb, mapped, source.a),source.a));
  }
`

/** Render opaque geometry and glass together once. Only depth writers occlude. */
export function depthPass(renderer: T.WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext
  const caps = { hdr: false, samples: [] as number[] }
  function probe() {
    // Single-sample HDR still supports all three post effects. The optional
    // multisampled colour and depth attachments must agree on an exact count.
    caps.hdr = renderer.extensions.has('EXT_color_buffer_float')
    caps.samples = []
    if (!caps.hdr) return
    const supported = (format: number): Int32Array =>
      gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) ?? []
    const color = supported(gl.RGBA16F)
    const depth = supported(gl.DEPTH_COMPONENT24)
    caps.samples = [2, 4, 8].filter(
      (n) => n <= renderer.capabilities.maxSamples && color.includes(n) && depth.includes(n),
    )
  }
  probe()
  let quality: Quality = { msaa: 4, fxaa: true, ao: true, dof: true }
  const samplesFor = (requested: number) => Math.max(0, ...caps.samples.filter((n) => n <= requested))
  const size = new T.Vector2()
  const pixel = new T.Vector2()
  const aoSize = new T.Vector2()
  const clipRange = new T.Vector2()
  const frustum = new T.Vector4()
  const target = new T.WebGLRenderTarget(1, 1, {
    samples: samplesFor(quality.msaa),
    type: T.HalfFloatType,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
  })
  const ao = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    format: T.RGFormat,
    depthBuffer: false,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  })
  const shared = {
    sceneDepth: { value: target.depthTexture },
    clipRange: { value: clipRange },
    frustum: { value: frustum },
  }
  const options = { vertexShader, depthTest: false, depthWrite: false, blending: T.NoBlending }
  const estimate = new T.ShaderMaterial({
    ...options,
    fragmentShader: occlusionShader,
    toneMapped: false,
    uniforms: { ...shared, pixel: { value: pixel } },
  })
  const composite = new T.ShaderMaterial({
    ...options,
    toneMapped: false,
    fragmentShader: compositeShader,
    uniforms: {
      ...shared,
      sceneColor: { value: target.texture },
      occlusion: { value: ao.texture },
      enableAO: { value: quality.ao },
      enableDOF: { value: quality.dof },
      aoSize: { value: aoSize },
      pixel: { value: pixel },
      focalDistance: { value: 0 },
      toneMappingExposure: { value: 1 },
    },
  })
  // Keep geometry MSAA and apply a second, contrast-aware filter to thin
  // reflected edges and markings. Native HUD draws happen afterwards.
  const display = new T.WebGLRenderTarget(1, 1, { depthBuffer: false })
  const smooth = new T.ShaderMaterial({
    ...options,
    toneMapped: false,
    uniforms: {
      tDiffuse: { value: display.texture },
      resolution: { value: pixel },
      enableFXAA: { value: quality.fxaa },
      cameraGains: { value: new T.Vector3(1,1,1) },
      sensorSize: { value: new T.Vector2(0,0) },
    },
    // Use the r187 FXAA edge search. A single output path gives the LCD an
    // explicit bypass, even on ANGLE with strict branch initialization.
    fragmentShader:
      FXAAShader.fragmentShader
        .split('vec4 ApplyFXAA')[0]
        .replace('texture( tex2D, uv )', 'textureLod( tex2D, uv, 0. )') +
      /* glsl */ `
      uniform bool enableFXAA;
      uniform vec3 cameraGains;
      uniform vec2 sensorSize;
      void main() {
        vec2 at = vUv;
        vec4 centre = textureLod(tDiffuse, at, 0.);
        if (enableFXAA && centre.a > .1) {
          LuminanceData l = SampleLuminanceNeighborhood(tDiffuse, resolution, at);
          if (!ShouldSkipPixel(l)) {
            EdgeData edge = DetermineEdge(resolution, l);
            float blend = max(.78 * DeterminePixelBlendFactor(l),
              DetermineEdgeBlendFactor(tDiffuse, resolution, l, edge, at));
            float shift = edge.pixelStep * blend * smoothstep(.1, .95, centre.a);
            at += edge.isHorizontal ? vec2(0., shift) : vec2(shift, 0.);
          }
        }
        vec3 rgb = textureLod(tDiffuse, at, 0.).rgb;
        if (sensorSize.x > 0.) {
          // Match brightness(), contrast(), saturate() on the virtual touchscreen.
          rgb = clamp(rgb * cameraGains.x, 0., 1.);
          rgb = clamp((rgb - 0.5) * cameraGains.y + 0.5, 0., 1.);
          rgb = mix(vec3(dot(rgb,vec3(0.213,0.715,0.072))),rgb,cameraGains.z);
          if (any(greaterThan(abs(vUv-0.5)*2.,sensorSize))) rgb = vec3(0.025,0.055,0.085);
        }
        gl_FragColor = vec4(rgb, 1.);
      }
    `,
  })
  const quad = new FullScreenQuad(estimate)
  let nativeFrame:T.FramebufferTexture|undefined
  function output(texture:T.Texture, lens?:Lens) {
    const u=smooth.uniforms
    u.tDiffuse.value=texture
    u.enableFXAA.value=caps.hdr && quality.fxaa
    if(lens){
      u.cameraGains.value.set(...lens.gains)
      u.sensorSize.value.set(Math.min(1,lens.aspect*size.y/size.x),Math.min(1,size.x/size.y/lens.aspect))
    }else u.sensorSize.value.set(0,0)
    quad.material=smooth
    quad.render(renderer)
  }
  function configure(q: Quality) {
    const samples = samplesFor(q.msaa)
    if (samples !== target.samples) {
      // setSize alone does not reallocate when only the sample count changes.
      // Retain the texture objects referenced by both postprocessing materials.
      target.dispose()
      target.samples = samples
      pixel.set(0, 0)
    }
    if (quality.ao !== q.ao || quality.dof !== q.dof) pixel.set(0, 0)
    if (quality.ao && !q.ao) ao.dispose()
    composite.uniforms.occlusion.value = q.ao ? ao.texture : null
    composite.uniforms.enableAO.value = q.ao
    composite.uniforms.enableDOF.value = q.dof
    smooth.uniforms.enableFXAA.value = q.fxaa
    quality = { ...q }
  }
  function release() {
    // Clear the old renderer's disposal listeners while its context is lost.
    // Three.js will lazily upload these same objects into the restored one.
    pixel.set(0, 0)
    quad.dispose()
    estimate.dispose()
    composite.dispose()
    nativeFrame?.dispose()
    nativeFrame=undefined
    smooth.dispose()
    display.dispose()
    ao.dispose()
    target.dispose()
  }
  function restore() {
    probe()
    configure(quality)
    pixel.set(0, 0)
  }
  renderer.domElement.addEventListener('webglcontextlost', release)
  renderer.domElement.addEventListener('webglcontextrestored', restore)

  function prepare(scene: T.Scene, camera: T.Camera, candidate: T.Object3D = scene) {
    if (!caps.hdr) return renderer.compileAsync(candidate, camera, scene)
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    try {
      // Only submitting programs needs the HDR target bound. Restore it
      // immediately so the old assembly remains interactive while linking.
      return renderer.compileAsync(candidate, camera, scene)
    } finally {
      renderer.setRenderTarget(previous)
    }
  }
  // compileAsync links the programs but does not upload the vertex buffers
  // and texture mipmaps. Draw just the batch, never the live Flex, mirrors or
  // LCD. The tiny target also works before the first real viewport resize.
  async function warm(scene: T.Scene, camera: T.Camera, candidate: T.Group) {
    await prepare(scene, camera, candidate)
    const stage = new T.Scene()
    stage.environment = scene.environment
    stage.environmentRotation.copy(scene.environmentRotation)
    stage.environmentIntensity = scene.environmentIntensity
    stage.fog = scene.fog
    scene.traverseVisible((node) => {
      if (node instanceof T.Light) stage.add(node.clone(false))
    })
    stage.add(candidate)
    const scratch = new T.WebGLRenderTarget(2, 2, {
      type: caps.hdr ? T.HalfFloatType : T.UnsignedByteType,
    })
    const previous = renderer.getRenderTarget()
    const shadow = renderer.shadowMap
    const { autoUpdate, needsUpdate } = shadow
    try {
      shadow.autoUpdate = shadow.needsUpdate = false
      renderer.setRenderTarget(scratch)
      renderer.clear()
      renderer.render(stage, camera)
    } finally {
      shadow.autoUpdate = autoUpdate
      shadow.needsUpdate = needsUpdate
      renderer.setRenderTarget(previous)
      scratch.dispose()
      stage.clear()
    }
  }
  return {
    get caps() {
      return caps
    },
    configure,
    prepare,
    warm,
    render(scene: T.Scene, camera: T.PerspectiveCamera, redraw = true, focus = 0, lens?:Lens) {
      if (!caps.hdr) {
        // Use native canvas antialiasing and tone mapping without float targets.
        renderer.setRenderTarget(null)
        renderer.clear()
        renderer.render(scene, camera)
        // Devices without floating-point targets use the native presentation.
        // Copy only while the onboard lens is active, without CPU readback.
        if(lens){
          renderer.getDrawingBufferSize(size)
          if(!size.x||!size.y)return
          if(nativeFrame?.image.width!==size.x||nativeFrame.image.height!==size.y){
            nativeFrame?.dispose()
            nativeFrame=new T.FramebufferTexture(size.x,size.y)
          }
          renderer.copyFramebufferToTexture(nativeFrame)
          output(nativeFrame,lens)
        } else if(nativeFrame){
          nativeFrame.dispose()
          nativeFrame=undefined
          smooth.uniforms.tDiffuse.value=display.texture
        }
        return
      }
      renderer.getDrawingBufferSize(size)
      if (!size.x || !size.y) return
      // Scale only scene data. The final copy and HUD use the full canvas.
      size
        .multiplyScalar(quality.renderScale ?? 1)
        .floor()
        .clampScalar(1, renderer.capabilities.maxTextureSize)
      if (target.width !== size.x || target.height !== size.y || !pixel.x) {
        target.setSize(size.x, size.y)
        display.setSize(size.x, size.y)
        pixel.set(1 / size.x, 1 / size.y)
        aoSize.copy(size).multiplyScalar(0.625).ceil()
        ao.setSize(aoSize.x, aoSize.y)
        redraw = true
      }
      // HUD-only frames reuse both the multisample resolve and the AO result.
      if (redraw) {
        const m = camera.projectionMatrix.elements
        frustum.set(1 / m[0], 1 / m[5], m[8], m[9])
        clipRange.set(camera.near, camera.far)
        composite.uniforms.enableDOF.value = quality.dof && !lens
        composite.uniforms.focalDistance.value = focus
        renderer.setRenderTarget(target)
        renderer.clear()
        renderer.render(scene, camera)
        if (quality.ao) {
          renderer.setRenderTarget(ao)
          quad.material = estimate
          quad.render(renderer)
        }
        renderer.setRenderTarget(display)
        composite.uniforms.toneMappingExposure.value = renderer.toneMappingExposure
        quad.material = composite
        quad.render(renderer)
      }
      renderer.setRenderTarget(null)
      renderer.clear()
      output(display.texture,lens)
    },
    dispose() {
      renderer.domElement.removeEventListener('webglcontextlost', release)
      renderer.domElement.removeEventListener('webglcontextrestored', restore)
      release()
    },
  }
}
