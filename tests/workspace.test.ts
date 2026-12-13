import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addFollowUps, emptyWorkspace, parseWorkspace, reminderTime } from '../src/workspace/model.ts'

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
