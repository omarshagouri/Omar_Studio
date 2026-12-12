const immutable = 'public, max-age=31536000, immutable'

export async function onRequestGet({ params, env, request }) {
  if (!/^[a-f0-9]{64}$/.test(params.hash)) return new Response(null, { status: 404 })
  const cache = caches.default
  const cached = await cache.match(request)
  if (cached) return cached

  const asset = await env.UPDATES.get(`assets/${params.hash}`)
  if (!asset) return new Response(null, { status: 404 })
  const response = new Response(asset.body, {
    headers: { 'content-type': 'application/octet-stream', 'cache-control': immutable, etag: asset.httpEtag },
  })
  // Caching is best effort and the Expo manifest also verifies the body hash.
  await cache.put(request, response.clone()).catch(() => {})
  return response
}
