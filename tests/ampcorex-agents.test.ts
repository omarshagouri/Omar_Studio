/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeAgentSnapshot, agentScriptUrl, filterAgents } from '../src/features/ampcorex/agents.ts'
const record = { path: 'f/ampcorex/Short_Form/research', name: 'Research agent', language: 'bun', notUsed: false, lastRun: null }
const snapshot = { syncedAt: '2026-12-14T12:00:00Z', formats: [
  { format: 'SF', agents: [record], inventoryLimited: false, runsAvailable: false },
  { format: 'LF', agents: null, inventoryLimited: false, runsAvailable: false },
] }
test('agent snapshot distinguishes restricted inventory and strips unexpected fields', () => {
  const decoded = decodeAgentSnapshot({ ...snapshot, formats: [{ ...snapshot.formats[0], agents: [{ ...record, token: 'secret' }] }, snapshot.formats[1]] })
  assert.equal(decoded.formats[1].agents, null)
  assert.equal(decoded.formats[0].runsAvailable, false)
  assert.ok(!JSON.stringify(decoded).includes('secret'))
  assert.equal(filterAgents(decoded.formats[0].agents ?? [], 'research agent').length, 1)
})
test('agent links and snapshot reject foreign paths and duplicate formats', () => {
  assert.equal(agentScriptUrl('https://other.example'), null)
  assert.equal(agentScriptUrl('f/ampcorex/Short_Form/../secret'), null)
  assert.ok(agentScriptUrl(record.path)?.startsWith('https://studio.ampcorex.com/'))
  assert.throws(() => decodeAgentSnapshot({ ...snapshot, formats: [snapshot.formats[0], snapshot.formats[0]] }))
  assert.throws(() => decodeAgentSnapshot({ ...snapshot, formats: [{ ...snapshot.formats[0], agents: [{ ...record, path: 'f/other/agent' }] }, snapshot.formats[1]] }))
})
