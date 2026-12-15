import { Buffer } from 'node:buffer'

const issuer = 'https://token.actions.githubusercontent.com'
const repository = 'omarshagouri/Omar_Studio'
const ref = 'refs/heads/feat/ampcorex-live-dashboard'
export const audience = 'https://ampcorex-omar-api.pages.dev/v1/ampcorex/pipelines'
export const agentsAudience = 'https://ampcorex-omar-api.pages.dev/v1/ampcorex/agents'
export const secretaryReadinessAudience = 'https://ampcorex-omar-api.pages.dev/v1/secretary/readiness'

export const operatorReadinessAudience = 'https://ampcorex-omar-api.pages.dev/v1/ampcorex/operator/readiness'

// Only the original production check workflow and the owner-tagged agent backend gate may use this identity, for their designated read routes.
export async function verifyDashboardIdentity(token, provider = fetch, trace = {}, targetAudience = audience) {
  if (!token || token.length > 16384) return false
  trace.stage = 'claims'
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return false
    const [header, payload, signature] = parts
    const decode = part => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    const { alg, kid } = decode(header)
    const c = decode(payload)
    const now = Date.now() / 1000
    const originalWorkflow = targetAudience === audience && c.ref === ref &&
      c.workflow_ref === repository + '/.github/workflows/ampcorex-pages-check.yml@' + ref
    const releaseRef = 'refs/tags/backend-agents-v0.3.16'
    const releaseWorkflow = [audience, agentsAudience, secretaryReadinessAudience, operatorReadinessAudience].includes(targetAudience) && c.ref === releaseRef &&
      c.workflow_ref === repository + '/.github/workflows/ampcorex-agents-release.yml@' + releaseRef
    if (alg !== 'RS256' || typeof kid !== 'string' || !kid ||
        c.iss !== issuer || c.aud !== targetAudience || c.repository !== repository ||
        c.repository_id !== '1462857800' || c.repository_owner_id !== '54631368' ||
        (!originalWorkflow && !releaseWorkflow) || c.event_name !== 'push' || c.sub !== 'repo:omarshagouri@54631368/Omar_Studio@1462857800:ref:' + c.ref ||
        c.workflow_sha !== c.sha || !/^[a-f0-9]{40}$/.test(c.sha) ||
        ![c.iat, c.nbf, c.exp].every(Number.isInteger) || c.iat > now + 15 ||
        c.nbf > now || c.exp <= now || c.exp <= c.iat || c.exp - c.iat > 600) return false
    trace.stage = 'keys'
    const response = await provider(issuer + '/.well-known/jwks', {
      headers: { Accept: 'application/json', 'User-Agent': 'Omar-Studio' }, redirect: 'manual', signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return false
    trace.stage = 'key-selection'
    const jwk = (await response.json()).keys.find(k => k.kid === kid && k.kty === 'RSA' && k.use === 'sig')
    if (!jwk) return false
    trace.stage = 'key-import'
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, {
      name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256',
    }, false, ['verify'])
    trace.stage = 'signature'
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, Buffer.from(signature, 'base64url'), Buffer.from(header + '.' + payload))
  } catch {
    return false
  }
}
