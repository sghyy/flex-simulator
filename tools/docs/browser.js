// This script and the complete index are inlined for file:// use.
const $ = id => document.getElementById(id)
const db = JSON.parse($('directory').textContent)
const { classes, members, labels, audit } = db
const byId = new Map(classes.map(c => [c.id, c]))
const byKey = new Map(members.map(m => [m.key, m]))
const byType = new Map(db.types.map(t => [t.key, t]))
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
const link = (hash, text) => '<a href="#' + esc(hash) + '">' + esc(text) + '</a>'
const code = value => '<code>' + esc(value) + '</code>'
const tag = (text, color = '') => '<span class="tag ' + color + '">' + esc(text) + '</span>'
const paragraph = text => '<p>' + text + '</p>'
const source = obj => '<footer>官方源码 · <a target="_blank" rel="noopener noreferrer" href="' +
  esc(obj.href) + '">' + esc(obj.href.split('/').pop()) + ' ↗</a>　' + db.sourceCommit.slice(0, 10) + ' · 需联网</footer>'
const table = (head, rows) => '<table><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') +
  '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('') + '</tbody></table>'
const normalize = text => text.toLowerCase().replace(/[._\s()]/g, '')
const search = $('search')
const object = $('object')
let selected = ''
let visible = []
const readExample = 'const protocol = flex.createProtocolContext()\nconst lights = protocol.rail_lights_on\nconst closed = protocol.door_closed'
const classIndex = new Map(classes.map(c => [c.id, normalize([c.id, c.title, c.topic, ...c.fields.map(f => f.signature)].join(' '))]))
const texts = new Map(members.map(m => [m.key, normalize([
  classIndex.get(m.id), m.key, m.summary, m.scope, labels.status[m.status], labels.kind[m.kind],
  m.signature, m.binding, audit[m.key]?.runtime, ...(audit[m.key]?.errors ?? []), ...m.candidates,
  labels.owner[m.owner], labels.execution[m.execution],
].join(' '))]))
const kinds = { method: 'ƒ', property: 'P', setter: '=', field: 'T' }

function navigation() {
  $('build').textContent = 'v' + db.version + ' · Flex ' + db.robotSoftwareVersion
  for (const name of ['status', 'kind'])
    for (const [key, value] of Object.entries(labels[name]))
      if ((key === 'field' || members.some(m => m[name] === key))) $(name).add(new Option(value, key))
  object.add(new Option('全部对象', ''))
  object.add(new Option('依赖类型 · Dependencies', 'Dependencies'))
  let nav = '<a class="object" data-class="" href="#all"><b>全部对象</b><small>' + classes.length + '</small></a>'
  nav += '<a class="object" data-class="Dependencies" href="#Dependencies"><span>依赖类型<em>Dependencies</em></span><small>' + db.types.length + '</small></a>'
  let topic
  for (const c of classes) {
    if (topic !== c.topic) nav += '<h2>' + esc(topic = c.topic) + '</h2>'
    nav += '<a class="object" data-class="' + c.id + '" href="#' + c.id + '"><span>' +
      esc(c.title) + '<em title="' + c.id + '">' + c.id + '</em></span><small>' + (c.count || '—') + '</small></a>'
    object.add(new Option(c.title + ' · ' + c.id, c.id))
  }
  $('classes').innerHTML = nav
}

function results() {
  const terms = search.value.trim().split(/\s+/).map(normalize).filter(Boolean)
  const matches = text => terms.every(term => text.includes(term))
  const kind = $('kind').value
  const status = $('status').value
  const klass = object.value
  const found = members.filter(m => (!klass || klass === m.id) && (!kind || kind === m.kind)
    && (!status || status === m.status) && matches(texts.get(m.key)))
  const fields = ![kind, status].every(s => !s || s === 'field') ? [] : classes.filter(c =>
    (!klass || c.id === klass) && (!c.count || c.fields.length) && matches(classIndex.get(c.id)))
  const types = ![kind, status].every(s => !s || s === 'field') || (klass && klass !== 'Dependencies') ? [] :
    db.types.filter(t => matches(normalize(t.key + t.signature))).map(t => ({
      key: t.key, id: 'Dependencies', name: t.id, summary: '依赖类型', kind: 'field', status: 'field',
    }))
  visible = [...types, ...found, ...fields.map(c => ({ key: c.id, id: c.id, name: c.id, summary: c.title, kind: 'field', status: 'field' }))]
  if (!klass && !types.some(t => normalize(t.name) === normalize(search.value))) visible.push(...visible.splice(0, types.length))
  const totalTypes = fields.length + types.length
  $('count').textContent = found.length + ' 个成员' + (totalTypes ? ' · ' + totalTypes + ' 个类型' : '')
  $('list').innerHTML = visible.map(m =>
    '<a href="#' + m.key + '" class="item"><i class="' + m.kind + '" title="' + labels.kind[m.kind] + '">' + kinds[m.kind] +
    '</i><span><strong>' + m.name + '</strong><em>' + esc(m.summary) + '</em>' + (m.kind === 'field' || klass ? '' : '<small>' + m.id + '</small>') +
    '</span><b class="dot ' + m.status + '" title="' + labels.status[m.status] + '" aria-label="' + labels.status[m.status] + '"></b></a>'
  ).join('') || '<div class="empty">未找到对应成员。可尝试英文标识、中文释义或重置筛选。</div>'
  $('list').scrollTop = 0
  for (const el of document.querySelectorAll('[data-class]')) el.ariaCurrent = el.dataset.class === klass ? 'true' : null
  highlight()
}

function highlight() {
  for (const row of $('list').querySelectorAll('a')) row.ariaCurrent = row.hash.slice(1) === selected ? 'true' : null
}

function guide() {
  const counts = Object.keys(audit).length
  const score = field => Object.values(audit).filter(a => a[field] === 'assignable').length + '/' + counts
  return '<div class="eyebrow">FLEX SIMULATOR　/　v' + db.version + '</div><h1>TypeScript API</h1>' +
    paragraph('按对象检索模拟器的 TypeScript 接口。当前对照 Flex 机器人软件 ' + db.robotSoftwareVersion +
      '，覆盖 Protocol API ' + db.min + ' 至 ' + db.max + ' 的版本标记。') +
    '<div class="tags">' + tag(classes.length + ' 个对象', 'blue') + tag(members.length + ' 个声明') +
      tag(counts + ' 个部分支持', 'subset') + link('Dependencies', db.types.length + ' 个依赖类型 →') + '</div>' +
    '<h2>已开放成员的类型检查</h2>' + table(['审计目标', '通过', '检查范围'], [
      ['开放接口', score('result'), '参数引用本地对象，递归检查已开放的返回成员。'],
      ['完整声明', score('fullResult'), '对照上游全部类型，包含嵌套对象中未开放的成员。'],
    ]) + '<small>两项均仅审计部分支持的成员。未开放的声明未参与计分。</small>' +
    '<h2>从现有的虚拟设备读取状态</h2>' + paragraph('应用已经持有 ' + code('flex') +
      ' 实例。以下查询只读取舱内灯与前窗状态，离线页面本身不执行代码。') +
    '<pre>' + esc(readExample) + '</pre><div class="tags">' +
    link('ProtocolContext.rail_lights_on', '舱内灯状态 →') + '　' + link('ProtocolContext.door_closed', '前窗状态 →') + '</div>' +
    '<h2>如何判断能否调用</h2>' + table(['标记', '含义'], [
      [tag('部分支持', 'subset'), '绿色圆点代表已有运行时实现。以当前签名和已开放分支为准。'],
      [tag('类型可赋值', 'assignable'), '运行时成员可赋给目标类型。仅做静态单向检查，功能和网格表现仍需独立验收。'],
      [tag('未实现'), '只登记上游声明。模拟器当前没有开放该能力。'],
      [tag('不适用'), '其他机型或已移除的接口。'],
    ]) +
    '<h2>快速查阅</h2>' + paragraph('按 <kbd>/</kbd> 搜索。可组合关键词，如“热循环 关盖”，按 Enter 打开首项。' +
      '对象列表只统计直接声明，继承成员见基类链接。方法、属性和属性写入分别标记为 ƒ、P 和 =。') +
    paragraph('页面可离线检索。访问官方源码时会打开固定提交的 GitHub 页面。')
}

function typeView(t) {
  if (!t) return '<div class="eyebrow">TYPE REFERENCE</div><h1>Dependencies</h1>' +
    paragraph('目标声明中的 External 名称索引到以下本地依赖类型。点击类型名查看底层别名、字段和引用对象。') +
    table(['类型', '声明'], db.types.map(item => [link(item.key, item.id), code(item.signature)]))
  const uses = members.filter(m => m.refs.includes(t.id))
  return '<div class="meta">' + link('Dependencies', 'Dependencies') + ' / 依赖类型</div><h1>' + esc(t.id) + '</h1>' +
    signature('映射', t.signature, true) +
    (t.types.length ? '<h2>引用定义</h2><pre class="light">' + esc(t.types.join('\n\n')) + '</pre>' : '') +
    (t.links.length ? paragraph('相关对象　' + t.links.map(id => link(id, id)).join('、')) : '') +
    (uses.length ? '<h2>引用该类型的声明</h2>' + uses.map(m => paragraph(link(m.key, m.key))).join('') : '')
}

function classView(c) {
  const inherited = c.parents.filter(id => byId.has(id))
  const children = classes.filter(child => child.parents.includes(c.id))
  const data = members.filter(m => m.id === c.id)
  const open = data.filter(m => m.status === 'subset').length
  return '<div class="eyebrow">' + esc(c.topic) + '</div><h1>' + c.id + '</h1><p class="subtitle">' + esc(c.title) + '</p>' +
    '<div class="tags">' + tag(c.count + ' 个直接声明') + (open ? tag(open + ' 个部分支持', 'subset') : '') + '</div>' +
    (c.parents.length ? '<h2>上游基类</h2>' + c.parents.map(id => byId.has(id) ? link(id, id) : code(id)).join('、') : '') +
    (inherited.length ? paragraph('通过基类链接查看继承的成员。子类的 API 等级和支持情况可能不同。') : '') +
    (children.length ? '<h2>派生对象</h2>' + children.map(obj => link(obj.id, obj.id)).join('、') : '') +
    (c.fields.length ? '<h2>类型字段</h2>' + table(['TypeScript', '上游注解'], c.fields.map(f => [code(f.signature), code(f.type)])) : '') +
    (data.length ? '<h2>成员</h2>' + table(['声明', '含义', '支持'], data.map(m =>
      [link(m.key, m.name), esc(m.summary), tag(labels.status[m.status], m.status)])) : '') + source(c)
}

function signature(title, value, local) {
  const text = value.replaceAll('; (', ';\n  (')
  return '<div class="line"><h2>' + title + '</h2><button class="copy">复制签名</button></div><pre' +
    (local ? '' : ' class="light"') + '>' + esc(text) + '</pre>'
}

function notes(m) {
  if (m.status !== 'subset') return '访问前可用 ' + code('requireMember') + ' 检查。该成员会被拒绝，原因是 ' + code(m.status) + '。'
  if (m.scope) return esc(m.scope)
  if (m.kind === 'setter') return '写入权限与读取权限独立。只读或越级写入可能被接口守卫拒绝。'
  if (m.key === 'ProtocolContext.rail_lights_on') return '返回虚拟设备当前的照明状态。亮度与环境光由场景单独呈现。'
  if (m.key === 'ProtocolContext.door_closed') return '根据前窗实际位置返回布尔值。中间姿态也属于未关闭。'
  if (m.id === 'Task') return '任务与创建它的虚拟时钟关联。读取属性不会主动推进时间。'
  if (m.execution === 'query') return '读取对象信息。配置改变或会话结束后，请从当前设备重新取得对象。'
  if (m.execution === 'binding') return '只绑定可用的对象。装配冲突或硬件不匹配可能导致绑定失败。'
  if (m.execution === 'background') return '操作可能启动后台任务。请求返回时，目标状态仍可能在变化。'
  if (m.execution === 'motion') return '提交虚拟机械动作。命令完成与网格动画验收分开判断。'
  if (m.execution === 'control') return '由当前运行会话处理。运行状态或操作权限不符时可能被拒绝。'
  return '当前开放部分分支。参数、装配和会话权限可能限制调用。'
}

function detail(m) {
  const a = audit[m.key]
  const c = byId.get(m.id)
  const pair = m.kind === 'setter' ? m.key.slice(0, -7) : m.key + '.setter'
  const related = [...new Set((m.signature + ' ' + (a?.runtime ?? '')).match(/\w+/g))]
    .filter(id => byId.has(id) && id !== m.id)
  const versions = m.versions.map(v => esc(v).replace(/^changed /, '变更 ').replace(/^added /, '新增 ').replace(/^removed /, '移除 '))
  const setter = m.kind === 'setter'
  return '<div class="meta">' + link(m.id, m.id) + ' / ' + esc(c.title) + ' / ' + labels.kind[m.kind] +
    '</div><h1>' + m.name + '</h1><p class="subtitle">' + esc(m.summary) + '</p><div class="tags">' +
    tag(labels.status[m.status], m.status) +
    tag('API ≥ ' + m.minimum, 'blue') + tag(labels.owner[m.owner] + ' · ' + labels.execution[m.execution]) + '</div>' +
    (a ? '<div class="tags audit">' + tag('开放接口 · ' + labels.result[a.result], a.result) +
      tag('完整声明 · ' + labels.result[a.fullResult], a.fullResult) + '</div>' +
      (a.difference ? paragraph('差异定位　' + esc(a.difference)) : '') : '') +
    (setter ? paragraph(code('.setter') + ' 是写入权限的索引后缀。实际使用属性赋值语法 ' +
      code('object.' + m.name.slice(0, -7) + ' = value') + '。') : '') +
    (a ? signature(setter ? '运行时写入值类型' : '运行时类型', a.runtime, true) : '') +
    (a?.types.length ? '<details><summary>展开参数与返回类型</summary><pre class="light">' +
      esc(a.types.join('\n\n')) + '</pre></details>' : '') +
    (a && m.signature !== m.binding ? signature('开放接口声明', m.binding, false) : '') +
    signature('TypeScript 完整声明', m.signature, !a) +
    (m.refs.length ? paragraph('依赖类型　' + m.refs.map(name => link('Dependencies.' + name, name)).join('、')) : '') +
    '<div class="info">' + paragraph(notes(m)) +
      (a?.result === 'mismatch' ? paragraph('当前签名与目标存在差异，调用时请按上方运行时类型编写。') : '') +
      (a ? paragraph('此处仅核对类型。行为和三维表现需单独验证。') : '') + '</div>' +
    (byKey.has(pair) ? paragraph(link(pair, (m.kind === 'setter' ? '查阅属性' : '查阅写入接口') + ' →')) : '') +
    (related.length ? paragraph('相关对象　' + related.map(id => link(id, id)).join('、')) : '') +
    (a?.errors.length ? '<h2>直接抛出的错误</h2><div class="tags">' + a.errors.map(code).join('') +
      '</div><small>从当前方法体提取。被调用的函数或命令还可能报告其他错误。</small>' : '') +
    (m.params.length ? '<h2>上游参数</h2>' + table(['名称', '类型', '默认值'], m.params.map(p =>
      [code(p.name), code(p.type || '—'), Object.hasOwn(p, 'default') ? code(p.default) : (['kwargs', 'varargs'].includes(p.kind) ? '可变' : '必填')])) +
      '<small>保留 Python 原始默认值。TypeScript 可选参数以签名中的问号为准。</small>' : '') +
    (m.returns ? '<h2>上游返回</h2>' + code(m.returns) : '') +
    (m.candidates.length ? '<h2>关联命令</h2><div class="tags">' + m.candidates.map(code).join('') +
      '</div><small>源码静态分析候选，不代表实际调用顺序或已支持的命令。</small>' : '') +
    '<h2>版本记录</h2>' + paragraph('Flex 最低等级 ' + m.minimum + '，本页核对至 ' + db.max + '。' +
      (m.requires ? '上游成员声明要求 ' + esc(m.requires) + '。' : '')) +
    (versions.length ? paragraph('源码注记　' + versions.join(' · ')) : '') +
    (m.checks.length ? paragraph('内部分支　' + m.checks.map(esc).join(' · ')) : '') +
    (versions.length || m.checks.length ? '<small>变更和移除可能只涉及部分参数。旧版本行为以源码为准。</small>' : '') + source(m)
}

function render(key, open = true) {
  selected = key
  const c = byId.get(key)
  const m = byKey.get(key)
  const dep = key === 'Dependencies' || byType.has(key)
  if (c || key === 'all' || key === 'Dependencies' || (m && !visible.includes(m)) || (dep && !visible.some(d => d.key === key))) {
    search.value = $('status').value = $('kind').value = ''
    object.value = dep ? 'Dependencies' : c?.id ?? m?.id ?? ''
    results()
  }
  $('detail').innerHTML = m ? detail(m) : c ? classView(c) : dep ? typeView(byType.get(key)) : guide()
  $('main').scrollTop = 0
  document.body.classList.toggle('reading', open && key !== 'all')
  highlight()
  $('list').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
}
function go(key) {
  if (location.hash === '#' + key) render(key)
  else location.hash = key
}
function narrow() {
  document.body.classList.remove('reading')
  results()
  const current = visible[0]
  if (current && !visible.some(m => m.key === selected)) {
    render(current.key, false)
    history.replaceState(null, '', '#' + current.key)
  }
}
navigation()
results()
render(location.hash.slice(1) || 'guide', !!location.hash)
window.addEventListener('hashchange', () => render(location.hash.slice(1)))
$('object').onchange = () => { render(object.value || 'all', false); history.replaceState(null, '', '#' + selected) }
$('clear').onclick = () => go('all')
$('back').onclick = () => document.body.classList.remove('reading')
$('kind').onchange = $('status').onchange = search.oninput = narrow
search.onkeydown = e => {
  if (e.key === 'Enter' && visible.length && !e.isComposing) { search.blur(); go(visible[0].key) }
}
document.addEventListener('keydown', e => {
  if (e.key === '/' && e.target !== search && !e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    search.select()
  }
})
document.addEventListener('click', async event => {
  const a = event.target.closest('a')
  if (a && a.hash === location.hash && a.getAttribute('href').startsWith('#')) render(a.hash.slice(1))
  if (!event.target.matches('.copy')) return
  const button = event.target
  const pre = button.parentElement.nextElementSibling
  try {
    await navigator.clipboard.writeText(pre.textContent)
    button.textContent = '已复制'
  } catch {
    const range = document.createRange()
    range.selectNodeContents(pre)
    getSelection().removeAllRanges()
    getSelection().addRange(range)
    button.textContent = '已选中，请手动复制'
  }
  setTimeout(() => { button.textContent = '复制签名' }, 1800)
})
