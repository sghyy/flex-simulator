// A launcher can request fullscreen on its iframe during the initiating click.
// A direct scene instead owns fullscreen on its document element.
function target() {
  const frame = window.frameElement
  if (frame?.id==='session' && 'flexSession' in frame) return frame
  return document.getElementById('session') ?? document.documentElement
}

export function inFullscreen() {
  const element = target()
  const owner = element.ownerDocument
  return owner.fullscreenElement === element || owner.fullscreenElement === owner.documentElement
}

export function canFullscreen() {
  return typeof document!=='undefined' && !!target().ownerDocument.fullscreenEnabled
}

export async function toggleFullscreen() {
  const element = target()
  if (inFullscreen()) await element.ownerDocument.exitFullscreen()
  else await element.requestFullscreen({navigationUI:'hide'})
}

// The desktop entry runs in both launcher and scene documents. Keyboard
// events stay in the focused document, so a single keypress has one owner.
export function desktopFullscreenKey(event:KeyboardEvent) {
  if (event.key!=='F11' || event.altKey || event.ctrlKey || event.metaKey) return
  event.preventDefault()
  if (!event.repeat && canFullscreen()) void toggleFullscreen().catch(()=>{})
}
