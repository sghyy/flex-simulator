// Opt in per desktop profile. Manual checks bypass the timer and skipped version.
const prefix='flex.desktop.updates.'
const day=24*60*60*1000
function read(key:string){
  try { return localStorage.getItem(prefix+key) } catch { return null }
}
function write(key:string,value:string){
  try { localStorage.setItem(prefix+key,value); return true } catch { return false }
}
export const enabled=()=>read('daily')==='yes'
export const setEnabled=(on:boolean)=>write('daily',on?'yes':'no')
export const skip=(version:string)=>write('skip',version)
export const remindLater=()=>write('last',String(Date.now()))

export async function dailyCheck(check:Window['flexDesktop']['checkUpdates']){
  if(!enabled())return
  const elapsed=Date.now()-Number(read('last'))
  if(elapsed>=0 && elapsed<day)return
  // Record the attempt before yielding, including failures and offline launches.
  if(!remindLater())return
  try {
    const result=await check()
    if(enabled() && result.state==='available' && read('skip')!==result.latest)return result
  } catch { /* Offline startup remains silent. Manual retry is always available. */ }
}
