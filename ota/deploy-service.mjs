import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFile } from 'node:fs/promises'
import { setTimeout } from 'node:timers/promises'

const project = 'ampcorex-omar-updates'
const productionBranch = 'production'
const hostname = 'omar-updates.ampcorex.com'
const bucket = 'ampcorex-omar-ota-production'
const account = process.env.CLOUDFLARE_ACCOUNT_ID
const token = process.env.CLOUDFLARE_API_TOKEN

if (!account || !/^[a-f0-9]{32}$/.test(account) || !token) {
  throw new Error('Configure CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in GitHub Actions secrets')
}

const apiOrigin = `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${project}`

async function pagesApi(path, { body, allowMissing = false } = {}) {
  const response = await fetch(apiOrigin + path, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15000),
  })
  if (allowMissing && response.status === 404) return null
  const data = await response.json()
  if (!response.ok || !data.success) {
    const codes = (data.errors ?? []).map(error => Number(error.code)).join(', ')
    throw new Error(`Cloudflare Pages API returned HTTP ${response.status}${codes ? ` (codes ${codes})` : ''}`)
  }
  return data.result
}

function wrangler(...args) {
  execFileSync('npx', ['--yes', 'wrangler@4.173.1', ...args], { stdio: 'inherit' })
}

let settings = await pagesApi('', { allowMissing: true })
if (!settings) {
  wrangler('pages', 'project', 'create', project, '--production-branch', productionBranch)
  settings = await pagesApi('')
}
if (settings.production_branch !== productionBranch) {
  throw new Error('The OTA Pages project exists with an unexpected production branch')
}

wrangler('pages', 'deploy', 'public', '--project-name', project, '--branch', productionBranch)

settings = await pagesApi('')
const target = settings.subdomain
const binding = settings.deployment_configs?.production?.r2_buckets?.UPDATES
if (binding?.name !== bucket) throw new Error('The production UPDATES binding does not point to the OTA bucket')
if (!/^[a-z0-9-]+\.pages\.dev$/.test(target ?? '')) {
  throw new Error('Cloudflare did not return a valid Pages hostname')
}

const runtime = randomBytes(20).toString('hex')
const headers = {
  'expo-platform': 'ios',
  'expo-protocol-version': '1',
  'expo-runtime-version': runtime,
}
let verified = false
for (let attempt = 0; attempt < 12; attempt++) {
  try {
    const response = await fetch(`https://${target}/manifest`, {
      headers,
      signal: AbortSignal.timeout(10000),
    })
    if (response.status === 204 && response.headers.get('expo-protocol-version') === '1') {
      verified = true
      break
    }
    console.log(`Manifest verification returned HTTP ${response.status}`)
  } catch (error) {
    console.log(`Manifest probe failed (${error.name})`)
  }
  await setTimeout(5000)
}
if (!verified) throw new Error('The production manifest did not return the expected no-update response')

const invalidAsset = await fetch(`https://${target}/assets/${randomBytes(32).toString('hex')}`, {
  signal: AbortSignal.timeout(10000),
})
if (invalidAsset.status !== 404) throw new Error('The missing asset route did not return HTTP 404')

const domains = await pagesApi('/domains')
const domain = domains.find(entry => entry.name === hostname) ?? await pagesApi('/domains', {
  body: { name: hostname },
})
const summary = [
  '### Omar Studio OTA service',
  '',
  `- Pages hostname: ${target}`,
  `- Production R2 binding: UPDATES → ${bucket}`,
  '- Manifest probe: HTTP 204 with Expo protocol version 1',
  '- Missing asset probe: HTTP 404',
  `- Custom domain: ${hostname} (${domain.status})`,
  `- Namecheap CNAME: omar-updates → ${target}`,
].join('\n')
console.log(summary)
if (process.env.GITHUB_ACTIONS === 'true') {
  const status = /^[a-z_]+$/.test(domain.status) ? domain.status : 'unknown'
  console.log(`::notice title=Verified OTA Pages service::CNAME omar-updates → ${target}; custom domain status: ${status}`)
}
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + '\n')
