// Runs only inside an isolated checkout of the signed release.
import { readFileSync, writeFileSync } from 'node:fs'
const version = process.argv[2]
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid release version')
const config = JSON.parse(readFileSync('app.json')).expo
config.version = version
config.platforms = ['web']
delete config.updates
delete config.runtimeVersion
writeFileSync('app.json', JSON.stringify({ expo: config }))
function replace(path, from, to) {
  const source = readFileSync(path, 'utf8')
  if (!source.includes(from)) throw Error('Review browser adapter for ' + path)
  writeFileSync(path, source.replace(from, to))
}
replace('index.ts', 'registerRootComponent(App)', `import { createElement } from 'react'
import { PreviewFrame } from './src/app/PreviewFrame'
registerRootComponent(() => createElement(PreviewFrame, null, createElement(App)))`)
replace('src/features/dashboard/DashboardScreen.tsx', '<Label variant="heading">Tools</Label>',
  '<Label tone="muted">Web preview · v' + version + ' · Sample data</Label><Label variant="heading">Tools</Label>')
const screen = 'src/features/ampcorex/AmpCoreXScreen.tsx'
replace(screen, 'Private iPhone only', 'Sample data · Offline preview')
replace(screen, "Last successful sync: {live.snapshot ? new Date(live.snapshot.syncedAt).toLocaleString() : 'Not synchronized'}", 'Live production is available on iPhone.')
replace('src/features/settings/SettingsScreen.tsx', 'Could not read Keychain. Unlock your iPhone and try again.', 'Private connections are available on iPhone.')
