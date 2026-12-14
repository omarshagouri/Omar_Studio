import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { handleRequest } from './service.mjs'

const token = 'test-only-token-' + 'a'.repeat(32)
const env = { STUDIO_ACCESS_TOKEN: token, OPENAI_API_KEY: 'fake-provider-key' }
const base = 'https://private-backend.example'
const endpoint = (path, body, type, auth = token) => new Request(base + path, {
  method: 'POST', headers: { authorization: 'Bearer ' + auth, 'content-type': type }, body,
})
const textRequest = (kind = 'meeting', prompt, systemPrompt) => endpoint('/v1/analyze', JSON.stringify({ kind, text: 'Ada will send the plan Friday.', prompt, systemPrompt }), 'application/json')
const recorderFile = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 77, 52, 65, 32])
const speechGuidance = 'Names and terms include Ålesund and Q&A.'
const summaryGuidance = 'Lead with next steps and include dates.'

test('health and authenticated routes fail closed without a token', async () => {
  assert.equal((await handleRequest(new Request(base + '/health'), {})).status, 200)
  const unauthorized = await handleRequest(endpoint('/v1/analyze', '{}', 'application/json', 'wrong'), env, assert.fail)
  assert.equal(unauthorized.status, 401)
  assert.equal(unauthorized.headers.get('cache-control'), 'no-store')
  assert.equal((await handleRequest(textRequest(), { STUDIO_ACCESS_TOKEN: token }, assert.fail)).status, 503)
})

test('the meeting email recipient is only returned to authenticated callers', async () => {
  const recipient = 'meeting-owner@example.com'
  const configured = { STUDIO_ACCESS_TOKEN: token, MEETING_SUMMARY_RECIPIENT: recipient }
  const url = base + '/v1/meeting-email-recipient'
  const denied = await handleRequest(new Request(url), configured, assert.fail)
  assert.equal(denied.status, 401)
  const health = await handleRequest(new Request(base + '/health'), configured)
  assert.deepEqual(await health.json(), { ok: true, meetingEmail: true })
  const authorized = new Request(url, { headers: { authorization: 'Bearer ' + token } })
  const response = await handleRequest(authorized, configured, assert.fail)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { recipient })
  assert.equal((await handleRequest(authorized, { STUDIO_ACCESS_TOKEN: token }, assert.fail)).status, 503)
})

test('validates audio and sends it to the transcription endpoint without redirects', async () => {
  assert.equal((await handleRequest(endpoint('/v1/transcribe', 'not audio', 'audio/mp4'), env, assert.fail)).status, 400)
  const input = endpoint('/v1/transcribe', recorderFile, 'audio/mp4')
  input.headers.set('x-omar-transcription-prompt', encodeURIComponent(speechGuidance))
  const response = await handleRequest(input, env, async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, 'Bearer fake-provider-key')
    assert.equal(options.body.has('language'), false)
    assert.equal(options.body.get('prompt'), speechGuidance)
    assert.deepEqual(new Uint8Array(await options.body.get('file').arrayBuffer()), recorderFile)
    return Response.json({ text: 'Ada will send the plan Friday.' })
  })
  assert.deepEqual(await response.json(), { text: 'Ada will send the plan Friday.' })
})

test('distinguishes a silent part from a failed transcription so the app can advance to the next recording', async () => {
  const silent = await handleRequest(endpoint('/v1/transcribe', recorderFile, 'audio/mp4'), env, async () => Response.json({ text: ' ' }))
  assert.equal(silent.status, 422)
  assert.deepEqual(await silent.json(), { error: 'No speech was transcribed.', code: 'no_speech' })
})

test('uses a common analysis contract and filters provider metadata', async () => {
  const response = await handleRequest(textRequest('task', summaryGuidance), env, async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions')
    assert.equal(JSON.parse(JSON.parse(options.body).messages[1].content).kind, 'task')
    assert(!JSON.parse(options.body).messages[0].content.includes(summaryGuidance))
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      summary: 'Review the plan.', decisions: [], actions: ['Ada sends the plan Friday.'], internal: 'ignore',
    }) } }] })
  })
  assert.deepEqual(await response.json(), { summary: 'Review the plan.', decisions: [], actions: ['Ada sends the plan Friday.'] })
})

test('uses the full meeting summary prompt verbatim and constrains the OpenAI response independently', async () => {
  const fullPrompt = '  ' + summaryGuidance + '\n'
  const response = await handleRequest(textRequest('meeting', undefined, fullPrompt), env, async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions')
    assert.equal(options.headers['Content-Type'], 'application/json')
    const body = JSON.parse(options.body)
    assert.equal(body.messages[0].content, fullPrompt)
    assert.equal(body.response_format.type, 'json_schema')
    assert.deepEqual(body.response_format.json_schema.schema.required, ['summary', 'decisions', 'actions'])
    assert.deepEqual(JSON.parse(body.messages[1].content), { kind: 'meeting', text: 'Ada will send the plan Friday.' })
    return Response.json({ choices: [{ message: { content: '{"summary":"Planning","decisions":[],"actions":[]}' } }] })
  })
  assert.equal(response.status, 200)
  const oversized = await handleRequest(textRequest('meeting', undefined, 'a'.repeat(2501)), env, assert.fail)
  assert.equal(oversized.status, 400)
})

test('returns a safe retryable failure and hides provider error details', async () => {
  const failed = await handleRequest(textRequest('meeting', summaryGuidance), env, async (_url, options) => {
    const body = JSON.parse(options.body)
    assert.match(body.messages[0].content, /JSON object/)
    assert(body.messages[0].content.endsWith(summaryGuidance))
    return new Response('private provider diagnostics', { status: 500 })
  })
  assert.equal(failed.status, 502)
  assert.doesNotMatch(await failed.text(), /private provider diagnostics/)
  const malformed = await handleRequest(textRequest('meeting', undefined, ''), env, async (_url, options) => {
    assert.equal(JSON.parse(options.body).messages[0].content, '')
    return Response.json({ choices: [] })
  })
  assert.equal(malformed.status, 502)
  assert.match((await malformed.json()).error, /full summary prompt in Settings/)
})

test('an authenticated meeting can fall back to Cloudflare without advancing on silence or exposing upstream details', async () => {
  const seen = []
  const aiEnv = { ...env, AI: { run: async (model, input) => {
    seen.push(model)
    if (model.includes('whisper')) {
      assert.deepEqual(new Uint8Array(Buffer.from(input.audio, 'base64')), recorderFile)
      assert.equal(input.task, 'transcribe')
      assert.equal(input.initial_prompt, speechGuidance)
      return { text: 'Ada sender budsjettet på fredag.', transcription_info: { language: 'no' } }
    }
    assert.equal(input.messages[0].content, summaryGuidance)
    return { response: '```json\n{"summary":"Ada sender budsjettet.","decisions":[],"actions":["Send budsjettet på fredag."]}\n```' }
  } } }
  const optIn = request => {
    request.headers.set('x-omar-ai-fallback', 'cloudflare')
    return request
  }
  const rejected = async () => new Response(null, { status: 401 })
  const audio = optIn(endpoint('/v1/transcribe', recorderFile, 'audio/mp4'))
  audio.headers.set('x-omar-transcription-prompt', encodeURIComponent(speechGuidance))
  const speech = await handleRequest(audio, aiEnv, rejected)
  assert.deepEqual(await speech.json(), { text: 'Ada sender budsjettet på fredag.', provider: 'cloudflare', language: 'no' })
  const summary = await handleRequest(optIn(textRequest('meeting', undefined, summaryGuidance)), aiEnv, async () => { throw new TypeError('connection failure') })
  assert.equal((await summary.json()).provider, 'cloudflare')
  assert.equal((await handleRequest(textRequest(), aiEnv, rejected)).status, 502)
  assert.equal((await handleRequest(optIn(textRequest('task')), aiEnv, rejected)).status, 502)
  assert.equal(seen.length, 2)
})
