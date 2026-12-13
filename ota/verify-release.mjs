import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { createHash, randomBytes, verify, X509Certificate } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const origin = 'https://omar-updates.ampcorex.com'
const [runtime, updateId, appVersion] = process.argv.slice(2)
assert.match(runtime, /^[a-f0-9]{40}$/)
assert.match(updateId, /^[a-f0-9-]{36}$/)
const certificate = await readFile(new URL('./certificate.pem', import.meta.url))
const keyId = createHash('sha256').update(certificate).digest('hex')
const publicKey = new X509Certificate(certificate).publicKey
const options = () => ({ redirect: 'error', signal: AbortSignal.timeout(20000) })
const headers = { 'expo-platform': 'ios', 'expo-protocol-version': '1', 'expo-runtime-version': runtime }

const manifest = await fetch(origin + '/manifest', { ...options(), headers })
assert.equal(manifest.status, 200)
assert.equal(manifest.headers.get('expo-protocol-version'), '1')
const signature = /^sig="([A-Za-z0-9+/]+={0,2})", keyid="([a-f0-9]{64})", alg="rsa-v1_5-sha256"$/.exec(
  manifest.headers.get('expo-signature') ?? '',
)
assert.equal(signature?.[2], keyId, 'The live manifest must use the production certificate')
const body = Buffer.from(await manifest.arrayBuffer())
assert(verify('RSA-SHA256', body, publicKey, Buffer.from(signature[1], 'base64')), 'Invalid manifest signature')
const update = JSON.parse(body)
assert.equal(update.id, updateId)
assert.equal(update.runtimeVersion, runtime)
if (appVersion) assert.equal(update.metadata?.appVersion, appVersion, 'The signed manifest must contain the app version')

const assets = [update.launchAsset, ...update.assets]
for (const asset of assets) {
  const url = new URL(asset.url)
  assert.equal(url.origin, origin)
  assert.match(url.pathname, /^\/assets\/[a-f0-9]{64}$/)
  assert.equal(url.search + url.hash, '')
  const response = await fetch(url, options())
  assert.equal(response.status, 200)
  const bytes = Buffer.from(await response.arrayBuffer())
  const digest = createHash('sha256').update(bytes).digest()
  assert.equal(asset.hash, digest.toString('base64url'), `Manifest hash mismatch for ${asset.key}`)
  assert.equal(url.pathname, '/assets/' + digest.toString('hex'))
  if (asset === update.launchAsset && /^ota-ios-release-test-001(?:-|$)/.test(process.env.GITHUB_REF_NAME ?? '')) {
    assert(bytes.includes('OTA Test 001'), 'The served bundle must contain the test label')
  }
  if (asset === update.launchAsset && process.env.GITHUB_REF_NAME?.startsWith('ota-ios-release-studio-v030-')) {
    for (const label of ['Write summary offline', 'Preview attachment', 'Cancel reminder', 'Save score correction', 'Save production changes']) {
      assert(bytes.includes(label), `The served bundle is missing ${label}`)
    }
  }
  if (asset === update.launchAsset && process.env.GITHUB_REF_NAME === 'ota-ios-release-studio-v030-002-connection') {
    assert(bytes.includes('Omar Studio reuses it automatically.'), 'The served bundle must include the saved-connection settings')
  }
  if (asset === update.launchAsset && appVersion) {
    assert(bytes.includes('App version v') && bytes.includes('appVersion'), 'The served bundle must display the app version')
  }
}

const unrelatedRuntime = randomBytes(20).toString('hex')
const incompatible = await fetch(origin + '/manifest', {
  ...options(), headers: { ...headers, 'expo-runtime-version': unrelatedRuntime },
})
assert.equal(incompatible.status, 204)
const versionLabel = appVersion ? `v${appVersion} ` : ''
console.log(`Verified signed ${versionLabel}update ${updateId}, runtime ${runtime}, and ${assets.length} assets via production HTTPS.`)
if (process.env.GITHUB_ACTIONS === 'true') {
  console.log(`::notice title=Production OTA verified::${versionLabel}Update ${updateId}; runtime ${runtime}; ${assets.length} assets verified.`)
}
