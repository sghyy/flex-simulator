import type { CommandByName } from '../core/capabilities.ts'
import { CommandError } from '../engine/errors.ts'
import type { DeviceRequest } from './request.ts'

type CaptureRequest = Extract<DeviceRequest, {commandType:'captureImage'}>
type Receipt = CommandByName['captureImage']['result']
export type FrameProvider = (size?:readonly [number,number])=>Promise<Uint8Array>

// Only capture the simulator's own canvas. No camera device, filesystem,
// network or fallback picture. The browser canvas is capped at 4096 per side.
export function frameOptions({params}:CaptureRequest) {
  const {resolution, fileName, pan, zoom, brightness, contrast, saturation}=params
  if ([pan,zoom,brightness,contrast,saturation].some(o=>o!=null))
    throw new CommandError('UnsupportedCameraOption')
  const [w,h]=resolution ?? [1920,1080]
  if (!Number.isInteger(w) || !Number.isInteger(h) || w<320 || h<240 || w>4096 || h>4096)
    throw new CommandError('InvalidResolution')
  if (fileName!==undefined && (!fileName.trim() || /[\\/\0\r\n]/.test(fileName)))
    throw new CommandError('InvalidFilename')
  return {fileName, resolution:Object.freeze([w,h] as const)}
}

export class RunFrames {
  private readonly images=new Map<string, Uint8Array>()
  private readonly provider?: FrameProvider
  constructor(provider?:FrameProvider) { this.provider=provider }
  get available() { return !!this.provider }
  snapshot() {
    return Object.freeze(Object.fromEntries([...this.images].map(([key,bytes])=>[key,bytes.slice()])))
  }
  async capture(
    request:CaptureRequest, id:string, current:()=>boolean, commit:(receipt:Readonly<Receipt>)=>void,
  ):Promise<string> {
    if (!this.provider) throw new CommandError('CameraUnavailable')
    const {fileName,resolution}=frameOptions(request)
    const name=fileName ?? 'view-'+(this.images.size+1)+'.png'
    if (this.images.has(name)) throw new CommandError('InvalidFilename')
    const frame=await this.provider(resolution)
    // Cancellation and session replacement can happen during canvas encoding.
    if (!current()) throw new CommandError('RunStopped')
    if (!(frame instanceof Uint8Array) || !frame.byteLength) throw new CommandError('CameraUnavailable')
    // Publish the image and receipt in the same turn. A stop in a later
    // microtask must see both or neither, even before this promise settles.
    this.images.set(name,frame.slice())
    commit(Object.freeze({fileId:id, resolution, zoom:1, pan:null, brightness:50, contrast:50, saturation:50}))
    return id
  }
}
