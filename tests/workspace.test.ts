import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addFollowUps, emptyWorkspace, filterCaptures, filterMatches, filterProduction, parseWorkspace, reminderTime, type Capture, type Match, type ProductionItem } from '../src/workspace/model.ts'

test('task reminders use the local due date at 9 a.m. and avoid invalid or past dates', () => {
  const time = new Date(2027, 3, 6, 9).getTime()
  assert.equal(reminderTime('2027-04-06', time - 1), time)
  assert.equal(reminderTime('2027-04-06', time), null)
  assert.equal(reminderTime('2027-02-30', 0), null)
  assert.equal(reminderTime('', 0), null)
})

test('meeting and capture actions share the inbox and deduplicate by source', () => {
  const data = addFollowUps(emptyWorkspace, 'Meeting 123', [' Send agenda ', 'Send agenda'])
  assert.equal(data.tasks.length, 1)
  assert.equal(addFollowUps(data, 'Meeting 123', ['Send agenda']), data)
  assert.deepEqual(parseWorkspace(JSON.stringify(data)), data)
})


test('workspace filters match saved notes, players and production next actions', () => {
  const capture: Capture = { id: '1', kind: 'meeting', text: 'Planning', at: 1, notes: { summary: 'Friday agenda', decisions: [], actions: [] } }
  const match: Match = { id: '2', partner: 'Ada', opponents: 'Kai and Noor', side: 'right', us: 6, them: 2, at: 2 }
  const item: ProductionItem = { id: '3', title: 'Charging review', format: 'SF', stage: 'Scripted', next: 'Record voiceover' }
  assert.deepEqual(filterCaptures([capture], 'meeting', 'planning FRIDAY'), [capture])
  assert.deepEqual(filterCaptures([capture], 'padel', ''), [])
  assert.deepEqual(filterMatches([match], 'right', 'noor ADA'), [match])
  assert.deepEqual(filterMatches([match], 'left', ''), [])
  assert.deepEqual(filterProduction([item], 'SF', 'scripted voiceover'), [item])
  assert.deepEqual(filterProduction([item], 'LF', ''), [])
})
