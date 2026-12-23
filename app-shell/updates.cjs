// Only the main process talks to GitHub. Neither the renderer nor release
// metadata supplies a URL or an installer command.
const repository = 'sghyy/flex-simulator'
const api = 'https://api.github.com/repos/' + repository + '/releases/latest'
const releases = 'https://github.com/' + repository + '/releases'
const numeric = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

function parts(version) {
  const match = numeric.exec(version)
  if (!match || !match.slice(1).every(n => Number.isSafeInteger(Number(n)))) throw Error('Invalid version')
  return match.slice(1).map(Number)
}

function compare(current, release) {
  if (release?.draft !== false || release.prerelease !== false ||
      typeof release.tag_name !== 'string' || !release.tag_name.startsWith('desktop-v'))
    throw Error('Missing stable desktop release')
  const latest = release.tag_name.slice('desktop-v'.length)
  const [base, preview] = current.split('-preview.')
  const installed = parts(base)
  const remote = parts(latest)
  const delta = remote.map((n,i) => n - installed[i]).find(n => n !== 0)
  const state = delta === undefined ? (preview ? 'available' : 'current') : delta > 0 ? 'available' : 'ahead'
  return {state, latest}
}

function updater(current, request, openExternal, format) {
  let pending, destination = releases
  async function check() {
    destination = releases
    const response = await request(api, {
      headers: {Accept:'application/vnd.github+json', 'User-Agent':'Flex-Simulator'},
      credentials:'omit', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(10000),
    })
    if (!response.ok) throw Error('GitHub unavailable')
    const metadata = await response.json()
    const result = compare(current, metadata)
    if (result.state === 'available') {
      if (format) result.format = format
      // Never interpret release Markdown or render active links.
      if (typeof metadata.body === 'string')
        result.summary = metadata.body.slice(0,2000).replace(/[*#`]/g,'').replace(/\s+/g,' ').trim().slice(0,260)
    }
    destination = releases + '/tag/desktop-v' + result.latest
    return result
  }
  return {
    check: () => pending ??= check().finally(() => { pending = undefined }),
    open: () => openExternal(destination),
  }
}
module.exports = {updater, compare}
