import { AwsClient } from 'aws4fetch'
import { Buffer } from 'node:buffer'
import { createHash, createPrivateKey, randomUUID, sign, X509Certificate } from 'node:crypto'
import { appendFile, readFile } from 'node:fs/promises'
import { basename, resolve, sep } from 'node:path'

const origin = 'https://omar-updates.ampcorex.com'
const bucket = 'ampcorex-omar-ota-production'

function required(name, value) {
  if (!value) throw new Error(`Set ${name}`)
  return value
}

export async function publish({ kind, runtime, exportDirectory, appVersion, key, certificate, put, now = new Date() }) {
  if (!/^[a-f0-9]{40}$/.test(runtime)) throw new Error('Expected an iOS fingerprint runtime')
  const cert = new X509Certificate(certificate)
  const keyId = createHash('sha256').update(certificate).digest('hex')
  if (!cert.checkPrivateKey(key) || key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength < 2048 ||
      now < new Date(cert.validFrom) || now >= new Date(cert.validTo)) {
    throw new Error('Signing key or certificate is invalid')
  }

  const id = randomUUID()
  let payload
  if (kind === 'rollback') {
    payload = { type: 'rollBackToEmbedded', parameters: { commitTime: now.toISOString() } }
  } else if (kind === 'update') {
    required('the OTA app version', appVersion)
    const root = resolve(exportDirectory)
    const metadata = JSON.parse(await readFile(resolve(root, 'metadata.json'), 'utf8'))
    const ios = metadata.fileMetadata.ios

    async function uploadAsset(path, ext, contentType) {
      const filename = resolve(root, path)
      if (!filename.startsWith(root + sep)) throw new Error('Invalid Expo export asset path')
      const bytes = await readFile(filename)
      const digest = createHash('sha256').update(bytes).digest()
      const hash = digest.toString('hex')
      await put(`assets/${hash}`, bytes, 'application/octet-stream')
      return {
        key: basename(path),
        ...(ext && { fileExtension: `.${ext}` }),
        contentType,
        hash: digest.toString('base64url'),
        url: `${origin}/assets/${hash}`,
      }
    }

    const launchAsset = await uploadAsset(ios.bundle, 'hbc', 'application/javascript')
    const assets = []
    const media = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', ttf: 'font/ttf', otf: 'font/otf' }
    for (const asset of ios.assets) {
      assets.push(await uploadAsset(asset.path, asset.ext, media[asset.ext] ?? 'application/octet-stream'))
    }

    payload = {
      id,
      createdAt: now.toISOString(),
      runtimeVersion: runtime,
      launchAsset,
      assets,
      metadata: { appVersion },
      extra: {},
    }
  } else {
    throw new Error('Expected update or rollback')
  }

  const body = JSON.stringify(payload)
  const signature = sign('RSA-SHA256', Buffer.from(body), key).toString('base64')
  const envelope = JSON.stringify({ kind, body, signature: `sig="${signature}", keyid="${keyId}", alg="rsa-v1_5-sha256"` })
  await put(`releases/ios/${runtime}/${id}.json`, envelope, 'application/json')
  // Publish the pointer only after every referenced object is available.
  await put(`channels/ios/${runtime}.json`, envelope, 'application/json')
  return id
}

async function r2Failure(response, path) {
  // R2 signature errors can include canonical requests and access-key identifiers.
  // Keep only the structured provider code and request ID in CI output.
  const xml = await response.text().catch(() => '')
  const code = /<Code>([A-Za-z][A-Za-z0-9_]{0,79})<\/Code>/.exec(xml)?.[1] ?? 'Unknown'
  const requestId = /<RequestId>([A-Za-z0-9_-]{1,100})<\/RequestId>/.exec(xml)?.[1]
  return `R2 PUT ${path} returned HTTP ${response.status}, code ${code}${requestId ? `, request ID ${requestId}` : ''}`
}

export function createR2Put({ r2, account, diagnosePreviousSigning = false }) {
  return async (path, body, contentType) => {
    const url = `https://${account}.r2.cloudflarestorage.com/${bucket}/${path}`
    const options = { method: 'PUT', redirect: 'error', body }
    const headers = { 'content-type': contentType }

    if (diagnosePreviousSigning) {
      diagnosePreviousSigning = false
      const previous = await r2.fetch(url, { ...options, headers })
      if (previous.ok) {
        console.log('::notice title=R2 legacy PUT diagnostic::The previous signing mode accepted the first asset.')
        return
      }
      const detail = await r2Failure(previous, path)
      console.log(`::notice title=R2 legacy PUT diagnostic::${detail}`)
      if (previous.status !== 400 && previous.status !== 403) throw new Error(detail)
    }

    const digest = createHash('sha256').update(body).digest('hex')
    const response = await r2.fetch(url, {
      ...options,
      headers: { ...headers, 'x-amz-content-sha256': digest },
    })
    if (!response.ok) {
      const detail = await r2Failure(response, path)
      console.log(`::error title=R2 payload-signed upload failed::${detail}`)
      throw new Error(detail)
    }
  }
}

async function main() {
  const [kind, runtime, exportDirectory, appVersion] = process.argv.slice(2)
  const account = required('CLOUDFLARE_ACCOUNT_ID', process.env.CLOUDFLARE_ACCOUNT_ID)
  if (!/^[a-f0-9]{32}$/.test(account)) throw new Error('Invalid Cloudflare account ID')
  const r2 = new AwsClient({
    accessKeyId: required('R2_ACCESS_KEY_ID', process.env.R2_ACCESS_KEY_ID),
    secretAccessKey: required('R2_SECRET_ACCESS_KEY', process.env.R2_SECRET_ACCESS_KEY),
    service: 's3',
    region: 'auto',
  })
  const key = createPrivateKey(required('OTA_SIGNING_PRIVATE_KEY', process.env.OTA_SIGNING_PRIVATE_KEY))
  const certificate = await readFile(new URL('./certificate.pem', import.meta.url))
  const id = await publish({
    kind, runtime, exportDirectory, appVersion, key, certificate,
    put: createR2Put({
      r2, account,
      diagnosePreviousSigning: process.env.R2_DIAGNOSE_PREVIOUS_SIGNING === '1',
    }),
  })
  console.log(`Published ${kind} ${id} for iOS runtime ${runtime}`)
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `update_id=${id}\n`)
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  await main()
}
