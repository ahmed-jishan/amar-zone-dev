const {test} = require('node:test')
const assert = require('node:assert/strict')
const { htmlMailText } = require('@/lib/mail/htmlMailText')
const { gmailAuth } = require('@/lib/mail/gmailAuth')
const { saveMailFollowUp } = require('@/features/mail/followUp')
const { useTaskStore } = require('@/lib/store/taskStore')

test('Postroom: a Bengali HTML receipt becomes legible plain text, with table boundaries, no remote URLs or hidden preheader', t => {
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected network') })
  const result = htmlMailText('<!doctype html><html><head><title>Hidden title</title><style>.x{color:red}</style></head><body><div hidden>Preheader</div><span style="display:none">Duplicate</span><h1>আপনার রসিদ</h1><table><tr><td>মোট</td><td>৳৪০</td></tr></table><p>North &amp; South</p><a href="https://outside.example.test/track">Receipt centre</a><img src="https://images.example.test/pixel"></body></html>')
  assert.equal(result.truncated, false)
  assert.equal(result.text, 'আপনার রসিদ\nমোট ৳৪০\nNorth & South\nReceipt centre')
  assert.equal(network.mock.callCount(), 0)
})

test('Postroom: inert text extraction handles whitespace, empty, malformed and bounded large messages', () => {
  assert.deepEqual(htmlMailText('<p>First<br>Second <b>word</b></p><pre>two  spaces</pre>'),{text:'First\nSecond word\ntwo  spaces',truncated:false})
  assert.deepEqual(htmlMailText('<div hidden>Nothing visible</div>'), {text:'',truncated:false})
  assert.equal(htmlMailText('<div>Unclosed <b>letter').text, 'Unclosed letter')
  const big = htmlMailText('<p>' + 'x'.repeat(300000) + '</p>')
  assert.equal(big.truncated,true); assert.equal(big.text.length,64000)
  assert.equal(htmlMailText('<div>'.repeat(110) + 'deep').truncated,true)
})

const account = {id:'fixture-identity', email:'private-mailbox@example.test'}
async function taskFixture(t) {
  localStorage.clear(); await useTaskStore.persist.rehydrate()
  const lease = new AbortController()
  t.mock.method(gmailAuth, 'signalFor', () => lease.signal)
  t.mock.method(gmailAuth, 'credential', () => 'fixture-only')
  return lease
}
test('Postroom: follow-up creates only the approved editable title and local date, not Gmail data', async t => {
  await taskFixture(t)
  await saveMailFollowUp(account, '  চেক করুন  ', '2028-02-29', new AbortController().signal, true)
  const [row] = useTaskStore.getState().tasks
  assert.equal(row.title,'চেক করুন'); assert.equal(row.dueDate,'2028-02-29'); assert.equal(row.description,undefined)
  const bytes = localStorage.getItem('selfsync-tasks'); assert.ok(!bytes.includes(account.email) && !bytes.includes(account.id))
})
test('Postroom: invalid date, account switch or editor dismissal before task write leaves no follow-up', async t => {
  const lease = await taskFixture(t), ui = new AbortController()
  await assert.rejects(saveMailFollowUp(account, 'Task', '2027-02-29', ui.signal,false), /calendar date/)
  const pending = saveMailFollowUp(account, 'First mailbox only','',ui.signal,false)
  lease.abort(); await assert.rejects(pending, {name:'AbortError'})
  ui.abort(); await assert.rejects(saveMailFollowUp(account,'Closed reader','',ui.signal,false),{name:'AbortError'})
  assert.equal(useTaskStore.getState().tasks.length,0)
})
