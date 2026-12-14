import { drawCalibration, drawIllustration, drawTool, type Tool } from './instrumentArt.ts'
import type { InstrumentFlow, InstrumentSession, Page } from './instrumentFlow.ts'
import type { DisplayLanguage } from './messages.ts'

type Hit = { x: number; y: number; w: number; h: number; run: () => void }
type Translate = (en: string, zh: string) => string
const blue = '#006cfa'
const ink = '#16212d'
const gray = '#4a4c4e'
const white = '#fff'
const danger = '#c62234'
const pale = '#e9e9e9'
const font = '"Public Sans","Segoe UI","Microsoft YaHei UI","PingFang SC",sans-serif'

function instructions(job: InstrumentSession, t: Translate, otherName: string) {
  const { mode, dual, mount, part, chute } = job
  const page = job.steps[job.index]
  const grip = mount === 'extension'
  const side = mount === 'left' ? t('left', '左侧') : t('right', '右侧')
  const name = grip
    ? t('gripper', '抓手')
    : dual
      ? t('96-Channel Pipette', '96 通道移液器')
      : t(side + ' pipette', side + '移液器')
  const nozzle = dual
    ? t('A1 nozzle at the back left', '左后角的 A1 吸嘴')
    : part?.startsWith('eight')
      ? t('backmost nozzle', '最后方的吸嘴')
      : t('nozzle', '吸嘴')
  const next = t('Continue', '继续')
  const start = t('Begin calibration', '开始校准')
  const complete = t('Complete calibration', '完成校准')
  const move = t('Move gantry to front', '将龙门架移至前方')
  const warning = t(
    'The 96-Channel Pipette weighs about 10 kg. Ask for help if needed.',
    '96 通道移液器重约 10 kg。如有需要，请寻求协助。',
  )
  const heading = (title: string, body = '', button = next, notice = '') => ({
    title,
    body,
    button,
    notice,
  })
  switch (page) {
    case 'before':
      return heading(
        t('Before you begin', '开始之前'),
        t(
          'Remove all labware from the deck. Clear the work area and gather the equipment shown on the right.',
          '请移除甲板上的所有耗材，清理工作区域并准备右侧所示的工具。',
        ) +
          (mode === 'detach'
            ? ''
            : '\n' +
              (grip
                ? t(
                    'The calibration pin is stored on the right side of the gripper, above the jaws.',
                    '校准针位于抓手右侧、夹钳上方的收纳位。',
                  )
                : t(
                    'The calibration probe is held by a magnet on the front right pillar of the robot.',
                    '校准探针通过磁力吸附在工作站右前方的立柱上。',
                  ))),
        move,
        dual && mode !== 'calibrate' ? warning : '',
      )
    case 'carriage':
      return heading(
        t('Unscrew Z-axis carriage', '松开 Z 轴滑架螺丝'),
        t(
          'Loosen the captive screw at the top right of the carriage. The right pipette mount should now slide freely up and down.',
          '松开滑架右上方的防脱螺丝。确认右侧移液器安装位可以自由上下移动。',
        ),
      )
    case 'lock':
      return heading(
        t('Reattach Z-axis carriage', '重新固定 Z 轴滑架'),
        t(
          'Lift the right mount into place and tighten the captive screw at the top right of the carriage.',
          '向上抬起右侧安装位，对准后拧紧滑架右上方的防脱螺丝。',
        ),
      )
    case 'plate':
      return heading(
        t('Attach mounting plate', '安装固定板'),
        t(
          'Line up the pins on the plate with the slots in the carriage. Adjust the height of the right mount if needed to seat the plate.',
          '将固定板上的定位销与龙门架滑架上的槽口对齐。必要时调节右侧安装位的高度，使固定板就位。',
        ),
      )
    case 'takePlate':
      return heading(
        t('Detach mounting plate', '卸下固定板'),
        t(
          'Support the plate to keep it from falling. Pull its locating pins clear of the slots in the carriage.',
          '托住固定板以防跌落，然后将定位销从滑架的槽口中取出。',
        ),
      )
    case 'mount':
      if (grip)
        return heading(
          t('Connect and secure gripper', '连接并固定抓手'),
          t(
            'Align the connector and press the gripper into place. Hold it steady and tighten the top screw first, then the bottom screw. Gently check for side-to-side movement.',
            '对准连接器并按入抓手。保持抓手位置，先拧紧上方螺丝，再拧紧下方螺丝。轻轻左右晃动，确认安装牢固。',
          ),
        )
      if (dual)
        return heading(
          t('Connect and attach 96-Channel Pipette', '连接并安装 96 通道移液器'),
          t(
            'Support the pipette and align its connector with the mounting plate. Press it into place and tighten the four screws. Make sure the pipette is secure.',
            '托住移液器，将连接器与固定板对齐。按压到位后拧紧四颗螺丝，确认移液器已牢固安装。',
          ),
          next,
          warning,
        )
      return heading(
        t('Connect and secure ' + name, '连接并固定' + name),
        t(
          'Align the connector and press the pipette into the mount. Hold it in place while tightening both screws with the hex driver. Gently check for side-to-side movement.',
          '将移液器连接器对准安装位并按入。扶稳移液器，用六角螺丝刀拧紧两颗螺丝。轻轻左右晃动，确认安装牢固。',
        ),
      )
    case 'detach':
      return heading(
        t('Detach ' + (job.other ? otherName : name), '卸载' + (job.other ? otherName : name)),
        grip
          ? t(
              'Support the gripper and loosen the top screw, then the bottom screw. The captive screws stay in place. Carefully pull the gripper away from the mount.',
              '扶住抓手，先松开上方螺丝，再松开下方螺丝。防脱螺丝留在抓手上。小心取下抓手。',
            )
          : t(
              'Hold the pipette steady and loosen the captive screws. They stay in the pipette. Carefully remove the pipette from the mount.',
              '扶住移液器，松开防脱螺丝。螺丝将留在移液器上。小心从安装位取出移液器。',
            ),
        next,
        dual && !job.other ? warning : '',
      )
    case 'cleared':
      return heading(
        t('All pipettes successfully detached', '所有移液器均已成功卸载'),
        t('The gantry is ready for the 96-Channel Pipette.', '龙门架已清空，可以安装 96 通道移液器。'),
        t('Attach pipette', '安装移液器'),
      )
    case 'attached':
      return heading(
        grip
          ? t('Gripper attached successfully', '抓手安装成功')
          : t('Pipette attached successfully', '移液器安装成功'),
        '',
        grip ? t('Calibrate gripper', '校准抓手') : t('Calibrate pipette', '校准移液器'),
      )
    case 'probe':
      return heading(
        t('Attach calibration probe', '安装校准探针'),
        t(
          'Take the probe from its holder and unlock the collar. Lift the ejector and press the probe firmly onto the ' +
            nozzle +
            '. Turn the collar to lock it and check the fit.',
          '取下校准探针并解锁套环。向上推起退吸头装置，将探针牢牢按在' +
            nozzle +
            '上。旋转套环锁定探针，轻拉确认连接牢固。',
        ),
        dual && chute ? next : start,
      )
    case 'removeChute':
      return heading(
        t('Remove waste chute', '移除外置垃圾槽'),
        t(
          'Lift the waste chute off the deck plate adapter before calibration.',
          '校准前，请从甲板适配器上取下外置垃圾槽。',
        ),
        start,
        t(
          'Leaving the chute in place will cause a collision with the pipette.',
          '如未移除，外置垃圾槽将与移液器碰撞。',
        ),
      )
    case 'removeProbe':
      return heading(
        t('Remove calibration probe', '移除校准探针'),
        t(
          'Unlock the collar, remove the probe from the nozzle and return it to its magnetic holder on the front right pillar.',
          '解锁套环，从吸嘴上取下校准探针并放回右前方立柱上的磁吸收纳位。',
        ),
        complete,
      )
    case 'returnChute':
      return heading(
        t('Re-attach waste chute', '重新安装外置垃圾槽'),
        t(
          'Fit the waste chute back onto the deck plate adapter to restore the deck configuration.',
          '将外置垃圾槽装回甲板适配器上，恢复原有的甲板配置。',
        ),
        next,
      )
    case 'frontPin':
      return heading(
        t('Insert calibration pin in front jaw', '将校准针插入前夹钳'),
        t(
          'Take the calibration pin from its holder. Attach it to the magnetic socket underneath the front gripper jaw.',
          '从收纳位取出校准针，将其吸附到抓手前夹钳底部的磁吸孔中。',
        ),
        start,
      )
    case 'rearPin':
      return heading(
        t('Insert calibration pin in rear jaw', '将校准针插入后夹钳'),
        t(
          'Remove the calibration pin from the front jaw and attach it to the socket underneath the rear jaw.',
          '从前夹钳上取下校准针，将其吸附到后夹钳底部的磁吸孔中。',
        ),
        t('Continue calibration', '继续校准'),
      )
    case 'storePin':
      return heading(
        t('Remove calibration pin', '移除校准针'),
        t(
          'Remove the pin from the rear jaw and return it to the holder on the right side of the gripper.',
          '从后夹钳上取下校准针，并放回抓手右侧的收纳位。',
        ),
        complete,
      )
    case 'calibrated':
      return heading(
        grip
          ? t('Gripper calibrated successfully', '抓手校准成功')
          : t('Pipette calibrated successfully', '移液器校准成功'),
        '',
        t('Exit', '退出'),
      )
    case 'detached':
      return heading(
        grip
          ? t('Gripper detached successfully', '抓手卸载成功')
          : t('Pipette detached successfully', '移液器卸载成功'),
        '',
        t('Exit', '退出'),
      )
    default:
      return heading('')
  }
}

function equipment(job: InstrumentSession, t: Translate): [Tool, string][] {
  const list: [Tool, string][] = []
  const grip = job.mount === 'extension'
  if (job.mode === 'attach') {
    list.push(
      grip
        ? ['gripper', t('Flex Gripper', 'Flex 转板抓手')]
        : job.dual
          ? ['head', t('96-Channel Pipette', '96 通道移液器')]
          : ['pipette', t('1- or 8-Channel Pipette', '单通道或八通道移液器')],
    )
  }
  if (job.mode !== 'detach')
    list.push(
      grip ? ['pin', t('Calibration pin', '校准针')] : ['probe', t('Calibration probe', '校准探针')],
    )
  if (job.mode !== 'calibrate' || (job.dual && job.chute))
    list.push(['driver', t('2.5 mm hex screwdriver', '2.5 mm 六角螺丝刀')])
  if (job.dual && job.mode === 'attach') list.push(['plate', t('Mounting plate', '固定板')])
  return list
}

export function paintInstrumentWizard(
  ctx: CanvasRenderingContext2D,
  flow: InstrumentFlow,
  language: DisplayLanguage,
  otherName: string,
): Hit[] {
  const hits: Hit[] = []
  const job = flow.current!
  const page = job.steps[job.index]
  const t: Translate = (en, zh) => (language === 'zh-CN' ? zh : en)
  const { title, body, button, notice } = instructions(job, t, otherName)
  const grip = job.mount === 'extension'
  const success: Page[] = ['cleared', 'attached', 'detached', 'calibrated']

  function box(x: number, y: number, w: number, h: number, r: number, color: string, run?: () => void) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fill()
    if (run) hits.push({ x, y, w, h, run })
  }
  function setFont(size: number, weight: number) {
    ctx.font = weight + ' ' + size + 'px ' + font
  }
  function text(
    value: string,
    x: number,
    y: number,
    size = 22,
    weight = 400,
    color = ink,
    align: CanvasTextAlign = 'left',
  ) {
    setFont(size, weight)
    ctx.textBaseline = 'middle'
    ctx.textAlign = align
    ctx.fillStyle = color
    ctx.fillText(value, x, y)
  }
  function paragraph(
    value: string,
    x: number,
    y: number,
    w: number,
    size = 22,
    weight = 400,
    color = ink,
    align: CanvasTextAlign = 'left',
  ) {
    setFont(size, weight)
    const left = align === 'center' ? x + w / 2 : x
    for (const block of value.split('\n')) {
      let line = ''
      for (const word of block.match(/[\w\-.,'’µ]{1,35}|./gu) ?? []) {
        if (ctx.measureText(line + word).width > w && line) {
          text(line, left, y, size, weight, color, align)
          line = ''
          y += size + 6
        }
        if (line || word.trim()) line += word
      }
      text(line, left, y, size, weight, color, align)
      y += size + 18
    }
    return y
  }
  function pill(value: string, run: () => void, fill = blue, right = 976) {
    setFont(22, 600)
    const width = Math.max(150, ctx.measureText(value).width + 56)
    box(right - width, 492, width, 60, 30, fill, run)
    text(value, right - width / 2, 522, 22, 600, white, 'center')
    return right - width
  }
  function flowTitle() {
    const verb =
      job.mode === 'attach'
        ? t('Attach', '安装')
        : job.mode === 'detach'
          ? t('Detach', '卸下')
          : t('Calibrate', '校准')
    const side = job.mount === 'left' ? t('left', '左侧') : t('right', '右侧')
    if (page === 'choose')
      return t('Attach ' + (job.mount === 'left' ? 'Left' : 'Right') + ' Pipette', '安装' + side + '移液器')
    if (grip) return verb + t(' gripper', '抓手')
    if (job.dual) {
      if (job.other)
        return t(
          'Detach ' + otherName + ' and Attach 96-Channel Pipette',
          '卸下 ' + otherName + ' 并安装 96 通道移液器',
        )
      return verb + t(' 96-Channel Pipette', ' 96 通道移液器')
    }
    return verb + t(' ' + side + ' pipette', side + '移液器')
  }
  function header() {
    const step = job.index + Number(grip)
    const count = job.steps.length - 1 + Number(grip)
    const label = flowTitle()
    text(label, 48, 58, 22, 600)
    box(16, 100, 992, 12, 0, pale)
    if (page !== 'choose' && step) {
      text('Step ' + step + ' / ' + count, 56 + ctx.measureText(label).width, 58, 22, 600, gray)
      box(16, 100, (992 * step) / count, 12, 0, blue)
    }
    if (!job.busy) {
      text('Exit', 948, 58, 22, 600, gray, 'right')
      hits.push({ x: 870, y: 18, w: 134, h: 78, run: job.exiting ? flow.advance : flow.requestExit })
    }
  }
  function chooser() {
    const attach = t('96-Channel pipette', '96 通道移液器')
    text(t('Choose a pipette to attach', '选择要安装的移液器'), 48, 151, 32, 600)
    const options = [
      t('1- or 8-Channel pipette', '单通道或八通道移液器'),
      job.other
        ? t(
            'Detach ' + otherName + ' and attach 96-Channel Pipette',
            '卸下 ' + otherName + ' 并安装 96 通道移液器',
          )
        : attach,
    ]
    options.forEach((label, i) => {
      const y = 183 + i * 100
      const selected = i === Number(job.dual)
      box(48, y, 928, 92, 12, selected ? '#dfedff' : pale, () => flow.choose(i === 1))
      box(72, y + 30, 32, 32, 16, selected ? blue : gray)
      box(75, y + 33, 26, 26, 13, white)
      if (selected) box(80, y + 38, 16, 16, 8, blue)
      text(label, 128, y + 46, 24, 600)
    })
    pill(t('Continue', '继续'), flow.advance)
  }
  function wait() {
    const action = job.busy!
    const isCal = action.startsWith('calibrate')
    const caption =
      action === 'check'
        ? t('Checking firmware', '正在检查固件')
        : isCal
          ? t('Stand back. Calibration in progress.', '正在校准，请远离工作站。')
          : action === 'home'
            ? t('Homing robot', '正在将工作站归位')
            : action === 'front' || action === 'front96' || action === 'lower96'
              ? t('Moving gantry to front', '正在将龙门架移至前方')
              : title
    if (isCal) drawCalibration(ctx, grip)
    else {
      ctx.beginPath()
      ctx.arc(512, 242, 36, -1.4, 3.7)
      ctx.strokeStyle = blue
      ctx.lineWidth = 8
      ctx.lineCap = 'round'
      ctx.stroke()
    }
    text(caption, 512, 358, 32, 600, ink, 'center')
    if (isCal)
      text(
        grip
          ? t(
              'The calibration pin will touch the calibration square in slot C2.',
              '校准针将触碰 C2 位置的校准方孔。',
            )
          : t(
              'The probe will touch each side of the calibration square in slot C2.',
              '探针将触碰 C2 位置校准方孔的各边。',
            ),
        512,
        410,
        22,
        400,
        gray,
        'center',
      )
  }
  function stepBody() {
    if (success.includes(page)) {
      drawIllustration(ctx, job, 512, 234, 0.75)
      text(title, 512, 412, 32, 600, ink, 'center')
      if (body) text(body, 512, 452, 22, 400, gray, 'center')
    } else {
      const y = paragraph(title, 48, 151, 454, 32, 600)
      const end = paragraph(body, 48, y + 3, 446)
      if (notice) {
        box(48, end - 4, 446, 84, 8, '#fff1c8')
        paragraph(notice, 64, end + 19, 414, 20, 600)
      }
      if (page === 'before') {
        const tools = equipment(job, t)
        tools.forEach(([tool, label], i) => {
          const top = 123 + i * 88
          box(536, top, 440, 80, 8, '#f3f3f3')
          drawTool(ctx, tool, 581, top + 40)
          text(label, 638, top + 40, 21, 600)
        })
      } else drawIllustration(ctx, job, 753, 283)
      if (flow.canGoBack) {
        text(t('Go back', '返回'), 48, 522, 22, 600, gray)
        hits.push({ x: 32, y: 492, w: 174, h: 60, run: flow.back })
      }
    }
    pill(button, flow.advance)
  }
  function dialog() {
    const warning = job.dual && ['carriage', 'plate', 'detach', 'takePlate', 'lock'].includes(page)
    const heading = !job.exiting
      ? t('Unable to continue', '无法继续')
      : warning
        ? t('Critical step in progress', '当前步骤非常重要')
        : t('Exit before finishing?', '确定要提前退出吗？')
    box(478, 185, 68, 68, 34, job.exiting ? '#ffd257' : danger)
    text('!', 512, 221, 42, 700, job.exiting ? ink : white, 'center')
    text(heading, 512, 298, 32, 600, ink, 'center')
    const caption = warning
      ? t(
          'Before using other pipettes, remove the mounting plate and secure the Z-axis carriage.',
          '使用其他移液器前，需卸下固定板并重新固定 Z 轴滑架。',
        )
      : t(
          'The current procedure is incomplete. Changes already made to the instruments will be kept.',
          '当前操作尚未完成。已安装或卸载的硬件将保留当前状态。',
        )
    const error = job.error ?? ''
    const detail =
      language === 'en-US'
        ? error.replace(/\s+/g, ' ').slice(0, 110)
        : /busy/i.test(error)
          ? '工作站正忙。请等待当前操作完成后重试。'
          : /chute/i.test(error)
            ? '未检测到外置垃圾槽。请检查甲板配置。'
            : /probe|pin|jaw/i.test(error)
              ? '无法完成校准。请检查校准工具和安装位置，然后重试。'
              : /plate|carriage|maintenance/i.test(error)
                ? '请检查固定板和滑架的位置，然后重试。'
                : '请检查仪器及其安装位，然后重试或退出。'
    paragraph(job.exiting ? caption : detail, 150, 354, 724, 22, 400, gray, 'center')
    const edge = job.exiting
      ? pill(t('Go back', '返回'), flow.requestExit)
      : pill(t('Try again', '重试'), flow.advance)
    pill(t('Exit', '退出'), job.exiting ? flow.advance : flow.requestExit, danger, edge - 8)
  }

  ctx.save()
  box(0, 0, 1024, 600, 0, '#e8eaec')
  ctx.shadowColor = 'rgba(18,34,50,.24)'
  ctx.shadowBlur = 12
  box(16, 16, 992, 568, 8, white)
  ctx.shadowBlur = 0
  header()
  if (job.busy) wait()
  else if (job.exiting || job.error !== null) dialog()
  else if (page === 'choose') chooser()
  else if (page !== 'firmware') stepBody()
  ctx.restore()
  return hits
}
