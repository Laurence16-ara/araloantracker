import test from 'node:test'
import assert from 'node:assert/strict'
import { knownClients, safeSignature } from './utils.js'

test('only a plain PNG data address counts as a signature', () => {
  const ok = 'data:image/png;base64,iVBORw0KGgo+/A=='
  assert.equal(safeSignature(ok), ok)
  for (const bad of [null, '', 'data:image/png;base64,', ok + '"><script>x</script>', 'data:image/svg+xml;base64,AAAA', ok + '\n<b>', 'javascript:alert(1)']) assert.equal(safeSignature(bad), '')
})

test('an applicant is matched by mobile number, name or other name', () => {
  const clients = [
    { id: 'me', full_name: 'Juana Sample', phone: '09170000001' },
    { id: 'a', full_name: 'J. Sample', phone: '+63 917 000 0001', status: 'approved' },
    { id: 'b', full_name: 'Someone Else', aliases: 'Jing, JUANA  sample', phone: null, status: 'blocked' },
    { id: 'c', full_name: 'Not Related', phone: '', status: 'approved' },
  ]
  assert.deepEqual(knownClients(clients[0], clients).map((k) => [k.client.id, k.by]), [['b', 'name'], ['a', 'mobile number']])
  assert.deepEqual(knownClients({ id: 'x', full_name: 'New Person', phone: '' }, clients), [])
})
