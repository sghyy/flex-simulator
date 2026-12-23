// Set the application's resources before generating the archives or signing.
import { readFileSync, writeFileSync } from 'node:fs'
import { NtExecutable, NtExecutableResource, Data, Resource } from 'resedit'

const [, , path, version, release] = process.argv
const exe = NtExecutable.from(readFileSync(path), {ignoreCert:true})
const res = NtExecutableResource.from(exe)
const icons = Data.IconFile.from(readFileSync(new URL('flex.ico',import.meta.url))).icons
const groups = Resource.IconGroupEntry.fromEntries(res.entries)
if (!groups.length || !icons.length) throw Error('No application icon')
for (const {id,lang} of groups)
  Resource.IconGroupEntry.replaceIconsForResource(res.entries,id,lang,icons.map(i=>i.data))
const [info] = Resource.VersionInfo.fromEntries(res.entries)
for (const locale of info.getAllLanguagesForStringValues()) {
  info.setFileVersion(version,locale.lang)
  info.setProductVersion(version,locale.lang)
  info.setStringValues(locale,{
    ProductName:'Flex Simulator', FileDescription:'Flex Simulator', ProductVersion:release,
    CompanyName:'Flex Simulator contributors', LegalCopyright:'Flex Simulator contributors',
    InternalName:'Flex Simulator', OriginalFilename:'Flex Simulator.exe',
  })
}
info.outputToResourceEntries(res.entries)
res.outputResource(exe)
writeFileSync(path,Buffer.from(exe.generate()))
