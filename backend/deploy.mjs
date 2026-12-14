import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'

const project = 'ampcorex-omar-api'
const domain = 'omar-api.ampcorex.com'
const account = process.env.CLOUDFLARE_ACCOUNT_ID
const apiToken = process.env.CLOUDFLARE_API_TOKEN
const accessToken = process.env.OMAR_API_ACCESS_TOKEN
const openAIKey = process.env.OMAR_API_OPENAI_API_KEY
const preserveSettings = process.env.OMAR_API_PRESERVE_SETTINGS === 'true'
if (!account || !/^[a-f0-9]{32}$/.test(account) || !apiToken) throw new Error('Existing Cloudflare deployment secrets are required.')
if (accessToken && !/^[!-~]{32,256}$/.test(accessToken)) throw new Error('OMAR_API_ACCESS_TOKEN must have 32 to 256 printable characters.')

const api = `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/`
async function pages(path, body, name = project, method = body ? 'POST' : 'GET') {
  const response = await fetch(api + name + path, {
    method,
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

function wrangler(args, input, cwd) {
  execFileSync('npx', ['--yes', 'wrangler@4.173.1', 'pages', ...args], {
    input, cwd, stdio: [input ? 'pipe' : 'ignore', cwd ? 'pipe' : 'inherit', cwd ? 'pipe' : 'inherit'],
  })
}

async function waitForBinding(origin, requireMeetingEmail = false) {
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      const health = await fetch(origin + '/health', { redirect: 'error', signal: AbortSignal.timeout(8000) })
      if (health.ok) {
        const value = await health.json()
        if (value.ok === true && value.meetingFallback === 'cloudflare' && (!requireMeetingEmail || value.meetingEmail === true)) return
      }
    } catch { /* allow the deployment to propagate */ }
    await setTimeout(4000)
  }
  throw new Error('The Meeting Assistant health endpoint did not advertise the required production features.')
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
await waitForBinding(origin, preserveSettings)
const unauthorized = await fetch(origin + '/v1/analyze', { method: 'POST', redirect: 'error' })
assert.equal(unauthorized.status, 401, 'The deployed API must reject unauthenticated analysis.')
const privateEmail = await fetch(origin + '/v1/meeting-email-recipient', { redirect: 'error', signal: AbortSignal.timeout(8000) })
assert.equal(privateEmail.status, 401, 'The deployed API must keep the recipient private.')
if (preserveSettings) console.log('::notice title=Meeting email verified::The production backend can resolve the configured recipient and denies unauthenticated requests.')
const status = domains.find(item => item.name === domain)?.status
console.log(`::notice title=Meeting API deployed::${origin}; Namecheap CNAME omar-api → ${target}; custom domain ${status}.`)
const smokeToken = accessToken || randomBytes(32).toString('hex')
async function smokeRequest(path, type, body, headers = {}) {
  const response = await fetch(smokeOrigin + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(178_000),
    headers: { 'Content-Type': type, Authorization: 'Bearer ' + smokeToken, 'X-Omar-AI-Fallback': 'cloudflare', ...headers }, body,
  })
  return { status: response.status, value: await response.json().catch(() => null) }
}

function requireSmokeSuccess(result, operation) {
  if (result.status === 200) return
  const providerError = result.value?.error
  const knownErrors = ['OpenAI is rate limited. Try again later.', 'OpenAI rejected the backend credentials.',
    'OpenAI could not process the request.', 'OpenAI timed out. Try again from the saved meeting.', 'No speech was transcribed.',
    'AI processing is unavailable right now. Your meeting is saved and you can retry.', 'The AI service returned invalid notes.']
  const code = /^(?:invalid_summary_(?:json|fields)|workers_ai_(?:\d{3,6}|unavailable))$/.test(result.value?.code)
    ? ` (${result.value.code})` : ''
  throw new Error(`${operation} returned HTTP ${result.status}${code}.${knownErrors.includes(providerError) ? ' ' + providerError : ''}`)
}

async function norwegianSpeech(wav) {
  // The synthetic Norwegian voice can be classified as Swedish. Use public human speech for detection coverage.
  const recordings = await fetch('https://datasets-server.huggingface.co/first-rows?dataset=google%2Ffleurs&config=nb_no&split=test', {
    redirect: 'error', signal: AbortSignal.timeout(15_000),
  })
  if (!recordings.ok) return null
  const { rows } = await recordings.json()
  const sample = rows?.find(({ row }) => row?.audio?.[0]?.src && row.transcription?.length > 85)?.row
  if (!sample) return null
  const recording = await fetch(sample.audio[0].src, { signal: AbortSignal.timeout(16_000) })
  if (!recording.ok) return null
  await writeFile(wav, new Uint8Array(await recording.arrayBuffer()))
  const anchors = [...new Set((sample.transcription.toLocaleLowerCase('nb').match(/\p{L}{5,}/gu) ?? []))]
  return text => anchors.some(word => text.toLocaleLowerCase('nb').includes(word))
}

let smokeOrigin = origin
{
  const directory = await mkdtemp(join(tmpdir(), 'omar-meeting-smoke-'))
  let stage = 'speech fixture setup'
  let usedBackup = false
  let smokeProject
  try {
    if (!accessToken) {
      stage = 'isolated test deployment'
      // Test the same deployed Pages code and binding without sending the existing iPhone token to CI.
      const name = `omar-meeting-smoke-${randomBytes(6).toString('hex')}`
      await Promise.all(['public', 'functions', 'service.mjs', 'pipelines.mjs', 'meeting-email.mjs', 'meeting-prompts.ts'].map(path => cp(path, join(directory, path), { recursive: true })))
      const config = (await readFile('wrangler.toml', 'utf8')).replace(/^name = .*$/m, `name = ${JSON.stringify(name)}`)
      await writeFile(join(directory, 'wrangler.toml'), `${config}\n[vars]\nSTUDIO_ACCESS_TOKEN = ${JSON.stringify(smokeToken)}\n`, { mode: 0o600 })
      wrangler(['project', 'create', name, '--production-branch', 'production'], undefined, directory)
      smokeProject = name
      wrangler(['deploy', 'public', '--project-name', name, '--branch', 'production'], undefined, directory)
      const smokeSettings = await pages('', undefined, name)
      assert.match(smokeSettings.subdomain, /^[a-z0-9-]+\.pages\.dev$/)
      smokeOrigin = 'https://' + smokeSettings.subdomain
      await waitForBinding(smokeOrigin)
    }
    for (const fixture of [
      { name: 'English', voice: 'en-us', text: 'This is a meeting about the budget. Ada will send the budget on Friday.', match: /budget/i, languages: ['en'] },
      { name: 'Norwegian', voice: 'nb', text: 'Hei, og velkommen til møtet vårt i Oslo. Vi skal snakke norsk om budsjettet for neste år. Vi ble enige om å møtes igjen på fredag. Anna skal sende budsjettet til alle før møtet. Takk for at dere kom.', match: /budsj|fredag|takk|møt/i, languages: ['no', 'nb', 'nn'] },
    ]) {
      const wav = join(directory, `${fixture.voice}.wav`)
      const m4a = join(directory, `${fixture.voice}.m4a`)
      stage = `${fixture.name} speech generation`
      const checkNaturalSpeech = fixture.voice === 'nb' ? await norwegianSpeech(wav).catch(() => null) : null
      if (!checkNaturalSpeech) execFileSync('espeak-ng', ['-v', fixture.voice, '-s', '145', '-w', wav, fixture.text], { stdio: 'ignore' })
      stage = `${fixture.name} AAC encoding`
      execFileSync('ffmpeg', ['-loglevel', 'error', '-i', wav, '-ar', '24000', '-ac', '1', '-b:a', '48k', m4a])
      stage = `${fixture.name} transcription`
      const transcript = await smokeRequest('/v1/transcribe', 'audio/mp4', await readFile(m4a), {
        'X-Omar-Transcription-Prompt': encodeURIComponent(fixture.voice === 'nb' ? 'Behold språk og navn slik de blir sagt.' : 'Keep names and wording as spoken.'),
      })
      requireSmokeSuccess(transcript, stage)
      if (transcript.value?.provider === 'cloudflare') usedBackup = true
      const detected = transcript.value?.language
      const recognized = typeof transcript.value?.text === 'string' && (checkNaturalSpeech
        ? checkNaturalSpeech(transcript.value.text) : fixture.match.test(transcript.value.text))
      const matchesLanguage = !detected || fixture.languages.includes(detected)
      assert(recognized && (matchesLanguage || (fixture.voice === 'nb' && !checkNaturalSpeech)),
        `${fixture.name} speech was not transcribed as expected${detected ? ` (detected ${detected})` : ''}`)
      if (!matchesLanguage) console.log(`::warning title=Norwegian language detection::The synthetic recording was labeled ${detected}; automatic detection with human audio remains unverified.`)
      stage = `${fixture.name} summary`
      const summary = await smokeRequest('/v1/analyze', 'application/json', JSON.stringify({
        kind: 'meeting', text: transcript.value.text,
        systemPrompt: 'Write in the language of the transcript. State important deadlines. Return one JSON object with summary (string), decisions (array of strings), and actions (array of strings).',
      }))
      requireSmokeSuccess(summary, stage)
      if (summary.value?.provider === 'cloudflare') usedBackup = true
      assert(typeof summary.value?.summary === 'string' && summary.value.summary.trim() &&
        Array.isArray(summary.value.decisions) && Array.isArray(summary.value.actions), `${fixture.name} summary has an invalid structure`)
    }
    const mode = accessToken ? 'via the production URL' : 'via an authenticated Pages test deployment using the production code'
    const providers = usedBackup ? ' Cloudflare AI handled at least one request.' : ' OpenAI handled all requests.'
    console.log(`::notice title=Meeting AI verified::English and Norwegian test audio were transcribed and summarized with a fully custom summary prompt ${mode}.${providers}`)
  } catch (error) {
    const detail = stage.endsWith('transcription') || stage.endsWith('summary')
      ? error.message
      : (error.code === 'ENOENT' ? 'Required command is missing from the runner.' : `Command failed with exit status ${error.status ?? 'unknown'}.`)
    console.log(`::error title=Meeting AI smoke test failed::${stage}. ${detail}`)
    process.exitCode = 1
  } finally {
    try { if (smokeProject) await pages('', undefined, smokeProject, 'DELETE') }
    finally { await rm(directory, { recursive: true, force: true }) }
  }
}
