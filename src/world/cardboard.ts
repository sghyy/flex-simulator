import { Vector4 } from 'three'
import type { PerspectiveCamera } from 'three'

// Google Cardboard reference lens parameters, in mm:
// https://support.google.com/cardboard/manufacturers/answer/6321873
// Independent implementation of the tangent-angle model described by the
// Cardboard SDK (Apache-2.0, googlevr/cardboard, sdk/lens_distortion.cc).
// https://developers.google.com/cardboard/reference/c/group/lens-distortion
const distance = 39.3, separation = 63.9
const k1 = 0.33582564, k2 = 0.55348791
// Browser pixels give an aspect ratio, not a physical panel size. This
// starter profile assumes a centred 6.1-inch phone and 50° lens half-angle.
const diagonal = 6.1 * 25.4
const maxTangent = Math.tan(50 * Math.PI / 180)

// Align short-lived binocular prompts with the same lens axes as the scene.
export function lensCentreOffset(width: number, height: number) {
  return (separation / 2) * Math.hypot(width, height) / diagonal
}

function extent(mm: number) {
  const t = mm / distance, r2 = t * t
  return Math.min(maxTangent, t * (1 + r2 * (k1 + k2 * r2)))
}

export function cardboardLens(side: -1 | 1) {
  const offset = side * separation / 2
  const panel = new Vector4(), image = new Vector4()
  function configure(eye: PerspectiveCamera, aspect: number) {
    const height = diagonal / Math.hypot(2 * aspect, 1)
    const width = aspect * height
    // For each eye, measure from the left edge of its own half of the panel.
    const centre = side < 0 ? width + offset : offset
    const left = extent(centre), right = extent(width - centre), top = extent(height / 2)
    panel.set(width / distance, height / distance, -centre / distance, -height / (2 * distance))
    image.set(1 / (left + right), 1 / (2 * top), left / (left + right), 0.5)
    const near = 0.04
    eye.near = near
    eye.far = 18
    eye.fov = 360 / Math.PI * Math.atan(top)
    eye.aspect = (left + right) / (2 * top)
    eye.projectionMatrix.makePerspective(-near * left, near * right, near * top, -near * top, near, eye.far)
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert()
  }
  return { offset: offset / 1000, panel, image, configure }
}

export type CardboardLens = ReturnType<typeof cardboardLens>

// Backward sampling: each screen pixel selects the ray that the physical
// lens will show the eye. Fade beyond the source frustum instead of clamping
// its border pixels into long streaks. The returned z is the aperture mask.
export const lensShader = /* glsl */ `
  uniform vec4 lensPanel;
  uniform vec4 lensImage;
  vec3 throughLens(vec2 screenUV) {
    vec2 p = screenUV * lensPanel.xy + lensPanel.zw;
    float r2 = dot(p, p);
    vec2 ray = p * (1. + r2 * (${k1} + r2 * ${k2}));
    vec2 uv = ray * lensImage.xy + lensImage.zw;
    vec2 edge = min(min(uv, 1. - uv), min(screenUV, 1. - screenUV));
    return vec3(uv, smoothstep(0., .016, min(edge.x, edge.y)));
  }
`
