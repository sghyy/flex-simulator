import * as T from 'three'
import library from '../data/labwareLibrary.json' with { type: 'json' }
import { clearPlastic, diffusingPP, shadeMould, spotVisibility } from './mouldShader.ts'
import type { DeckLight } from './mouldProjection.ts'

// Linear data, deterministic and periodic. One mipmapped texture per renderer.
// R: long flow lines. G: blend density. B: micrograin. A: specular breakup.
function grainMap(){
  let state=0x2ac8fb
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
  const grid=Float32Array.from({length:256*256},()=>random()-.5)
  const blend=(a: number, b: number, x: number)=>a+(b-a)*x*x*(3-2*x)
  function v(x: number, y: number, w: number, h: number){
    x*=w;y*=h
    const xx=Math.floor(x),yy=Math.floor(y)
    const pick=(i: number, j: number)=>grid[((xx+i)&(w-1))+256*((yy+j)&(h-1))]
    return blend(blend(pick(0,0),pick(1,0),x-xx),blend(pick(0,1),pick(1,1),x-xx),y-yy)
  }
  const size=256,data=new Uint8ClampedArray(size*size*4)
  for(let j=0,k=0;j<size;++j)for(let i=0;i<size;++i){
    const x=i/size,y=j/size
    const b=v(x,y,4,4),u=x+.041*b,t=y+.087*v(x+.19,y,4,4)+.024*v(x,y+.58,8,8)
    const flow=.76*v(u,t,4,16)+.47*v(u,t,8,32)+.19*v(u,t,16,64)
    data[k++]=127.5+229*flow
    data[k++]=127.5+210*(.79*b+.49*v(u,t,8,8)+.24*v(u,t,16,16))
    data[k++]=random()*255
    data[k++]=127.5+219*(.58*v(u,t,16,32)+.38*flow+.31*v(u,t,64,64))
  }
  const tex=new T.DataTexture(new Uint8Array(data.buffer),size,size)
  tex.name='Mould / PP flow, density, grain, gloss'
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.generateMipmaps=true
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.magFilter=T.LinearFilter
  tex.needsUpdate=true
  return tex
}


type Zone = 'shell' | 'core' | 'inside' | 'outside' | 'rim' | 'brace' | 'relief' | 'tip' | 'collar'
type Family = 'diffusing' | 'cell' | 'pcr' | 'tip' | 'standard'
type Grid = { size: number[], wells: [string,number,number,number][] }
const models = new Map(Object.entries(library.models as unknown as Record<string, Grid>))
const pcr = new Set([
  'nest_96_wellplate_100ul_pcr_full_skirt', 'opentrons_96_wellplate_200ul_pcr_full_skirt',
  'armadillo_96_wellplate_200ul_pcr_full_skirt', 'appliedbiosystemsmicroamp_384_wellplate_40ul',
  'biorad_384_wellplate_50ul', 'biorad_96_wellplate_200ul_pcr',
  'eppendorf_384_wellplate_45ul', 'eppendorf_96_wellplate_150ul',
])

export function amberFrame(id: string) {
  return pcr.has(id) && /_full_skirt$/.test(id)
}

function zoneFor(role: string, node: string): Zone {
  if (role === 'collar' || role === 'tip') return role
  if (/^Shared[ _]wall[ _]core/i.test(node)) return 'core'
  if (/gusset|peripheral|ribs?/i.test(node)) return 'brace'
  if (/^(Skirt|Mould)/.test(node)) return 'shell'
  if (role === 'emboss' || /^Relief/.test(node)) return 'relief'
  if (role === 'rim' || role === 'rolled') return 'rim'
  if (/^Bore/.test(node)) return 'inside'
  return 'outside'
}

function familyFor(id: string, role: string, diffuse: boolean): Family {
  if (role === 'tip' || role === 'collar') return 'tip'
  if (diffuse && ['cup','satin','vial','return','rolled','trough','emboss'].includes(role)) return 'diffusing'
  if (['optical','clear','skirt','rim','emboss'].includes(role)) return pcr.has(id) ? 'pcr' : 'cell'
  return 'standard'
}

// Actual centres, not assumed 96-well pitches. Do not invent periodic
// shadows for an irregular grid, a single aperture, or a detached insert.
function dimensions(id: string) {
  const entry = models.get(id)
  const [x,y,z] = entry?.size ?? [0,0,40]
  function axis(i: 1|2) {
    const points = Array.from(new Set(entry?.wells.map(w=>w[i]))).sort((a,b)=>a-b)
    const step = points[1]-points[0]
    return points.length>1 && points.every((p,n)=>Math.abs(p-points[0]-n*step)<.02)
      ? [points.length,step] : [0,1]
  }
  const [nx,dx] = axis(1), [ny,dy] = axis(2)
  return { size:new T.Vector4(x/2,y/2,z,0), grid:new T.Vector4(nx,ny,dx,dy) }
}

// Coverage, relative path, body level, specular gain, optional face cap.
// These are visual weights, not mechanical wall thicknesses.
const clearZones: Partial<Record<Zone, number[]>> = {
  shell:[.19,.36,.31,1.04,.24],brace:[.51,.59,.44,1],
  inside:[.53,.38,.28,1.22],outside:[.60,.51,.31,1.28],rim:[.68,.87,.5,1.32],
  tip:[.425,.41,.51,.95],collar:[.72,1.19,.68,.82],relief:[.63,1.03,.69,.69],
}
const thinZones: Partial<Record<Zone, number[]>> = {
  shell:[.205,.54,.42,.98,.34],brace:[.49,.68,.52,.86],
  inside:[.52,.46,.29,1.16],outside:[.62,.6,.34,1.22],rim:[.67,.9,.57,1.24],
}

const common = 'varying vec3 bakedM,xyzM; varying float objectHeight;\n'
const optics = 'varying vec3 shapeM,pM; varying vec4 screenM; varying vec2 pxM;\n'
const fragment = common + `
  uniform vec4 mouldResponse;
  uniform bool hasProjection;
  uniform sampler2D casterM;
  uniform vec3 emitterM;
`
const vertex = `
  #include <project_vertex>
  vec4 mouldPoint=vec4(transformed,1.);
  #ifdef USE_INSTANCING
    mouldPoint=instanceMatrix*mouldPoint;
  #endif
  xyzM=(modelMatrix*mouldPoint).xyz;
  objectHeight=position.y;
`

/** One optical library per machine. Templates share the grain and the
 * chamber projection, never their temporary fade/highlight state. */
export function mouldSurfaces(light: DeckLight) {
  let grain: T.DataTexture | undefined
  return function prepare(root:T.Object3D, id:string, diffuse:boolean) {
    const {grid,size}=dimensions(id)
    const paints=new Map<string,T.MeshStandardMaterial>()
    root.userData.mouldCaster = !id.startsWith('tip-') && !id.startsWith('vial-')
    root.traverse(mesh=>{
      if (!(mesh instanceof T.Mesh) || !(mesh.material instanceof T.MeshStandardMaterial)) return
      const base=mesh.material, role=base.name.slice('Flex mould / '.length)
      const zone=zoneFor(role,mesh.userData.name ?? mesh.name)
      const family=familyFor(id,role,diffuse)
      const milk=family==='diffusing', clear=family==='cell'||family==='pcr'||family==='tip'
      const shell=zone==='shell', inside=zone==='inside', lip=zone==='rim', core=zone==='core'
      const baked=!!mesh.geometry.getAttribute('light8')
      // Opaque pieces retain the native material and its highlight controls.
      const key=[role,zone,baked].join('/')
      mesh.receiveShadow=true
      mesh.userData.mouldWeight=milk?(shell?.55:.77):clear?.34:base.transparent?.28:.89
      if (milk||clear) {
        mesh.castShadow=false
        mesh.renderOrder=shell?0:core?-1:-3
      }
      if(paints.has(key)){mesh.material=paints.get(key)!;return}
      const paint=base.clone()
      paints.set(key,paint)
      mesh.material=paint
      const custom=milk||clear
      if(custom && paint instanceof T.MeshPhysicalMaterial){
        const film=shell||(!milk&&core)
        paint.transparent=true
        paint.depthWrite=!film
        paint.transmission=film?0:1
        if(milk)grain??=grainMap()
        else paint.roughness=zone==='collar'?.28:family==='cell'?.112:family==='tip'?.174:.12
      }
      const strength=family==='pcr'?.7:family==='cell'?.58:family==='tip'?.44:milk?1:.57
      const gain=new T.Vector4(+inside,strength,milk?1:.66,Math.max(.001,size.z*.001))
      const baseKey=base.customProgramCacheKey()
      paint.customProgramCacheKey=()=>[baseKey,'mould',family,baked].join('/')
      paint.onBeforeCompile=(s,r)=>{
        if(!custom)base.onBeforeCompile.call(paint,s,r)
        Object.assign(s.uniforms,light.uniforms,{mouldResponse:{value:gain}})
        s.vertexShader=common+(baked?'attribute vec3 light8;\n':'')+(custom?optics:'')+s.vertexShader.replace(
          '#include <project_vertex>',vertex+(baked?'bakedM=light8;':'bakedM=vec3(0.);')+(custom?`
            pM=position*1000.;
            shapeM=vec3(.21+.46*bakedM.r,.12+.29*bakedM.r,.46*bakedM.g);
            screenM=gl_Position;
            pxM=vec2(projectionMatrix[0].x,projectionMatrix[1].y)*.0005;
          `:''))
        const text=s.fragmentShader, end='#include <opaque_fragment>'
        const a=text.indexOf('#include <lights_physical_fragment>'), b=text.indexOf(end)
        if(b<0||custom&&(a<0||b<a))throw Error('Incompatible mould shader '+id)
        if(!custom){
          s.fragmentShader=fragment+text.replace(end,shadeMould+'\noutgoingLight*=mouldLight*(1.-.24*shadeM);\n'+end)
          return
        }
        let header=fragment+optics
        if(milk){
          const layer=shell?[.805,3.6]:inside?[.873,3.1]:lip?[.885,2.8]:
            zone==='brace'?[.82,3.8]:core?[.838,4.5]:zone==='outside'?[.844,3.4]:[.946,3.9]
          header+='uniform vec4 sizeM,biasM,gridM;uniform sampler2D grainM;uniform float glossM;\n'
          Object.assign(s.uniforms,{
            grainM:{value:grain},sizeM:{value:size},gridM:{value:grid},
            biasM:{value:[...layer,+inside,zone==='relief'?.51:lip?1.08:1]},
            glossM:{value:lip?1.61:shell?1.12:inside?.65:core?.7:.89},
          })
        }else{
          const [alpha,path,body,spec,cap=0]=(family==='pcr'&&thinZones[zone])||clearZones[zone]||[.29,.62,.44,.79]
          const cell=family==='cell', tip=family==='tip'
          header+='uniform vec4 optFaceM,optResinM,optTintM;uniform vec2 optOptM;\n'
          Object.assign(s.uniforms,{
            optFaceM:{value:[-Math.log2(1-alpha),path,body,spec]},
            optResinM:{value:[cell?.034:tip?.16:.092,cell?.84:tip?.35:.76,1/(cell?1.58:1.49),1]},
            optTintM:{value:cell?[.984,.997,1,cap]:tip?[1,.997,.984,cap]:[.995,.998,1,cap]},
            optOptM:{value:[cell?1.67:tip?1.22:1.82,lip?1:zone==='collar'?.63:shell?.3:.12]},
          })
        }
        s.fragmentShader=header+text.slice(0,a)+shadeMould+spotVisibility+
          (milk?diffusingPP:clearPlastic)+text.slice(b+end.length)
      }
    })
  }
}
