// Offline visual comparison. Inputs are synthetic shapes, with no device or recording.
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'

const out = resolve(process.argv[2] ?? 'dist/geometry-review')
const entry = resolve('src/flex/geometry/review-entry.js')
const bundles = await build({
  configFile: false, logLevel: 'error',
  plugins: [{
    name: 'geometry-review',
    resolveId(id) { if (id === entry) return id },
    load(id) {
      if (id === entry) return [
        "import * as T from 'three'",
        "import {OrbitControls} from 'three/addons/controls/OrbitControls.js'",
        "import {shapeProfile} from './shape.ts'",
        "import {createShapePool} from './shell.ts'",
        '(' + review.toString() + ')(T, OrbitControls, shapeProfile, createShapePool)',
      ].join('\n')
    },
  }],
  build: { write: false, lib: { entry, name: 'GeometryReview', formats: ['iife'] } },
})
const script = bundles[0].output[0].code
await mkdir(out, { recursive: true })
const pagePath = join(out, 'index.html')
await writeFile(pagePath, `<!DOCTYPE html><html lang="zh-CN">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Flex Simulator · 耗材外形对照</title><style>
*{box-sizing:border-box}body{margin:0;background:#eef2f5;color:#142938;font:15px/1.65 system-ui,"Microsoft YaHei",sans-serif}
main{width:min(1320px,94%);margin:4vh auto}header,.line,footer,nav{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
header{border-bottom:1px solid #cbd4db;padding-bottom:16px}small{font-size:12px;letter-spacing:.09em;color:#577181;font-weight:600}
strong{font-size:21px;letter-spacing:-.04em}strong b{color:#068874}h1{font-size:clamp(26px,3vw,36px);line-height:1.2;margin:26px 0 8px;letter-spacing:-.04em}
p{margin:6px 0;color:#557082}nav{justify-content:start;margin:22px 0 15px;gap:7px}
button{border:1px solid #ccd7dc;color:#30495d;background:white;border-radius:9px;font:inherit;font-weight:550;padding:8px 15px;cursor:pointer}
button[aria-pressed=true]{background:#173445;color:white;border-color:#173445}button:hover{border-color:#0a957e}
section{display:grid;grid-template-columns:1fr 1.55fr;gap:14px}
article{min-width:0;position:relative;overflow:hidden;background:white;border:1px solid #dce4e9;border-radius:18px;display:grid;grid-template-rows:68px 1fr 66px}
.line,footer{padding:0 24px;font-weight:600}footer{border-top:1px solid #dce4e9;font-size:14px;color:#537082;font-variant-numeric:tabular-nums}
#plan,#scene{height:clamp(320px,42vh,500px);display:grid;place-items:center}svg{width:90%;max-height:95%}
article:last-child{background:radial-gradient(ellipse at top,#416074,#162c3c 80%);color:white;border-color:transparent}
#scene{position:relative}canvas{display:block;position:absolute;inset:0;touch-action:none}
article:last-child footer{border-color:#ffffff22;color:#c7dce6}
.line button{font-size:13px;padding:5px 13px;color:white;background:#ffffff15;border:1px solid #ffffff30}
.line small{color:#0b8a78}aside{margin:20px 0;padding-left:14px;border-left:3px solid #10a590}aside b{font-size:17px}
@media(max-width:760px){main{margin:18px auto}section{grid-template-columns:1fr}#plan,#scene{height:265px}
.line,footer{padding:0 16px}nav button{padding:7px 10px}article{grid-template-rows:54px 1fr 52px}header small{font-size:10px}}
</style><main>
<header><strong>Flex <b>Simulator</b></strong><small>GEOMETRY STUDY &nbsp; / &nbsp; 离线审阅</small></header>
<h1>耗材外形对照</h1><p>左图按原始尺寸绘制，右图使用回放中的三维建模代码。拖动旋转，滚轮缩放。</p>
<nav id="samples"></nav>
<section><article><div class="line">文件轮廓 <small>XY · mm</small></div><div id="plan"></div><footer id="dimensions"></footer></article>
<article><div class="line">三维简模 <div><button id="topView">俯视</button> <button id="reset">复位</button></div></div>
<div id="scene"></div><footer id="summary"></footer></article></section>
<aside><b id="title"></b><p id="caption"></p></aside>
<small>全部为合成形状 · 仅检查几何显示 · 圆孔及矩形孔均采用平底示意</small></main>
<script>${script.replaceAll('</script', '<\\/script')}</script></html>`)
console.log(pagePath)

if (process.argv.includes('--capture')) {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  try {
    const page = await browser.newPage({ viewport: { width: 1420, height: 910 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('request', req => { if (/^https?:/.test(req.url())) errors.push(req.url()) })
    await page.goto(pathToFileURL(pagePath).href)
    await page.locator('canvas').waitFor({ timeout: 10000 })
    const tabs = page.locator('nav button')
    for (let i=0; i<await tabs.count(); i++) {
      await tabs.nth(i).click()
      for (const view of ['angled', 'top']) {
        if (view === 'top') await page.locator('#topView').click()
        await page.screenshot({ path: join(out, (i+1) + '-' + view + '.png') })
      }
    }
    if (errors.length) throw Error(errors.join('\n'))
  } finally { await browser.close() }
}

function review(T, OrbitControls, shapeProfile, createShapePool) {
  const $ = id => document.getElementById(id)
  const circle = (x,y,r,z) => ({x,y,diameter:r*2,z,depth:20-z})
  const box = (x,y,w,h,z) => ({x,y,xDimension:w,yDimension:h,z,depth:20-z})
  const dims = { xDimension:120, yDimension:80, zDimension:20 }
  const cases = [
    ['混合开孔', '同一外框内的独立孔底', '圆形孔和矩形槽按文件坐标分布。左侧为 3 个圆孔，右侧两排矩形开口的底面高度不同。',
      { dimensions:dims, wells:{a:circle(23,53,16,4), b:circle(14,18,8,9), c:circle(34,18,8,12),
        d:box(61,54,22,32,7), e:box(90,54,22,32,13), f:box(79,19,58,18,3)} }],
    ['偏移原点', '保留文件中的负坐标', '十字标记为局部原点。三维模型保留相同的非对称排布和负坐标，孔阵列没有重新居中。',
      {extents:{total:{backLeftBottom:{x:-29,y:12,z:-2},frontRightTop:{x:91,y:-68,z:20}}},
        wells:{a:circle(-11,-24,11,0), b:box(46,-8,62,20,15), c:box(46,-40,62,28,7)} }],
    ['长槽', '矩形槽宽度与边缘', '疏密交替的矩形开口展示不同槽宽。外框和内部开孔分别由定义给出。',
      {dimensions:dims,wells:Array.from({length:8},(_,i)=>box(11+14*i,40,i%2?8:11,66,i+2))}],
    ['高密度阵列', '384 个独立开口', '一个模型包含 24 列、16 行圆孔。切换到俯视图检查完整阵列，放大查看孔壁和底面。',
      {dimensions:dims,wells:Array.from({length:384},(_,i)=>circle(2.5+5*(i%24),2.5+5*Math.floor(i/24),1.8,2+i%4))}],
    ['无孔盖板', '没有开孔的薄体', '仅根据外廓生成盖板。切换视角检查边缘、厚度与封闭底面。',
      {dimensions:{...dims,zDimension:6}}],
  ]
  const renderer = new T.WebGLRenderer({alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  const camera = new T.OrthographicCamera(-1,1,1,-1,.001,3)
  camera.layers.enable(1)
  const scene = new T.Scene()
  const key = new T.DirectionalLight(0xfff9eb, 2.2)
  key.position.set(-2,3,1.6)
  const fill = new T.DirectionalLight(0xc8eaff, 1.2)
  fill.position.set(1.5,1,-2)
  scene.add(new T.HemisphereLight(0xfffcf7,0x7a95a7,1.4),key,fill)
  const area = $('scene')
  area.append(renderer.domElement)
  const pool = createShapePool(), controls = new OrbitControls(camera,renderer.domElement)
  controls.enablePan=false
  controls.minZoom=.6
  controls.maxZoom=6
  let object
  function draw() { renderer.render(scene,camera) }
  function angle(overhead=false) {
    camera.position.set(overhead?0:.095,overhead?.25:.163,overhead?.0001:.205)
    camera.zoom=1
    camera.updateProjectionMatrix()
    controls.update()
    draw()
  }
  controls.addEventListener('change',draw)
  $('topView').onclick=()=>angle(true)
  $('reset').onclick=()=>angle()
  new ResizeObserver(()=>{
    const w=area.clientWidth,h=area.clientHeight
    const half=Math.max(.067,.086*h/w)
    Object.assign(camera,{left:-half*w/h,right:half*w/h,top:half,bottom:-half})
    camera.updateProjectionMatrix()
    renderer.setSize(w,h)
    draw()
  }).observe(area)
  function show(i) {
    const [,title,note,d]=cases[i]
    const profile=shapeProfile(d)
    if(object) scene.remove(object)
    object=pool.create(profile)
    const center=new T.Box3().setFromObject(object).getCenter(new T.Vector3())
    object.position.copy(center).negate()
    scene.add(object)
    angle()
    const lo=d.extents?.total.backLeftBottom, hi=d.extents?.total.frontRightTop
    const x=lo?.x??0,y=hi?.y??0,w=hi?hi.x-x:d.dimensions.xDimension,h=lo?lo.y-y:d.dimensions.yDimension
    const z=hi?hi.z-lo.z:d.dimensions.zDimension
    const holes=Object.values(d.wells??{})
    const apertures=holes.map(p=>p.diameter?
      '<circle cx="'+p.x+'" cy="'+(-p.y)+'" r="'+(p.diameter/2)+'"/>':
      '<rect x="'+(p.x-p.xDimension/2)+'" y="'+(-p.y-p.yDimension/2)+'" width="'+p.xDimension+'" height="'+p.yDimension+'"/>').join('')
    $('plan').innerHTML='<svg viewBox="'+[x-8,-y-h-8,w+16,h+16].join(' ')+'"><rect x="'+x+'" y="'+(-y-h)+'" width="'+w+'" height="'+h+'" stroke="#426577" stroke-width=".4" fill="#e7eff3"/><g stroke="#178577" stroke-width=".35" fill="white">'+apertures+'</g><path stroke="#e48027" stroke-width=".65" d="M-3 0h6 M0 -3v6"/></svg>'
    $('dimensions').textContent='外廓尺寸　'+[w,h,z].join(' × ')+' mm'
    $('title').textContent=title
    $('caption').textContent=note
    $('summary').textContent='开口 '+profile.holes.length+'　·　绘制调用 '+renderer.info.render.calls
    Array.from($('samples').children).forEach((el,j)=>el.setAttribute('aria-pressed',String(i===j)))
  }
  cases.forEach(([name],i)=>{
    const tab=document.createElement('button')
    tab.textContent=name
    tab.onclick=()=>show(i)
    $('samples').append(tab)
  })
  show(0)
}
