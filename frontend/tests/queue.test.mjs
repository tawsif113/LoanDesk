import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matches, options, initials, amount, owner, stages } from '../src/model.ts'

const loan = { id: 1254, stage: 'review', applicant: 'Meera Ali', purpose: 'Education', taskId: '12' }
test('filter by role, current stage and partial reference or purpose', () => {
  assert.ok(matches(loan, 'mine', 'checker', 'review', ' ld-125 '))
  assert.ok(matches(loan, 'open', 'officer', '', 'EDU'))
  assert.ok(matches(loan, 'all', 'officer', '', 'ali'))
  assert.ok(!matches(loan, 'mine', 'officer', '', ''))
  assert.ok(!matches(loan, 'closed', 'checker', '', ''))
  assert.ok(!matches(loan, 'all', 'checker', 'correct', ''))
})
test('closed loans have no actions or owner', () => {
  for (const stage of Object.keys(stages)) {
    const closed = ['approved', 'declined'].includes(stage)
    assert.equal(!owner[stage], closed)
    assert.equal(options[stage].length === 0, closed)
    assert.equal(matches({ ...loan, stage, taskId: closed ? null : '1' }, 'closed', 'manager', '', ''), closed)
  }
  assert.deepEqual(options.correct, ['RESUBMIT'])
  assert.deepEqual(options.verify, ['VERIFY', 'RETURN'])
})
test('formats Bangladeshi amounts and names', () => {
  assert.equal(amount(1250000), '12,50,000')
  assert.equal(initials('Samira'), 'S')
  assert.equal(initials('Md. Rafi Ali'), 'MA')
})
