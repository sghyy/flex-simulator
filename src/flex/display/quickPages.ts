import { BLUE, INK, MUTED, PALE, PANEL, WHITE, type Painter } from './protocolPaint.ts'

// Read-only screen mockups. Keep these entirely separate from ProtocolControls:
// no parameter values, positions, recipes, saved records, or execution commands.
export function createQuickPages() {
  let index = 0, category = 0
  let dialog: 'choices' | 'name' | undefined
  function reset() { index=category=0;dialog=undefined }
  function paint(p:Painter, exit:()=>void, pipettes:readonly (string|null)[]) {
    const { t,box,label,button,multi,add }=p
    const names=[
      t('Create new transfer','新建快速转移'),t('Pipette','移液器'),t('Tip rack','吸头架'),
      t('Source labware','源耗材'),t('Source wells','源孔位'),t('Destination labware','目标耗材'),
      t('Destination wells','目标孔位'),t('Volume','体积'),t('Pipette path','移液路径'),
      t('Tip change frequency','吸头更换频率'),t('Tip drop location','退吸头位置'),
      t('Liquid class','液体类别'),t('Summary and settings','摘要和设置'),
    ]
    const summary=index===names.length-1
    const dim=t('Preview only','仅供预览')
    const exitText=t('Exit','退出')
    box(0,0,1024,8,PANEL,0)
    box(0,0,1024*Math.min(1,(index+1)/12),8,BLUE,0)
    if (index) p.back(names[index],()=>{index--;category=0},544,66)
    else label(names[0],40,68,40,INK,700,610)
    button(exitText,680,38,122,60,exit,WHITE,MUTED)
    button(summary?t('Create transfer','创建转移'):t('Continue','继续'),summary?786:814,38,summary?210:170,60,
      ()=>{if (summary) dialog='choices';else index++},BLUE,WHITE,22)
    function deck() {
      box(568,124,290,30,PANEL,4)
      box(568,150,388,388,PANEL,8)
      for (let i=0;i<4;i++) {
        const y=160+i*81
        label('ABCD'[i],542,y+38,20,INK,700,30,'center')
        for (let j=0;j<4;j++) {
          const x=578+j*93
          box(x,y,88,76,WHITE,5)
          box(x+2,y+2,84,72,'#e6e7e8',4)
          if (i===3) label(String(j+1),x+44,504,20,INK,700,30,'center')
        }
      }
      box(623,538,196,24,'#959a9e',4)
    }
    if (summary) {
      const categories=[t('Overview','概览'),t('Aspirate','吸取'),t('Dispense','分配')]
      box(40,128,944,68,PANEL,36)
      categories.forEach((s,i)=>button(s,45+i*312,132,310,60,()=>{category=i},
        category===i?BLUE:PANEL,category===i?WHITE:INK,24))
      p.list(216,384,category===0?998:306,y=>{
        const values=category===0 ? names.slice(1,-1) : [t('Settings','设置'),t('Advanced settings','高级设置')]
        values.forEach((text,i)=>{
          box(40,y+88*i,944,80,PANEL)
          label(text,64,y+40+88*i)
          label('—',932,y+40+88*i,26,MUTED)
        })
        label(dim,48,y+values.length*88+36,22,MUTED,400)
      })
    } else if (index===1) {
      label(dim,40,159,25,MUTED,400)
      pipettes.forEach((name,i)=>{
        box(40,202+i*116,944,108,PANEL)
        label(i?t('Right Mount','右侧安装座'):t('Left Mount','左侧安装座'),64,256+i*116,27)
        label(name??t('Empty','空'),356,256+i*116,26,MUTED,400,590)
      })
    } else if (index===7) {
      box(40,148,449,393,PANEL)
      label('—  µL',264,339,48,MUTED,600,360,'center')
      label(dim,264,473,24,MUTED,400,340,'center')
      for (let i=0;i<12;i++) {
        const x=520+(i%3)*157, y=148+Math.floor(i/3)*101
        box(x,y,149,93,PANEL,12)
        label(['1','2','3','4','5','6','7','8','9','.','0','⌫'][i],x+74,y+47,35,MUTED,400,130,'center')
      }
    } else {
      deck()
      if (!index) {
        multi(t('Quick transfer is available as a preview only.','快速转移目前仅提供页面预览。'),60,217,402,28,INK,400,4)
        multi(t('Browse the screens without changing the deck or creating a protocol.','浏览各页不会更改甲板或创建协议。'),60,342,402,24,MUTED,400,4)
      } else {
        label(dim,40,170,24,MUTED,400)
        if (index===4||index===6) {
          box(40,209,430,306,PANEL)
          for (let i=0;i<96;i++) {
            const x=74+i%12*33, y=235+Math.floor(i/12)*36
            box(x-11,y-11,22,22,WHITE,11)
          }
        } else {
          box(40,205,430,318,PANEL)
          p.glyph(index===10?'folder':'deck',253,336,60,MUTED)
          label(t('No selection','未选择'),255,410,25,MUTED,400,392,'center')
        }
      }
    }
    if (dialog) {
      const name=dialog==='name'
      const close=()=>{dialog=name?'choices':undefined}
      p.dim(close,147,83,730,434)
      label(name?t('Name quick transfer','命名快速转移'):t('Run quick transfer now?','现在运行快速转移吗？'),179,133,31,INK,700,632)
      label('×',838,131,42,INK,400,40,'center')
      add(800,88,72,86,close)
      box(147,181,730,1,PANEL,0)
      if (name) { box(179,206,666,74,PANEL,10);label('—',202,243,28,MUTED) }
      multi(t('Preview only. No protocol will be saved or run.','仅供预览，不会保存或运行协议。'),179,name?333:276,660,25,MUTED)
      button(name?t('Go back','返回'):t('Save for later','保存以供稍后使用'),179,415,326,66,
        name?close:()=>{dialog='name'},PALE,INK)
      button(name?t('Save','保存'):t('Run now','立即运行'),519,415,326,66)
    }
  }
  return {paint,reset,get key(){return [index,category,dialog]}}
}
