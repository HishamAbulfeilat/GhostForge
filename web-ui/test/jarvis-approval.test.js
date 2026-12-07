'use strict'
// G.F.A.I approval window (Jarvis Desktop parity): a risky action waits for an
// explicit Approve for a short window (30 s by default, JARVIS_APPROVAL_SECONDS
// to change it); no answer counts as a deny. These cover the pure helpers the
// server and the approval card share. The route behaviour (deny runs nothing,
// expiry is returned) is in jarvis-confirm-webhook.test.js.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const approval = require('../lib/approval.ts')
const confirmations = require('../lib/jarvis-confirmations.ts')

test('approval window defaults to 30 seconds and clamps the env setting', () => {
  assert.equal(confirmations.approvalWindowMs({}), 30_000)
  assert.equal(confirmations.approvalWindowMs({ JARVIS_APPROVAL_SECONDS: '45' }), 45_000)
  assert.equal(confirmations.approvalWindowMs({ JARVIS_APPROVAL_SECONDS: '2' }), 10_000)
  assert.equal(confirmations.approvalWindowMs({ JARVIS_APPROVAL_SECONDS: '99999' }), 600_000)
  assert.equal(confirmations.approvalWindowMs({ JARVIS_APPROVAL_SECONDS: 'soon' }), 30_000)
  assert.equal(confirmations.approvalWindowMs({ JARVIS_APPROVAL_SECONDS: '-5' }), 30_000)
})

test('a pending action expires after the window and cannot be taken late', () => {
  confirmations.clearPendingConfirmations()
  const now = 1_000_000
  const id = confirmations.createPendingConfirmation('u1', 'mac_control', { script: 'x' }, now)
  assert.equal(confirmations.pendingExpiresAt(id, now), now + 30_000)
  assert.equal(confirmations.takePendingConfirmation(id, 'u1', now + 30_001), null)
  assert.equal(confirmations.pendingExpiresAt(id, now + 30_001), null)
})

test('a pending action can be taken inside the window, once, by its user only', () => {
  confirmations.clearPendingConfirmations()
  const now = 2_000_000
  const id = confirmations.createPendingConfirmation('u1', 'mac_control', { script: 'y' }, now)
  assert.equal(confirmations.takePendingConfirmation(id, 'u2', now + 1000), null)
  const entry = confirmations.takePendingConfirmation(id, 'u1', now + 29_000)
  assert.equal(entry.tool, 'mac_control')
  assert.equal(confirmations.takePendingConfirmation(id, 'u1', now + 29_500), null)
})

test('approve and deny words', () => {
  for (const w of ['confirm', 'Yes', 'approve', 'go ahead', 'نعم', 'yes!']) assert.ok(approval.isApproveWord(w), w)
  for (const w of ['cancel', 'No', 'deny', 'stop', 'never mind', 'لا', 'no.']) assert.ok(approval.isDenyWord(w), w)
  for (const w of ['yes delete everything too', 'no idea', 'confirmed?', '']) {
    assert.equal(approval.isApproveWord(w), false, w)
    assert.equal(approval.isDenyWord(w), false, w)
  }
})

test('countdown seconds and expiry fallback', () => {
  assert.equal(approval.approvalSecondsLeft(10_000, 0), 10)
  assert.equal(approval.approvalSecondsLeft(10_000, 9_001), 1)
  assert.equal(approval.approvalSecondsLeft(10_000, 10_000), 0)
  assert.equal(approval.approvalSecondsLeft(10_000, 50_000), 0)
  assert.equal(approval.approvalExpiry(90_000, 1_000), 90_000)
  assert.equal(approval.approvalExpiry(undefined, 1_000), 31_000)
  assert.equal(approval.approvalExpiry(500, 1_000), 31_000, 'an expiry in the past falls back')
  assert.equal(approval.approvalExpiry('soon', 1_000), 31_000)
})

test('card params are short, one line each, and capped', () => {
  const lines = approval.summarizeParams({
    script: 'tell application "Finder"\n  to delete file "A"',
    long: 'x'.repeat(500),
    empty: '',
    n: 3,
    a: 1,
    b: 2,
  })
  assert.equal(lines[0], 'script: tell application "Finder" to delete file "A"')
  assert.ok(lines[1].length <= 'long: '.length + 120)
  assert.ok(lines[1].endsWith('…'))
  assert.ok(!lines.some(l => l.startsWith('empty')))
  assert.equal(lines.length, 5)
  assert.equal(lines[4], '+2 more')
})

test('the Jarvis page renders the approval card and denies on timeout without the model', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'app', 'jarvis', 'page.tsx'), 'utf8')
  assert.match(page, /<ApprovalCard/)
  assert.match(page, /denyRisk: true, denyReason: reason/)
  const card = fs.readFileSync(path.join(__dirname, '..', 'components', 'ApprovalCard.tsx'), 'utf8')
  assert.match(card, /onDenyRef\.current\('timeout'\)/)
  assert.match(card, /No answer counts as deny/)
  assert.doesNotMatch(card, /\b(ml|mr|pl|pr)-\d|text-(left|right)\b/, 'logical Tailwind utilities only')
})
