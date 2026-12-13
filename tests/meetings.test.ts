/// <reference types="node" />

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatDuration, initialMeetingState, meetingReducer, mergeRecordings, meetingLimitMs, planMeetingDeletion,
  recordingBoundary, recoverSegments, searchMeetings, segmentLimitMs, segmentTitle, transcriptSections, type Meeting } from '../src/features/meetings/model.ts'

test('stopping a session adds its details to the history', () => {
  const started = meetingReducer(initialMeetingState, { type: 'start', at: 0 })
  const stopped = meetingReducer(started, { type: 'stop', at: 2300, id: 'first' })
  assert.deepEqual(stopped, {
    startedAt: null,
    history: [{ id: 'first', title: 'Meeting 1', startedAt: 0, durationMs: 2300, status: 'pending' }],
  })

  const next = meetingReducer(stopped, { type: 'start', at: 4000 })
  const finished = meetingReducer(next, { type: 'stop', at: 4500, id: 'second' })
  assert.deepEqual(finished.history.map(meeting => meeting.id), ['second', 'first'])
})

test('duplicate starts and stops leave the current session intact', () => {
  const stop = { type: 'stop', at: 2500, id: 'first' } as const
  assert.equal(meetingReducer(initialMeetingState, stop), initialMeetingState)
  const started = meetingReducer(initialMeetingState, { type: 'start', at: 1000 })
  assert.equal(meetingReducer(started, { type: 'start', at: 2000 }), started)
  const finished = meetingReducer(started, stop)
  assert.equal(meetingReducer(finished, stop), finished)
})

test('formats duration across hour boundaries and clamps negative times', () => {
  assert.equal(formatDuration(-100), '00:00:00')
  assert.equal(formatDuration(59_999), '00:00:59')
  assert.equal(formatDuration(3_661_000), '01:01:01')
})


test('recovers recorded audio without replacing existing transcripts or older history', () => {
  const old: Meeting = { id: '0', title: 'Old meeting', startedAt: 1, durationMs: 500, status: 'pending' }
  const recovered: Meeting = { id: 'a', title: 'Planning', startedAt: 2, durationMs: 1000, status: 'pending', audioUri: 'file:///local.m4a' }
  const saved = { ...recovered, transcript: 'Ada sends the roadmap Friday.' }
  assert.deepEqual(mergeRecordings([old, saved], [recovered]), [saved, old])
  assert.deepEqual(searchMeetings([saved, old], 'ROADMAP  friday'), [saved])
  assert.deepEqual(searchMeetings([saved, old], 'missing'), [])
})

test('recovery groups recordings in order and preserves transcription checkpoints across a duplicate native journal', () => {
  const group = { id: 'start-abc', title: 'Planning', startedAt: 200 }
  const first: Meeting = { ...group, id: 'a', title: segmentTitle(group), status: 'pending', durationMs: 10, audioUri: 'file:///a.m4a' }
  const second: Meeting = { ...first, id: 'b', startedAt: 300, durationMs: 20, audioUri: 'file:///b.m4a' }
  const [meeting] = recoverSegments([], [second, first])
  assert.equal(meeting.id, group.id)
  assert.equal(meeting.title, group.title)
  assert.equal(meeting.durationMs, 30)
  assert.deepEqual(meeting.segments?.map(part => part.id), ['a', 'b'])
  meeting.segments![0].transcript = 'First part saved.'
  assert.deepEqual(recoverSegments([meeting], [first, second]), [meeting])
  const unrelated: Meeting = { id: 'older', title: 'Other', startedAt: 100, status: 'pending', durationMs: 0 }
  const queue = planMeetingDeletion([meeting, unrelated], [meeting.id])
  assert.deepEqual(queue, [{ id: group.id, audioIds: ['a', 'b'] }])
  assert.deepEqual(recoverSegments([unrelated], [first, second], new Set(queue.flatMap(entry => [entry.id, ...entry.audioIds]))), [unrelated])
})

test('rotates a recording before its native file limit and finishes after two hours', () => {
  assert.equal(recordingBoundary(0, segmentLimitMs - 1), 'continue')
  assert.equal(recordingBoundary(0, segmentLimitMs), 'rotate')
  assert.equal(recordingBoundary(meetingLimitMs - segmentLimitMs, segmentLimitMs), 'finish')
  assert.equal(recordingBoundary(meetingLimitMs - 60_000, 60_000), 'finish')
})

test('splits a long transcript into bounded passages for analysis', () => {
  const transcript = 'Norwegian and English speech. '.repeat(9_000).trim()
  const sections = transcriptSections(transcript)
  assert(sections.length > 1)
  assert(sections.every(section => section.length <= 45_000))
  assert.equal(sections.join(' '), transcript)
})
