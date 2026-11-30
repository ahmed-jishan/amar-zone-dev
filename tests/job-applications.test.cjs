const { test } = require('node:test')
const assert = require('node:assert/strict')
const { jobCards, mergeJobRows } = require('@/features/mail/jobs/applications')
const { readJobs, enableJobs, eraseJobs, syncJobs, editJob, jobStorageKey, trackJobMail, remindJob } = require('@/features/mail/jobs/jobStore')
const { gmailAuth } = require('@/lib/mail/gmailAuth')
const { openMail } = require('@/lib/mail/mailbox')
const { useTaskStore } = require('@/lib/store/taskStore')
const { getDeviceDataKeys } = require('@/lib/backup/device-data')
const { collectBackupPayload } = require('@/lib/backup/collector')
const { offsetDay, todayISO } = require('@/lib/utils/helpers')

const account = {id:'private-identity',email:'tester@example.test'}, other = {id:'another-identity', email:'second@example.test'}
const row = (id,threadId,date,changes={}) => ({ id,threadId,date,sent:true,decision:'track',reason:'sent-application',stage:'applied',company:'Maple Press',role:'Copy Editor',reference:'',...changes })
const receipt = {sent:false,reason:'receipt',stage:'acknowledged'}
const empty = () => ({version:1,generation:'test-generation',enabled:true,rows:[],edits:[],historyId:null,lastSync:null})
const hand = (rows,edits=[]) => { const b = {...empty(),edits}; return {...b,rows:mergeJobRows(b,rows,[])} }

test('application is the unit: Gmail thread, cross-thread ATS receipt, timeline, latest reply; no status regression', () => {
  const rows = [row('a','sent',10),row('b','ats',20,receipt),row('c','ats',30,{sent:false,reason:'interview',stage:'interview'}),row('d','sent',40,receipt)]
  const [c,...rest] = jobCards(hand(rows.reverse()))
  assert.equal(rest.length,0); assert.deepEqual(c.threadKeys,['sent','ats']); assert.equal(c.stage,'interview'); assert.equal(c.appliedAt,10); assert.equal(c.lastReplyAt,40)
  assert.deepEqual(c.history.map(x=>x.stage),['applied','acknowledged','interview']); assert.equal(c.messageId,'d')
  assert.deepEqual(c.messages.map(m=>[m.id,m.threadId]),[['d','sent'],['c','ats'],['b','ats'],['a','sent']])
  const byRef = [row('a','s',10,{reference:'JR-123'}),row('b','r',20,{...receipt,company:'',reference:'JR-123'})]
  assert.equal(jobCards(hand(byRef)).length,1)
})
test('a definite invitation with unknown employment context is tentative until the conversation is verified', () => {
  const invite=row('new','same',2,{decision:'review',sent:false,role:'',company:'',stage:'interview',reason:'interview'})
  const [ambiguous]=jobCards(hand([invite]));assert.equal(ambiguous.review,true);assert.equal(ambiguous.stage,null);assert.deepEqual(ambiguous.history,[])
  const [known]=jobCards(hand([invite,row('sent','same',1)]));assert.equal(known.review,false);assert.equal(known.stage,'interview')
  const [confirmed]=jobCards(hand([invite],[{key:'same',decision:'track'}]));assert.equal(confirmed.stage,'interview')
})
test('different roles/refs, competing submissions, recruiter outreach and ambiguous receipts stay separate', () => {
  const count = (...rows) => jobCards(hand(rows)).length
  assert.equal(count(row('a','a',1),row('b','b',2,{...receipt,role:'Designer'})),2)
  assert.equal(count(row('a','a',1,{reference:'R1'}),row('b','b',2,{...receipt,reference:'R2'})),2)
  assert.equal(count(row('a','a',1),row('b','b',2),row('c','c',3,receipt)),3)
  assert.equal(count(row('a','a',1,receipt),row('b','b',2,receipt)),2)
  const cards = jobCards(hand([row('a','a',1),row('b','b',2,{decision:'review',reason:'recruiter',stage:null,sent:false})]))
  assert.equal(cards.length,2); assert.equal(cards[0].review,true); assert.equal(cards[0].appliedAt,null)
})
test('only tracked thread routing survives; snooped unrelated identifiers, deleted, and dismissed threads are excluded', () => {
  const ignore = {decision:'ignore',reason:null,stage:null,role:'',company:'',reference:'',sent:false}
  const b = hand([row('a','s',1),row('reply','s',2,ignore),row('private-unrelated','other',3,ignore)])
  assert.deepEqual(b.rows.map(r=>r.id),['a','reply']); assert.equal(jobCards(b)[0].lastReplyAt,2)
  assert.equal(mergeJobRows(b,[],['a']).length,0)
  b.edits=[{key:'s',decision:'dismiss'}]; assert.deepEqual(mergeJobRows(b,[row('later','s',5,receipt)],[]),[])
})

function fixture(t) {
  localStorage.clear(); let active=account, lease=new AbortController()
  const same = a=>a.id===active.id && a.email===active.email
  t.mock.method(gmailAuth,'credential',a=>{ if (!same(a)) throw Error('Wrong mailbox'); return 'secret-fixture-bearer' })
  t.mock.method(gmailAuth,'signalFor',a=>{ if (!same(a)) throw Error('Wrong mailbox'); return lease.signal })
  t.mock.method(gmailAuth,'snapshot',()=>({active,accounts:[{account},{account:other}]}))
  return {switchTo(a){lease.abort();lease=new AbortController();active=a}}
}
function pause() { let finish; return {promise:new Promise(r=>finish=r),release:()=>finish()} }
test('sync is explicit and atomic: late corrections survive; stale or erased generations cannot write or cross accounts', async t => {
  const auth = fixture(t), transport = require('@/lib/mail/jobSync'), signal = new AbortController().signal, run = () => syncJobs(account,signal,()=>{})
  let delta = {historyId:'9007199254740993',rows:[row('a','s',1),row('b','t',2,{role:'Designer'})],removed:[]}, gate, started
  const net = t.mock.method(transport,'collectJobChanges',async()=>{ started?.release(); if(gate) await gate.promise; return delta })
  await assert.rejects(run(),/not enabled/); assert.equal(net.mock.callCount(),0)
  enableJobs(account); const synced=await run(); const [designer,editor]=jobCards(synced)
  gate=pause();started=pause(); const update=run(); await started.promise
  editJob(account,designer,{decision:'dismiss'}); editJob(account,editor,{company:'My chosen name',stage:'offer'})
  delta={...delta,historyId:'9007199254741024',rows:[row('a','s',1),row('interview','s',4,{...receipt,stage:'interview',reason:'interview'}),row('again','t',5,receipt)]}
  gate.release(); const [remaining,...others]=jobCards(await update)
  assert.equal(remaining.stage,'offer');assert.equal(remaining.company,'My chosen name');assert.equal(others.length,0)
  const raw=localStorage.getItem(jobStorageKey(account)); gate=pause();started=pause(); const late=run();await started.promise
  auth.switchTo(other);assert.equal(readJobs(other),null);assert.throws(()=>readJobs(account));auth.switchTo(account);gate.release()
  await assert.rejects(late,{name:'AbortError'});assert.equal(localStorage.getItem(jobStorageKey(account)),raw)
  gate=pause();started=pause();const erased=run();await started.promise;eraseJobs(account);enableJobs(account);gate.release()
  await assert.rejects(erased,/changed/);assert.equal(readJobs(account).historyId,null);assert.equal(readJobs(account).rows.length,0)
})
test('manual tracking is local, does not consent to sync, omits raw mail from storage and all tracker data from portable backup', async t => {
  fixture(t);await useTaskStore.persist.rehydrate()
  const body='PRIVATE CV OR PERSONAL TEXT'; const net=t.mock.method(globalThis,'fetch',()=>Response.json({id:'letter-private',threadId:'thread-private',internalDate:'10000',labelIds:['SENT'],payload:{mimeType:'text/plain',headers:[{name:'Subject',value:'private subject'},{name:'To',value:'hiring@example.test'}],body:{size:body.length,data:Buffer.from(body).toString('base64url')}}}))
  const mail=await openMail(account,'letter-private'), input={role:'Copy Editor',company:'Manual company',stage:'applied'}
  assert.throws(()=>trackJobMail(account,{...mail},input));const book=trackJobMail(account,mail,input);assert.equal(book.enabled,false);assert.equal(book.lastSync,null)
  const card=jobCards(book)[0];assert.equal(card.reason,'manual');const raw=localStorage.getItem(jobStorageKey(account))
  for(const term of [mail.body,mail.subject,mail.to,account.email,'secret-fixture-bearer']) assert.ok(!raw.includes(term))
  assert.ok(getDeviceDataKeys(localStorage).includes(jobStorageKey(account)))
  const taskId=remindJob(account,card,'Follow up',false,false);assert.equal(remindJob(account,card,'Follow up again',false,false),taskId)
  const [task,...rest]=useTaskStore.getState().tasks;assert.equal(rest.length,0);assert.equal(task.dueDate,offsetDay(todayISO(),5));assert.equal(task.mailFollowUp.lane,'waiting');assert.equal(task.mailFollowUp.source,undefined)
  assert.equal(task.reminders.length,1);assert.equal(new Date(task.reminders[0].remindAt).getHours(),9)
  assert.equal(remindJob(account,card,'Follow up',true,false),taskId);assert.equal(useTaskStore.getState().tasks[0].mailFollowUp.source.messageId,mail.id)
  const portable=JSON.stringify(collectBackupPayload());for(const term of [mail.id,mail.threadId,account.email,account.id,input.company,mail.body]) assert.ok(!portable.includes(term))
  eraseJobs(account);assert.equal(readJobs(account),null);assert.equal(useTaskStore.getState().tasks[0].id,taskId);assert.equal(net.mock.callCount(),1)
})
test('corrupt local ledger is preserved; a failed scan never updates the last successful cursor or timestamps', async t => {
  fixture(t);const key=jobStorageKey(account),signal=new AbortController().signal
  localStorage.setItem(key,'{invalid');assert.throws(()=>enableJobs(account),/untouched/);assert.equal(localStorage.getItem(key),'{invalid')
  eraseJobs(account);enableJobs(account);const raw=localStorage.getItem(key)
  t.mock.method(require('@/lib/mail/jobSync'),'collectJobChanges',async()=>{throw Error('Gmail unavailable')})
  await assert.rejects(syncJobs(account,signal,()=>{}),/unavailable/);assert.equal(localStorage.getItem(key),raw)
})
