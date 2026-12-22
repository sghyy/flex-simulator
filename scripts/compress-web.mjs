import { compress } from './web-assets.mjs'

console.log('Static representation sizes in bytes', compress('dist'))
