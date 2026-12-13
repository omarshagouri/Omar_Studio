const responseHeaders = {
  'cache-control': 'private, no-store',
  'expo-protocol-version': '1',
  'expo-sfv-version': '0',
  vary: 'expo-platform, expo-runtime-version, expo-protocol-version, expo-expect-signature, accept',
}

export async function onRequestGet({ request, env }) {
  const headers = request.headers
  const runtime = headers.get('expo-runtime-version')
  if (headers.get('expo-platform') !== 'ios' ||
      headers.get('expo-protocol-version') !== '1' ||
      !/^[a-f0-9]{40}$/.test(runtime ?? '')) {
    return new Response('Unsupported update request', { status: 400, headers: responseHeaders })
  }

  const release = await env.UPDATES.get(`channels/ios/${runtime}.json`)
  if (!release) return new Response(null, { status: 204, headers: responseHeaders })

  const { kind, body, signature } = await release.json()
  // Normalize previously stored byte-sequence headers without changing the signed body.
  const fields = typeof signature === 'string' &&
    /^sig=([":])([A-Za-z0-9+/]+={0,2})\1, (keyid="[a-f0-9]{64}", alg="rsa-v1_5-sha256")$/.exec(signature)
  if (typeof body !== 'string' || !fields) {
    return new Response(null, { status: 500, headers: responseHeaders })
  }
  const wireSignature = `sig="${fields[2]}", ${fields[3]}`
  if (kind === 'rollback') {
    const boundary = 'omar-' + crypto.randomUUID()
    const directive = [
      `--${boundary}`,
      'content-disposition: form-data; name="directive"',
      'content-type: application/json',
      `expo-signature: ${wireSignature}`,
      '',
      body,
      `--${boundary}--`,
      '',
    ].join('\r\n')
    return new Response(directive, {
      headers: { ...responseHeaders, 'content-type': `multipart/mixed; boundary=${boundary}` },
    })
  }

  if (kind !== 'update') return new Response(null, { status: 500, headers: responseHeaders })
  return new Response(body, {
    headers: { ...responseHeaders, 'content-type': 'application/expo+json', 'expo-signature': wireSignature },
  })
}
