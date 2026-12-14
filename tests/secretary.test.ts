/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeSecretarySnapshot,previewSecretary } from '../src/features/secretary/snapshot.ts'
test('Secretary snapshot decodes sample and removes unexpected private fields',()=>{
  const value={...previewSecretary,mail:{...previewSecretary.mail,items:previewSecretary.mail.items.map(m=>({...m,body:'private body'}))}}
  assert.deepEqual(decodeSecretarySnapshot(value),previewSecretary)
})
test('Secretary snapshot rejects invalid dates, reminders and unavailable records',()=>{
  const cal=previewSecretary.calendar
  for(const event of [{...cal.items[0],start:'invalid'},{...cal.items[0],reminderMinutes:[-1]}]){
    assert.throws(()=>decodeSecretarySnapshot({...previewSecretary,calendar:{...cal,items:[event]}}))
  }
  assert.throws(()=>decodeSecretarySnapshot({...previewSecretary,calendar:{...cal,status:'unavailable'}}))
})
