import { handleRequest } from '../service.mjs'

export function onRequest({ request, env }) {
  return handleRequest(request, env)
}
