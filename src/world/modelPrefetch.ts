type Connection = { saveData?: boolean; effectiveType?: string }
export function canPrefetch(connection?: Connection) {
  return !connection?.saveData && !['slow-2g','2g','3g'].includes(connection?.effectiveType ?? '')
}

export const idleModels = ['single50', 'ejector1']
export const idleLimit = 1250000
export const selectionLimit = 4000000

type Job = {
  controller: AbortController
  result: Promise<ArrayBuffer | undefined>
}

// Keep at most one speculative selection, in bytes only. Taking a job transfers
// ownership to the foreground loader; later selections cannot abort that job.
export function modelPrefetch(
  sizes: Record<string, number>,
  read: (key: string, signal: AbortSignal) => Promise<ArrayBuffer>,
  loaded: (key: string) => boolean,
) {
  const jobs = new Map<string, Job>()
  let generation = 0
  function replace(keys: string[]) {
    generation++
    for (const [key, job] of jobs) {
      if (keys.includes(key)) continue
      jobs.delete(key)
      job.controller.abort()
    }
    return generation
  }
  async function start(keys: string[], budget: number, allowed: () => boolean) {
    const wanted: string[] = []
    for (const key of new Set(keys)) {
      const size = sizes[key]
      if (loaded(key) || !size || size > budget) continue
      budget -= size
      wanted.push(key)
    }
    const token = replace(wanted)
    for (const key of wanted) {
      if (token !== generation || !allowed()) return
      if (loaded(key)) continue
      let job = jobs.get(key)
      if (!job) {
        const controller = new AbortController()
        const result = read(key, controller.signal).catch(() => undefined)
        job = { controller, result }
        jobs.set(key, job)
      }
      const bytes = await job.result
      if (!bytes && jobs.get(key) === job) jobs.delete(key)
    }
  }
  function take(key: string) {
    const job = jobs.get(key)
    jobs.delete(key)
    return job?.result
  }
  return { start, take, retain: replace, cancel: () => replace([]) }
}
