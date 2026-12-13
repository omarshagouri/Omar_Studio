import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { constants, publicEncrypt, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout } from 'node:timers/promises'

const project = 'ampcorex-omar-api'
const domain = 'omar-api.ampcorex.com'
const account = process.env.CLOUDFLARE_ACCOUNT_ID
const apiToken = process.env.CLOUDFLARE_API_TOKEN
let accessToken = process.env.OMAR_API_ACCESS_TOKEN
const openAIKey = process.env.OMAR_API_OPENAI_API_KEY
if (!account || !/^[a-f0-9]{32}$/.test(account) || !apiToken) throw new Error('Existing Cloudflare deployment secrets are required.')
if (accessToken && !/^[!-~]{32,256}$/.test(accessToken)) throw new Error('OMAR_API_ACCESS_TOKEN must have 32 to 256 printable characters.')

const api = `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${project}`
async function pages(path, body) {
  const response = await fetch(api + path, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + apiToken, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
  if (path === '' && response.status === 404) return null
  const value = await response.json()
  if (!response.ok || !value.success) {
    throw new Error(`Cloudflare Pages API error (HTTP ${response.status}; codes ${value.errors?.map(error => Number(error.code)).join(', ') ?? ''}).`)
  }
  return value.result
}

function wrangler(args, input) {
  execFileSync('npx', ['--yes', 'wrangler@4.173.1', 'pages', ...args], {
    input, stdio: [input ? 'pipe' : 'ignore', 'inherit', 'inherit'],
  })
}

let settings = await pages('')
if (!settings) {
  wrangler(['project', 'create', project, '--production-branch', 'production'])
  settings = await pages('')
}
assert.equal(settings.production_branch, 'production')
let domains = await pages('/domains')
if (!domains.some(item => item.name === domain)) {
  const registered = await pages('/domains', { name: domain })
  domains = [...domains, registered]
}

let sealedToken
const existingToken = settings.deployment_configs?.production?.env_vars?.STUDIO_ACCESS_TOKEN
if (!accessToken && !existingToken && process.env.OMAR_BOOTSTRAP_ACCESS === '1') {
  const recipient = await readFile(new URL('./bootstrap-recipient.pem', import.meta.url))
  accessToken = randomBytes(32).toString('hex')
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${accessToken}`)
  sealedToken = publicEncrypt({
    key: recipient, oaepHash: 'sha256', padding: constants.RSA_PKCS1_OAEP_PADDING,
  }, Buffer.from(accessToken)).toString('base64')
}
const secrets = {
  ...(accessToken && { STUDIO_ACCESS_TOKEN: accessToken }),
  ...(openAIKey && { OPENAI_API_KEY: openAIKey }),
}
if (Object.keys(secrets).length) wrangler(['secret', 'bulk', '--project-name', project], JSON.stringify(secrets))
if (sealedToken) console.log(`::notice title=Encrypted app access token::${sealedToken}`)
wrangler(['deploy', 'public', '--project-name', project, '--branch', 'production'])

const target = settings.subdomain
assert.match(target, /^[a-z0-9-]+\.pages\.dev$/)
const origin = 'https://' + target
let alive = false
for (let attempt = 0; attempt < 12; attempt++) {
  try {
    const health = await fetch(origin + '/health', { redirect: 'error', signal: AbortSignal.timeout(8000) })
    if (health.ok && (await health.json()).ok === true) { alive = true; break }
  } catch { /* allow the new deployment to propagate */ }
  await setTimeout(4000)
}
assert(alive, 'The Meeting Assistant health endpoint did not become ready.')
const unauthorized = await fetch(origin + '/v1/analyze', { method: 'POST', redirect: 'error' })
assert.equal(unauthorized.status, 401, 'The deployed API must reject unauthenticated analysis.')
const status = domains.find(item => item.name === domain)?.status
console.log(`::notice title=Meeting API deployed::${origin}; Namecheap CNAME omar-api → ${target}; custom domain ${status}.`)
if (accessToken) {
  const test = await fetch(origin + '/v1/analyze', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(105000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
    body: JSON.stringify({ kind: 'meeting', text: 'Synthetic test meeting. Ada agreed to send the sample agenda Friday.' }),
  })
  if (test.status === 200) {
    const value = await test.json()
    assert(typeof value.summary === 'string' && Array.isArray(value.decisions) && Array.isArray(value.actions))
    console.log('::notice title=OpenAI verified::Authenticated synthetic analysis returned a valid response.')
  } else {
    const value = await test.json().catch(() => null)
    assert(!openAIKey && test.status === 503 && value?.error === 'OpenAI is not configured on the backend.',
      'Authenticated OpenAI smoke test failed.')
    console.log('::warning title=OpenAI key unavailable::App access token verified. The AI provider is still unconfigured.')
  }
} else {
  console.log('::warning title=Live AI smoke test pending::Configure both OMAR_API_ACCESS_TOKEN and OMAR_API_OPENAI_API_KEY and rerun this workflow.')
}
