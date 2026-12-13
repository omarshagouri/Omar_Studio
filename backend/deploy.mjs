import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { handleRequest } from './service.mjs'

const project = 'ampcorex-omar-api'
const domain = 'omar-api.ampcorex.com'
const account = process.env.CLOUDFLARE_ACCOUNT_ID
const apiToken = process.env.CLOUDFLARE_API_TOKEN
const accessToken = process.env.OMAR_API_ACCESS_TOKEN
const openAIKey = process.env.OMAR_API_OPENAI_API_KEY
const preserveSettings = process.env.OMAR_API_PRESERVE_SETTINGS === 'true'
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
  assert(!preserveSettings, 'The existing production Meeting API project was not found.')
  wrangler(['project', 'create', project, '--production-branch', 'production'])
  settings = await pages('')
}
assert.equal(settings.production_branch, 'production')
let domains = await pages('/domains')
if (!preserveSettings && !domains.some(item => item.name === domain)) {
  const registered = await pages('/domains', { name: domain })
  domains = [...domains, registered]
}

if (!preserveSettings && accessToken) wrangler(['secret', 'put', 'STUDIO_ACCESS_TOKEN', '--project-name', project], accessToken)
if (openAIKey) {
  wrangler(['secret', 'put', 'OPENAI_API_KEY', '--project-name', project], openAIKey)
  console.log('::notice title=OpenAI secret configured::Cloudflare accepted OPENAI_API_KEY.')
}
wrangler(['deploy', 'public', '--project-name', project, '--branch', 'production'])

const target = settings.subdomain
assert.match(target, /^[a-z0-9-]+\.pages\.dev$/)
const origin = 'https://' + target
let alive = false
for (let attempt = 0; attempt < 12; attempt++) {
  try {
    const health = await fetch(origin + '/health', { redirect: 'error', signal: AbortSignal.timeout(8000) })
    if (health.ok) {
      const value = await health.json()
      if (value.ok === true && value.meetingFallback === 'cloudflare') { alive = true; break }
    }
  } catch { /* allow the new deployment to propagate */ }
  await setTimeout(4000)
}
assert(alive, 'The Meeting Assistant health endpoint did not advertise its Cloudflare AI binding.')
const unauthorized = await fetch(origin + '/v1/analyze', { method: 'POST', redirect: 'error' })
assert.equal(unauthorized.status, 401, 'The deployed API must reject unauthenticated analysis.')
const status = domains.find(item => item.name === domain)?.status
console.log(`::notice title=Meeting API deployed::${origin}; Namecheap CNAME omar-api → ${target}; custom domain ${status}.`)
const smokeToken = accessToken || randomBytes(32).toString('hex')
let aiRestStatus
const workersAI = {
  async run(model, input) {
    const url = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(100_000),
      headers: { Authorization: 'Bearer ' + apiToken, 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    })
    aiRestStatus = response.status
    if (!response.ok) throw new Error('Workers AI inference failed.')
    const value = await response.json()
    if (value.success !== true) throw new Error('Workers AI inference failed.')
    return value.result
  },
}
async function smokeRequest(path, type, body) {
  const request = new Request(origin + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(178_000),
    headers: { 'Content-Type': type, Authorization: 'Bearer ' + smokeToken, 'X-Omar-AI-Fallback': 'cloudflare' }, body,
  })
  // The original Keychain token can stay out of CI. In that case test the same API handler in-process against live OpenAI.
  const response = accessToken ? await fetch(request) : await handleRequest(request, {
    STUDIO_ACCESS_TOKEN: smokeToken, OPENAI_API_KEY: openAIKey, AI: workersAI,
  })
  return { status: response.status, value: await response.json().catch(() => null) }
}

function requireSmokeSuccess(result, operation) {
  if (result.status === 200) return
  const providerError = result.value?.error
  const knownErrors = ['OpenAI is rate limited. Try again later.', 'OpenAI rejected the backend credentials.',
    'OpenAI could not process the request.', 'OpenAI timed out. Try again from the saved meeting.', 'No speech was transcribed.',
    'AI processing is unavailable right now. Your meeting is saved and you can retry.']
  throw new Error(`${operation} returned HTTP ${result.status}.${knownErrors.includes(providerError) ? ' ' + providerError : ''}`)
}

{
  const directory = await mkdtemp(join(tmpdir(), 'omar-meeting-smoke-'))
  let stage = 'speech fixture setup'
  let usedBackup = false
  try {
    for (const fixture of [
      { name: 'English', voice: 'en-us', text: 'This is a meeting about the budget. Ada will send the budget on Friday.', match: /budget/i },
      { name: 'Norwegian', voice: 'nb', text: 'Dette er et møte om budsjettet. Ada sender budsjettet på fredag.', match: /budsjett/i },
    ]) {
      const wav = join(directory, `${fixture.voice}.wav`)
      const m4a = join(directory, `${fixture.voice}.m4a`)
      stage = `${fixture.name} speech generation`
      execFileSync('espeak-ng', ['-v', fixture.voice, '-w', wav, fixture.text], { stdio: 'ignore' })
      stage = `${fixture.name} AAC encoding`
      execFileSync('ffmpeg', ['-loglevel', 'error', '-i', wav, '-ar', '24000', '-ac', '1', '-b:a', '48k', m4a])
      stage = `${fixture.name} transcription`
      const transcript = await smokeRequest('/v1/transcribe', 'audio/mp4', await readFile(m4a))
      requireSmokeSuccess(transcript, stage)
      if (transcript.value?.provider === 'cloudflare') usedBackup = true
      assert(typeof transcript.value?.text === 'string' && fixture.match.test(transcript.value.text), `${fixture.name} speech was not transcribed as expected`)
      stage = `${fixture.name} summary`
      const summary = await smokeRequest('/v1/analyze', 'application/json', JSON.stringify({ kind: 'meeting', text: transcript.value.text }))
      requireSmokeSuccess(summary, stage)
      if (summary.value?.provider === 'cloudflare') usedBackup = true
      assert(typeof summary.value?.summary === 'string' && summary.value.summary.trim() &&
        Array.isArray(summary.value.decisions) && Array.isArray(summary.value.actions), `${fixture.name} summary has an invalid structure`)
    }
    const mode = accessToken ? 'via the production URL' : 'with the API handler and live inference from CI'
    const providers = usedBackup ? ' Cloudflare AI handled at least one request.' : ' OpenAI handled all requests.'
    console.log(`::notice title=Meeting AI verified::English and Norwegian synthetic audio were transcribed and summarized ${mode}.${providers}`)
  } catch (error) {
    const detail = stage.endsWith('transcription') || stage.endsWith('summary')
      ? error.message
      : (error.code === 'ENOENT' ? 'Required command is missing from the runner.' : `Command failed with exit status ${error.status ?? 'unknown'}.`)
    console.log(`::error title=Meeting AI smoke test failed::${stage}. ${detail}${aiRestStatus ? ' Workers AI REST HTTP ' + aiRestStatus + '.' : ''}`)
    process.exitCode = 1
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
