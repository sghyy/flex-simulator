// The optional innerLabwareGeometry sections in the 10.1.0 v2/v3 schemas
// descend from rim to floor, with heights measured from the local floor.
export type Ring = readonly [width: number, height: number, z: number]
type Section = Record<string, any>
type Mouth = { round: boolean; width: number; height: number; rim: number; bottom: number }

// A single contour cannot represent subdivided cavities or mixed topology.
// Return no profile on incomplete chains, preserving the original aperture.
export function wallRings(mouth:Mouth, sections?:Section[]):Ring[] | undefined {
  if (!Array.isArray(sections) || !sections.length) return
  let {width,height}=mouth
  let z=mouth.rim-mouth.bottom
  const result:Ring[]=[]
  // Some records round the opening to two decimals while retaining higher
  // precision in the inner profile. Always preserve the declared opening.
  const same=(a:number,b:number)=>Number.isFinite(a) && Math.abs(a-b)<=.0050001
  function join(w:number,h:number) {
    if(!Number.isFinite(w) || !Number.isFinite(h) || w<=0 || h<=0) return false
    if(!result.length) return same(w,width) && same(h,height)
    if(w===width && h===height) return true
    // A step is a flat annulus. Crossing contours cannot form one.
    if(w>mouth.width || h>mouth.height || (w-width)*(h-height)<0) return false
    result.push([w,h,mouth.bottom+z])
    return true
  }
  for(const s of sections) {
    if(!s || (s.xCount??1)!==1 || (s.yCount??1)!==1 ||
        !same(s.topHeight,z) || !Number.isFinite(s.bottomHeight) ||
        s.bottomHeight<0 || s.bottomHeight>=z) return
    if (mouth.round && s.shape==='spherical') {
      const r=s.radiusOfCurvature
      if(!Number.isFinite(r) || r<z || s.bottomHeight!==0) return
      // Some registered radii and adjoining diameters are rounded separately.
      // Keep the seam at the original diameter and the tip at the exact floor.
      const span=Math.sqrt(z*(2*r-z))
      if(!Number.isFinite(span) || Math.abs(2*span-width)>.02) return
      const angle=Math.atan2(span,r-z)
      for(let i=7;i>0;i--){
        const a=angle*i/8
        const d=width*Math.sin(a)/Math.sin(angle)
        result.push([d,d,mouth.bottom+2*r*Math.sin(a/2)**2])
      }
      width=height=0
    } else if(mouth.round && s.shape==='conical') {
      if (!join(s.topDiameter,s.topDiameter)) return
      width=height=s.bottomDiameter
    } else if(!mouth.round && s.shape==='cuboidal') {
      if (!join(s.topXDimension,s.topYDimension)) return
      width=s.bottomXDimension
      height=s.bottomYDimension
    } else return
    if (!Number.isFinite(width) || !Number.isFinite(height) ||
        width<0 || height<0 || width>mouth.width || height>mouth.height ||
        ((width===0 || height===0) && (width!==height || s.bottomHeight!==0))) return
    z=s.bottomHeight
    result.push([width,height,mouth.bottom+z])
  }
  return z===0 ? result : undefined
}
