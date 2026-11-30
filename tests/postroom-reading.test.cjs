const {test} = require('node:test')
const assert = require('node:assert/strict')
const { htmlMailText } = require('@/lib/mail/htmlMailText')
const { gmailAuth } = require('@/lib/mail/gmailAuth')
const { linkedFollowUp, saveMailFollowUp, snoozeMailFollowUp } = require('@/features/mail/followUp')
const { openMail } = require('@/lib/mail/mailbox')
const { collectBackupPayload } = require('@/lib/backup/collector')
const { applyRestore } = require('@/lib/backup/restorer')
const { offsetDay, todayISO, localDayKey } = require('@/lib/utils/helpers')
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
  t.mock.method(globalThis, 'fetch', async url => Response.json({ id: new URL(url).pathname.split('/').pop(), threadId: 'private-thread', labelIds: ['INBOX'],
    payload: { mimeType: 'text/plain', headers: [{name:'From',value:account.email}], body:{ data: Buffer.from('private contents').toString('base64url'), size:16 } } }))
  return { lease, mail: await openMail(account, 'private-letter') }
}
const draft = { title:'  চেক করুন  ', due:'2028-02-29', kind:'follow', lane:'reply', time:'', keepLink:false }
test('Postroom: follow-up creates only the approved editable title and local date, not Gmail data', async t => {
  const {mail} = await taskFixture(t)
  await saveMailFollowUp(account, mail, draft, new AbortController().signal, true)
  const [row] = useTaskStore.getState().tasks
  assert.equal(row.title,'চেক করুন'); assert.equal(row.dueDate,'2028-02-29'); assert.equal(row.description,undefined)
  assert.deepEqual(row.mailFollowUp,{lane:'reply'})
  const bytes = localStorage.getItem('selfsync-tasks'); assert.ok([account.email, account.id, mail.id, mail.threadId, mail.body].every(s => !bytes.includes(s)))
})
test('Postroom: invalid date, account switch or editor dismissal before task write leaves no follow-up', async t => {
  const {lease,mail} = await taskFixture(t), ui = new AbortController()
  const save = (changes = {}, detail = mail) => saveMailFollowUp(account,detail,{...draft,...changes},ui.signal,false)
  await assert.rejects(save({due:'2027-02-29'}), /calendar date/)
  await assert.rejects(save({}, {...mail}), {name:'AbortError'})
  const pending = save()
  lease.abort(); await assert.rejects(pending, {name:'AbortError'})
  ui.abort(); await assert.rejects(save(),{name:'AbortError'})
  assert.equal(useTaskStore.getState().tasks.length,0)
})

test('Postroom: one linked task per account/conversation, portable backup omits routing data including focused task', async t => {
  const {mail} = await taskFixture(t), signal = new AbortController().signal
  const plan = {...draft, keepLink:true, lane:'waiting'}
  const first = await saveMailFollowUp(account, mail, plan, signal, false)
  const reply = await openMail(account, 'another-letter')
  assert.equal(await saveMailFollowUp(account, reply, plan, signal, false),first)
  await useTaskStore.persist.rehydrate()
  const store = useTaskStore.getState()
  assert.equal(store.tasks.length,1); assert.equal(linkedFollowUp(store.tasks,account.id,reply)?.id,first)
  assert.equal(linkedFollowUp(store.tasks,'another-account',mail),undefined)
  store.startSession(first,'focus')
  const portable = collectBackupPayload(), exported = JSON.stringify(portable)
  assert.deepEqual(portable.tasks.tasks[0].mailFollowUp,{lane:'waiting'}); assert.deepEqual(portable.tasks.focusedTask.mailFollowUp,{lane:'waiting'})
  assert.ok([account.id,account.email,mail.id,mail.threadId,mail.body].every(s => !exported.includes(s)))
  portable.tasks.tasks[0].mailFollowUp.source = {accountId:'untrusted',messageId:'injected',threadId:''}
  assert.equal(applyRestore(portable,{strategy:'merge'}).success,true); await useTaskStore.persist.rehydrate()
  assert.equal(useTaskStore.getState().tasks[0].mailFollowUp.source.accountId,account.id)
  assert.equal(applyRestore(portable,{strategy:'replace'}).success,true); await useTaskStore.persist.rehydrate()
  assert.equal(useTaskStore.getState().tasks[0].mailFollowUp.source,undefined)
})

test('Postroom: a bill writes one task and alarm, never Money; snooze preserves unrelated alarms and task identity', async t => {
  const {mail} = await taskFixture(t), signal = new AbortController().signal, day = offsetDay(todayISO(), 3), next = offsetDay(day, 2)
  const bill = {...draft,kind:'bill',due:day,time:'15:30',keepLink:true}
  await assert.rejects(saveMailFollowUp(account,mail,{...bill,time:''},signal,false),/time/)
  await assert.rejects(saveMailFollowUp(account,mail,{...bill,due:'2001-01-01'},signal,false),/future/)
  assert.equal(useTaskStore.getState().tasks.length,0)
  const id = await saveMailFollowUp(account,mail,bill,signal,false)
  const task = () => useTaskStore.getState().tasks[0]
  assert.equal(task().category,'finance'); assert.equal(task().reminders.length,1)
  const rid = task().mailFollowUp.reminderId
  assert.equal(task().reminders[0].id,rid); assert.equal(localDayKey(task().reminders[0].remindAt),day)
  useTaskStore.getState().addReminder(id,{remindAt:new Date(`${day}T11:00:00`).toISOString()})
  const other = task().reminders[1]
  assert.throws(()=>snoozeMailFollowUp(id,todayISO(),false),/after today/)
  snoozeMailFollowUp(id,next,false)
  assert.equal(task().id,id); assert.equal(task().dueDate,next); assert.deepEqual(task().reminders[1],other)
  assert.equal(task().reminders[0].remindAt,new Date(`${next}T15:30:00`).toISOString()); assert.equal(task().reminders[0].id,rid)
  assert.equal(localStorage.getItem('selfsync-money-v2'),null)
  useTaskStore.getState().toggleComplete(id); assert.throws(()=>snoozeMailFollowUp(id,next,false),/active/)
})
