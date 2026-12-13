import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export default ({ config, projectRoot }) => {
  const certificate = './ota/certificate.pem'
  const certificatePath = join(projectRoot, certificate)
  const hasCertificate = existsSync(certificatePath)
  if (process.env.OMAR_REQUIRE_OTA === '1' && !hasCertificate) {
    throw new Error('A production build requires ota/certificate.pem')
  }

  return {
    ...config,
    runtimeVersion: { policy: 'fingerprint' },
    updates: {
      enabled: hasCertificate,
      url: 'https://omar-updates.ampcorex.com/manifest',
      checkAutomatically: 'ON_ERROR_RECOVERY',
      fallbackToCacheTimeout: 0,
      enableBsdiffPatchSupport: false,
      ...(hasCertificate && {
        codeSigningCertificate: certificate,
        codeSigningMetadata: {
          keyid: createHash('sha256').update(readFileSync(certificatePath)).digest('hex'),
          alg: 'rsa-v1_5-sha256',
        },
      }),
    },
  }
}
