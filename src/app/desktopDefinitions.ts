import { t } from '../i18n'
import { button, item } from './controls'

export type Definitions = {
  files:{name:string;id:string}[]
  issues:{name:string;id?:string;reason:'invalid'|'standard'|'duplicate'|'conflict'}[]
}
export type Missing = {missing:string[];detail:string}

export function definitionPicker(panel:HTMLDialogElement, select:(remove?:string)=>void) {
  const section=item(panel,'details','','definition-picker')
  section.hidden=true
  const title=item(section,'summary')
  const body=item(section,'div')
  let attached:Definitions['files']=[]
  let failure:Missing|undefined
  const labels={
    invalid:t('无法读取或格式不符，请选择耗材定义 JSON。','Unreadable or invalid. Choose a labware definition JSON.'),
    standard:t('该版本已随应用提供，无需导入。','This version is already bundled with the app.'),
    duplicate:t('重复文件，已跳过。','Already added. Skipped.'),
    conflict:t('定义标识相同但内容不同。请先移除旧文件再替换。','Same ID with different contents. Remove the old file to replace it.'),
  }
  function draw(issues:Definitions['issues']=[]){
    title.textContent=t('自定义耗材','Custom labware')+' · '+attached.length+t(' 个已添加',' attached')
    body.replaceChildren()
    if(failure){
      const missing=failure.missing
      item(body,'strong',t('本次分析报告缺少 '+missing.length+' 个定义','Missing definitions reported in this analysis · '+missing.length))
      for(const id of missing){
        const added=attached.some(f=>f.id===id)
        item(body,'small',id+(added?t(' · 已添加，请重新分析确认',' · Attached, analyze again to verify'):''))
      }
      item(body,'p',t('按命名空间、名称和版本核对。分析可能停在首个错误，可一次补选多个文件。','Check namespace, name and version. Analysis may stop at the first error. You can add multiple files at once.'))
      const details=item(body,'details')
      item(details,'summary',t('原始错误','Original error'))
      item(details,'small',failure.detail)
    } else {
      item(body,'small',t('可选。内置或脚本内嵌的定义无需另选。文件仅用于本次导入。','Optional. Skip built-in or embedded definitions. Files apply only to this import.'))
    }
    for(const {id,name} of attached){
      const row=item(body,'div','','definition-row')
      const label=item(row,'span',id)
      item(label,'small',name)
      button(row,t('移除','Remove'),()=>select(id)).ariaLabel=t('移除 ','Remove ')+id
    }
    for(const issue of issues)
      item(body,'small',[issue.name,issue.id,labels[issue.reason]].filter(Boolean).join(' · '),'error')
    button(body,t('添加耗材 JSON','Add labware JSON'),()=>select(),'csv')
  }
  draw()
  return {
    busy(value:boolean){section.inert=value},
    show(){section.hidden=false},
    failed(result:Missing){
      failure=result
      section.open=true
      draw()
      section.scrollIntoView({block:'nearest'})
    },
    selected(result:Definitions){
      const changed=result.files.length!==attached.length
      attached=result.files
      draw(result.issues)
      return changed
    },
    clear(){failure=undefined;draw();section.open=false},
  }
}
