// A launcher can request fullscreen on its iframe during the initiating click.
// A direct scene instead owns fullscreen on its document element.
function target() {
  const frame = window.frameElement
  return frame?.id === 'session' && 'flexSession' in frame ? frame : document.documentElement
}

export function inFullscreen() {
  const element = target()
  return element.ownerDocument.fullscreenElement === element
}

export function canFullscreen() {
  return !!target().ownerDocument.fullscreenEnabled
}

export async function toggleFullscreen() {
  const element = target()
  if (inFullscreen()) await element.ownerDocument.exitFullscreen()
  else await element.requestFullscreen({navigationUI:'hide'})
}
