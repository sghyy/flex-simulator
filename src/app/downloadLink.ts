import { item } from './controls'
import { t } from '../i18n'

export function downloadLink(parent:HTMLElement, style:string) {
  const link=item(parent,'a',t('下载 Windows 桌面版 ↗','Get the Windows app ↗'),style)
  link.href='https://github.com/sghyy/flex-simulator/releases/latest'
  link.target='_blank'
  link.rel='noopener noreferrer'
}
