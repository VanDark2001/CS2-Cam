const fs = require('node:fs')
const path = require('node:path')
const ResEdit = require('resedit')

function stampVersion(executable) {
  const version = require('./package.json').version
  const binary = ResEdit.NtExecutable.from(fs.readFileSync(executable))
  const resources = ResEdit.NtExecutableResource.from(binary)
  const versions = ResEdit.Resource.VersionInfo.fromEntries(resources.entries)
  if (!versions.length) throw new Error('Missing executable version resource')
  for (const info of versions) {
    info.setFileVersion(version)
    info.setProductVersion(version)
    for (const language of info.getAvailableLanguages()) info.setStringValues(language, {
      ProductName: 'CS2 Cam', FileDescription: 'CS2 Cam', OriginalFilename: 'CS2 Cam.exe',
      InternalName: 'CS2 Cam', FileVersion: version, ProductVersion: version,
    })
    info.outputToResourceEntries(resources.entries)
  }
  resources.outputResource(binary)
  fs.writeFileSync(executable, Buffer.from(binary.generate()))
  console.log(`Executable version stamped: ${version}`)
}
if (require.main === module) stampVersion(path.resolve(process.argv[2]))
module.exports = { stampVersion }
