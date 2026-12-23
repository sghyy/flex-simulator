import { t } from '../i18n'
import { button, item, modal } from './controls'

// Keep shell input literal. Never interpolate untrusted names from a drop or upload.
const setup = String.raw`py -3.12 -m venv .venv && .\.venv\Scripts\python.exe -m pip install opentrons==10.1.0`
const analyze = String.raw`if exist "analysis.json" (echo analysis.json already exists) else (.\.venv\Scripts\python.exe -m opentrons.cli analyze --check --json-output "analysis.json" "protocol.py")`

export function pythonGuide() {
  const panel = modal(t('导入 Python 协议','Import Python protocol'),()=>{})
  panel.classList.add('python-guide')
  item(panel,'p',t('网页只读取分析结果。使用桌面版可在本机分析 .py 文件并调整运行参数。','The web viewer reads analysis results. Use the desktop app to analyze .py files and adjust parameters locally.'))
  const link = item(panel,'a',t('下载 Windows 桌面版 ↗','Get the Windows app ↗'),'primary')
  link.href='https://github.com/sghyy/flex-simulator/releases/latest'
  link.target='_blank'
  link.rel='noopener noreferrer'
  const help=item(panel,'details')
  item(help,'summary',t('使用 Windows CMD 生成 JSON','Generate JSON in Windows CMD'))
  item(help,'p',t('安装 Python 3.12。把可信脚本保存为 protocol.py，在其文件夹打开 CMD。命令会在本机执行脚本。','Install Python 3.12. Save a trusted script as protocol.py and open CMD in its folder. Analysis runs the script locally.'))
  function command(title:string, value:string) {
    const row=item(help,'div','','command-row')
    item(row,'strong',title)
    const copy=button(row,t('复制命令','Copy command'),async()=>{
      try {
        await navigator.clipboard.writeText(value)
        status.textContent=t('已复制','Copied')+' · '+title
      } catch {
        field.focus()
        field.select()
        status.textContent=t('请按 Ctrl+C 复制选中的命令','Press Ctrl+C to copy the selected command')
      }
    })
    copy.ariaLabel=t('复制命令','Copy command')+' · '+title
    const field=item(help,'textarea')
    field.readOnly=true
    field.value=value
    field.ariaLabel=title
    field.rows=value===setup?3:5
  }
  command(t('1　首次设置','1　First-time setup'),setup)
  command(t('2　分析并保存','2　Analyze and save'),analyze)
  const status=item(help,'small')
  status.role='status'
  item(help,'small',t('若 analysis.json 已存在，先将其改名。命令成功后在协议库导入新生成的 analysis.json。','Rename any existing analysis.json first. After a successful run, import the new analysis.json from the library.'))
  const foot=item(panel,'div','','foot')
  button(foot,t('返回协议库','Back to library'),()=>panel.close())
}
