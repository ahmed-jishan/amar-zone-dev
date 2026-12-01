const { test } = require('node:test')
const assert = require('node:assert/strict')
const { gmailAuth } = require('@/lib/mail/gmailAuth')
const { GmailRequestError, GmailResponseTooLarge } = require('@/lib/mail/gmailRequest')
const { openMail, isCurrentMailDetail } = require('@/lib/mail/mailbox')
const { InvalidReplyThread } = require('@/lib/mail/replyMetadata')
const { waitingMailSource } = require('@/features/mail/followUp')
const { findNewReplies, checkWaitingReplies, currentReplyTask, reviewReply, enableReplyChecks, forgetReplyChecks, replyPreferenceKey } = require('@/features/mail/replies/replyTracker')
const { collectBackupPayload } = require('@/lib/backup/collector')
const { getDeviceDataKeys } = require('@/lib/backup/device-data')
const { useTaskStore } = require('@/lib/store/taskStore')

const account = { id:'reply-account-A', email:'first@example.test' }, other = { id:'reply-account-B', email:'second@example.test' }
const source = (threadId = 'linked-private-thread', owner = account.id) => ({accountId:owner,threadId,messageId:'private-anchor'})
const row = (id,date,kind='reply') => ({id,date,kind})
const reply = row('private-reply',300), newest = row('private-next-reply',400)
const anchor = row('private-anchor',200,'sent')
const planned = { dueDate:'2099-12-17', reminders:[{id:'local-alarm',remindAt:'2099-12-17T08:00:00.000Z',triggered:false}] }

test('modeled replies start after a linked mail and any newer Sent mail, not an older unread message or a newer bot', () => {
  const ignored = row('newest-auto',600,'ignored'), old = row('older-than-anchor',100), sentAgain = row('later-sent',350,'sent')
  assert.deepEqual(findNewReplies([ignored,old,anchor,reply,newest],source()),{message:{id:newest.id,date:newest.date},count:2})
  assert.deepEqual(findNewReplies([reply,anchor,ignored,sentAgain,newest],source()),{message:{id:newest.id,date:newest.date},count:1})
  assert.equal(findNewReplies([anchor,old,ignored,sentAgain,reply],source()),null)
  assert.equal(findNewReplies([old,reply,ignored,sentAgain],source()),undefined)
  assert.equal(findNewReplies([anchor,reply],{...source(),messageId:reply.id}),null,'a linked received message can be the starting point')
})

test('review checkpoints survive reordered mail and a deleted reviewed message, without swallowing a later reply at the same time', () => {
  const another = row('simultaneous',reply.date)
  const reviewed = {...source(),reviewedReply:{id:reply.id,date:reply.date}}
  assert.deepEqual(findNewReplies([anchor,reply,another],reviewed),{message:{id:another.id,date:another.date},count:1})
  assert.equal(findNewReplies([another,anchor,reply],reviewed),null)
  assert.deepEqual(findNewReplies([newest,anchor,another],reviewed),{message:{id:newest.id,date:newest.date},count:1})
})

async function fixture(t) {
  localStorage.clear(); await useTaskStore.persist.rehydrate()
  let lease = new AbortController(), active = account
  const same = a => a.id===active.id && a.email===active.email
  t.mock.method(gmailAuth,'credential',a=>{ if (!same(a)) throw Error('Wrong mailbox'); return 'fixture-only' })
  t.mock.method(gmailAuth,'signalFor',a=>{ if (!same(a)) throw Error('Wrong mailbox'); return lease.signal })
  return { switchTo(next) { lease.abort(); lease=new AbortController(); active=next } }
}
function add(fields={}, follow={lane:'waiting',source:source(),reminderId:'local-alarm'}) {
  const id = useTaskStore.getState().addTask({ ...planned, recurring:'none',title:'Check the quotation',priority:'medium',category:'work',completed:false,status:'inbox',mailFollowUp:follow,...fields })
  return id
}
const task = id => useTaskStore.getState().tasks.find(t=>t.id===id)
const bytes = () => localStorage.getItem('selfsync-tasks')
const scan = (a = account, signal = new AbortController().signal) => checkWaitingReplies(a,useTaskStore.getState().tasks,signal)
const stub = (t, fn) => t.mock.method(require('@/lib/mail/replyMetadata'),'readReplyThread',fn)

test('checks only eligible linked waiting tasks in the verified mailbox, deduplicates threads and reports unavailable sources without writes', async t => {
  await fixture(t)
  const first=add(), duplicate=add(), missing=add({}, {lane:'waiting',source:source('missing')})
  const absent=add({}, {lane:'waiting',source:source('no-anchor')}), large=add({}, {lane:'waiting',source:source('too-large')})
  const malformed=add({}, {lane:'waiting',source:source('bad-thread')})
  const decoys=[add({ completed:true },{lane:'waiting',source:source('completed')}), add({status:'archived'},{lane:'waiting',source:source('archived')}),
    add({}, {lane:'reply',source:source('reply-lane')}),add({}, {lane:'waiting'}),add({}, {lane:'waiting',source:source('')})]
  const beta=add({}, {lane:'waiting',source:source('beta',other.id)}), start=bytes(), read=stub(t,async (a,id)=>{
    assert.equal(a,account)
    if (id==='missing') throw new GmailRequestError('gone',404,false)
    if (id==='no-anchor') return [reply]
    if (id==='too-large') throw new GmailResponseTooLarge('too much')
    if (id==='bad-thread') throw new InvalidReplyThread('malformed')
    return [anchor,reply]
  })
  assert.ok(decoys.every(id=>!waitingMailSource(task(id)))); assert.equal(waitingMailSource(task(beta),account.id),undefined)
  await assert.rejects(scan(),/off/); assert.equal(read.mock.callCount(),0); assert.equal(localStorage.getItem(replyPreferenceKey(other)),null)
  enableReplyChecks(account)
  const result=await scan()
  assert.deepEqual(read.mock.calls.map(c=>c.arguments[1]).sort(),['bad-thread','linked-private-thread','missing','no-anchor','too-large'])
  assert.deepEqual(result.matches.map(x=>x.taskId).sort(),[first,duplicate].sort())
  assert.deepEqual(result.unavailable.map(x=>x.taskId).sort(),[absent,missing,large,malformed].sort()); assert.equal(bytes(),start)
})

test('Keep waiting, My reply is due and Finish are explicit; reminders survive, checkpoint is local, & duplicate decisions are rejected', async t => {
  await fixture(t); enableReplyChecks(account)
  const id=add(), dependency=add({title:'Prerequisite'},undefined), done=add({}, {lane:'waiting',source:source('done-thread'),reminderId:'local-alarm'})
  useTaskStore.getState().updateTask(dependency,{mailFollowUp:undefined})
  useTaskStore.getState().updateTask(done,{ dependencies:[{taskId:dependency,type:'requires'}] })
  let messages=[anchor,reply]
  stub(t,async()=>messages)
  const result=await scan(), first=result.matches.find(x=>x.taskId===id), finish=result.matches.find(x=>x.taskId===done)
  assert.throws(()=>reviewReply(account,finish,'done',false),/required task/); assert.equal(task(done).completed,false)
  reviewReply(account,first,'wait',false)
  assert.deepEqual(task(id).reminders,planned.reminders); assert.equal(task(id).dueDate,planned.dueDate); assert.equal(task(id).mailFollowUp.lane,'waiting')
  assert.deepEqual(task(id).mailFollowUp.source.reviewedReply,{id:reply.id,date:reply.date}); assert.throws(()=>reviewReply(account,first,'reply',false),/changed/)
  await useTaskStore.persist.rehydrate(); assert.ok(!(await scan()).matches.some(x=>x.taskId===id))
  messages=[...messages,newest]
  const second=(await scan()).matches.find(x=>x.taskId===id)
  reviewReply(account,second,'reply',false)
  assert.deepEqual(task(id).reminders,planned.reminders); assert.equal(task(id).dueDate,planned.dueDate); assert.equal(task(id).mailFollowUp.lane,'reply')
  useTaskStore.getState().updateTask(dependency,{completed:true}); reviewReply(account,finish,'done',false)
  assert.equal(task(done).completed,true); assert.deepEqual(task(done).reminders,planned.reminders)
  assert.deepEqual((await scan()).matches,[])
  const backup=JSON.stringify(collectBackupPayload())
  assert.ok([reply.id,newest.id,account.id,source().threadId,'reviewedReply'].every(s=>!backup.includes(s)))
  assert.ok(getDeviceDataKeys(localStorage).includes(replyPreferenceKey(account)))
  forgetReplyChecks(account); assert.equal(localStorage.getItem(replyPreferenceKey(account)),null); assert.equal(task(id).mailFollowUp.lane,'reply')
})

test('task edits, revoked opt-in, and A to B to A prevent decisions or late cross-account results', async t => {
  const auth=await fixture(t);enableReplyChecks(account);const id=add();const read=stub(t,async()=>[anchor,reply])
  const pending=(await scan()).matches[0], start=bytes()
  auth.switchTo(other); assert.throws(()=>currentReplyTask(account,pending,false)); auth.switchTo(account)
  assert.throws(()=>reviewReply(account,pending,'wait',false),/changed/);assert.equal(bytes(),start)
  const fresh=(await scan()).matches[0]; useTaskStore.getState().updateTask(id,{mailFollowUp:{lane:'waiting',source:source('different')}})
  assert.throws(()=>currentReplyTask(account,fresh,false),/changed/)

  let begin, release
  const started=new Promise(r=>begin=r), final=new Promise(r=>release=r)
  read.mock.mockImplementation(async()=>{begin();return final})
  const attempt=scan(); await started; auth.switchTo(other); auth.switchTo(account); release([anchor,reply]);
  await assert.rejects(attempt,{name:'AbortError'})
  let beginRevoked, releaseRevoked
  const startedRevoked=new Promise(r=>beginRevoked=r), finalRevoked=new Promise(r=>releaseRevoked=r)
  read.mock.mockImplementation(async()=>{beginRevoked();return finalRevoked})
  const revoked=scan(); await startedRevoked; forgetReplyChecks(account); releaseRevoked([anchor,reply]);
  await assert.rejects(revoked,{name:'AbortError'}); assert.equal(task(id).mailFollowUp.source.threadId,'different')
})

test('a failed check cannot publish partial successes or continue extra batches', async t => {
  await fixture(t); enableReplyChecks(account)
  for (let i=0;i<5;i++) add({}, {lane:'waiting', source:source(`thread-${i}`)})
  const read=stub(t,async (_a,id,signal)=>{
    if (id==='thread-0') throw new GmailRequestError('rate limited',429,false)
    return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}))
  })
  const start=bytes();await assert.rejects(scan(),{status:429});assert.equal(bytes(),start)
  assert.equal(read.mock.callCount(),4); assert.ok(read.mock.calls.every(c=>c.arguments[2].aborted))
})

test('opening a detected reply checks the requested thread before rendering or fetching a body attachment', async t => {
  await fixture(t)
  let threadId='wrong-thread',labelIds=[]
  const fetch=t.mock.method(globalThis,'fetch',async url=>{
    assert.match(url,/\/messages\/private-reply\?/)
    return Response.json({id:reply.id,threadId,labelIds,payload:{mimeType:'text/plain',body:{attachmentId:'private-text',size:4}}})
  })
  const options={expectedThread:source().threadId}
  await assert.rejects(openMail(account,reply.id,options),{status:404});assert.equal(fetch.mock.callCount(),1)
  threadId=options.expectedThread;labelIds=['TRASH'];await assert.rejects(openMail(account,reply.id,options),{status:404});assert.equal(fetch.mock.callCount(),2)
  fetch.mock.mockImplementation(async()=>Response.json({id:reply.id,threadId,labelIds:[],payload:{mimeType:'text/plain',body:{data:'VGV4dA',size:4}}}))
  const detail=await openMail(account,reply.id,options);assert.equal(detail.body,'Text');assert.equal(isCurrentMailDetail(account,detail),true)
})
