/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeSecretarySnapshot,previewSecretary } from '../src/features/secretary/snapshot.ts'
test('Secretary validates request and answer states and strips unknown fields',()=>{
  const value={...previewSecretary,items:previewSecretary.items.map(i=>({...i,nonce:'hidden',sheet:'private'}))}
  assert.deepEqual(decodeSecretarySnapshot(value),previewSecretary)
})
test('Secretary rejects duplicate IDs, unverified answers and incorrect counts',()=>{
  assert.throws(()=>decodeSecretarySnapshot({...previewSecretary,items:[previewSecretary.items[0],previewSecretary.items[0]]}))
  assert.throws(()=>decodeSecretarySnapshot({...previewSecretary,items:[{...previewSecretary.items[0],answer:'unverified'},previewSecretary.items[1]]}))
  assert.throws(()=>decodeSecretarySnapshot({...previewSecretary,pendingCount:0}))
})
