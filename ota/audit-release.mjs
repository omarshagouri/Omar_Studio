import { AwsClient } from 'aws4fetch'
import { createPrivateKey, randomBytes, sign, verify, X509Certificate } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const account = process.env.CLOUDFLARE_ACCOUNT_ID
const accessKeyId = process.env.R2_ACCESS_KEY_ID
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY
const keyPem = process.env.OTA_SIGNING_PRIVATE_KEY

if (!keyPem) throw new Error('Missing OTA_SIGNING_PRIVATE_KEY')
const certificate = new X509Certificate(await readFile(new URL('./certificate.pem', import.meta.url)))
const key = createPrivateKey(keyPem)
const challenge = randomBytes(32)
if (key.asymmetricKeyType !== 'rsa' ||
    !certificate.checkPrivateKey(key) ||
    !verify('RSA-SHA256', challenge, certificate.publicKey, sign('RSA-SHA256', challenge, key))) {
  throw new Error('The environment signing key does not match the tracked certificate')
}
console.log('Production signing key matched the public certificate and signed an in-memory challenge.')

if (!account || !/^[a-f0-9]{32}$/.test(account) || !accessKeyId || !secretAccessKey) {
  throw new Error('Missing or invalid R2 credential configuration')
}
const r2 = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto', retries: 0 })
const bucket = new URL(`https://${account}.r2.cloudflarestorage.com/ampcorex-omar-ota-production`)
bucket.searchParams.set('list-type', '2')
bucket.searchParams.set('max-keys', '1')
bucket.searchParams.set('prefix', 'channels/ios/')
const response = await r2.fetch(bucket, { method: 'GET', signal: AbortSignal.timeout(15000) })
await response.body?.cancel()
if (!response.ok) throw new Error(`The R2 read-only credential check returned HTTP ${response.status}`)
console.log('R2 credentials authenticated to the production bucket with a read-only request.')
