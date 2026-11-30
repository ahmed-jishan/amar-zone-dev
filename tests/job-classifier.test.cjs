const { test } = require('node:test')
const assert = require('node:assert/strict')
const { classifyJobMail } = require('@/features/mail/jobs/classify')

const me = 'aster@example.test', employer = 'Canopy Hiring <hiring@canopypress.example.test>'
const incoming = (subject, snippet = '', extra = {}) => ({ from: employer, to: `Aster <${me}>`, labelIds: ['INBOX'], subject, snippet, ...extra })
const outgoing = (subject, snippet = '', extra = {}) => incoming(subject, snippet, { from: me, to: employer, labelIds: ['SENT'], ...extra })
const classify = (row, body) => classifyJobMail(row, me, body)
const signal = (decision, stage, reason, fields) => ({ decision, stage, reason, company: '', role: '', reference: '', ...fields })
const ignored = signal('ignore', null, null)
const tracked = (stage, reason, fields) => signal('track', stage, reason, fields)
const review = (reason, fields) => signal('review', null, reason, fields)
const canopy = { role: 'Software Engineer', company: 'Canopy Press' }

test('sent: a named role and an actual application suffice; no attachment, known employer address, or sent-folder view needed', () => {
  for (const [row, fields] of [
    [outgoing('Application for Software Engineer at Canopy Press'), canopy],
    [outgoing('Hello Mae', 'I am writing to apply for the Lighting Designer role at Open Lantern.', { to: 'Mae <mae@example.test>' }), { role: 'Lighting Designer', company: 'Open Lantern' }],
    [outgoing('Application for the position of Lab Steward', 'Thank you for your consideration.', { from: 'Aster <ASTER@EXAMPLE.TEST>', labelIds: [] }), { role: 'Lab Steward' }],
    [outgoing('Materials', 'Please find attached my résumé for the Community Coordinator position.', { from: 'Aster <work-alias@example.test>' }), { role: 'Community Coordinator' }],
    [outgoing('Application for Loan Officer at Elm Bank'), { role: 'Loan Officer', company: 'Elm Bank' }],
    [outgoing('Application: Software Engineer at Canopy Press', 'Job ID: 6732'), { ...canopy, reference: '6732' }],
    [outgoing('গ্রাফিক ডিজাইনার পদের জন্য আবেদন'), { role: 'গ্রাফিক ডিজাইনার' }],
    [outgoing('আবেদনপত্র', 'আমি আপনাদের প্রতিষ্ঠানে সহকারী হিসাবরক্ষক পদে আবেদন করছি।'), { role: 'সহকারী হিসাবরক্ষক' }],
    [outgoing('আবেদন', 'চাকরির বিজ্ঞপ্তি দেখে আমি ডাটা এন্ট্রি অপারেটর পদের জন্য আবেদন করছি।'), { role: 'ডাটা এন্ট্রি অপারেটর' }],
    [outgoing('আবেদন', 'আমি অর্কিড লিমিটেডে হিসাবরক্ষক পদে আবেদন করছি।'), { role: 'হিসাবরক্ষক' }],
  ]) assert.deepEqual(classify(row), tracked('applied', 'sent-application', fields), row.subject)
})

test('portal confirmations stand alone; explicit fields survive, but neither an ATS domain nor a display name becomes the company', () => {
  for (const [row, fields] of [
    [incoming('Application received: Software Engineer at Canopy Press', 'Job ID: JR-409.'), { ...canopy, reference: 'JR-409' }],
    [incoming('Your application', 'We have received your online application.', { from: 'Canopy Press via portal <no-reply@boards.greenhouse.io>' }), {}],
    [incoming('Application confirmation', 'Thank you for applying to Laurel Press! Application reference: LP-928.'), { company: 'Laurel Press', reference: 'LP-928' }],
    [incoming('Your application to Canopy Press for Product Manager has been received'), { company: 'Canopy Press', role: 'Product Manager' }],
    [incoming('Your submission', 'Thank you for submitting your application for the Program Officer role at Blue Field. Requisition #A9-10.'), { company: 'Blue Field', role: 'Program Officer', reference: 'A9-10' }],
    [incoming('Thanks for applying!', 'We received your application. You can also set up a weekly job alert.'), {}],
    [incoming('Application confirmation', 'Thank you for applying to the Software Engineer role at Canopy Press.'), canopy],
    [incoming('Application confirmation', 'Thank you for applying to join the team.'), {}],
    [incoming('আবেদনপত্র', 'আপনার আবেদনপত্রটি সফলভাবে জমা হয়েছে। পদ: ডেটা বিশ্লেষক; প্রতিষ্ঠান: নীল আলো; আবেদন নম্বর: ১২৩৪'), { role: 'ডেটা বিশ্লেষক', company: 'নীল আলো', reference: '১২৩৪' }],
  ]) assert.deepEqual(classify(row), tracked('acknowledged', 'receipt', fields), row.subject)
})

test('actual interview arrangements, employment offers, and final negative decisions advance to their own stages', () => {
  for (const [subject, snippet, stage, reason] of [
    ['Next steps', 'We would like to invite you to interview for the Software Engineer role at Canopy Press.', 'interview', 'interview'],
    ['Re: Your application', 'Please share your availability for a technical interview.', 'interview', 'interview'],
    ['Interview request', 'We would like to schedule an interview with you next Tuesday.', 'interview', 'interview'],
    ['Next steps', 'Your interview has been confirmed for Thursday at 11.', 'interview', 'interview'],
    ['Schedule', 'Your interview is on Friday.', 'interview', 'interview'],
    ['Next steps', 'Could you share your availability for a phone interview?', 'interview', 'interview'],
    ['Schedule', 'Your interview is on December 12.', 'interview', 'interview'],
    ['পরবর্তী ধাপ', 'শুক্রবার আপনার ইন্টারভিউ।', 'interview', 'interview'],
    ['পরবর্তী ধাপ', '১২ ডিসেম্বর আপনার সাক্ষাৎকার অনুষ্ঠিত হবে।', 'interview', 'interview'],
    ['পরবর্তী ধাপ', 'আপনাকে ইন্টারভিউয়ের জন্য আমন্ত্রণ জানাচ্ছি।', 'interview', 'interview'],
    ['পরবর্তী ধাপ', 'আপনাকে সাক্ষাৎকারের জন্য আমন্ত্রণ জানাচ্ছি।', 'interview', 'interview'],
    ['Your application', 'We are delighted to extend an offer of employment.', 'offer', 'offer'],
    ['Good news', 'We are pleased to offer you the Senior Editor position at Canopy Press.', 'offer', 'offer'],
    ['নিয়োগপত্র', 'আপনার নিয়োগপত্র সংযুক্ত করা হলো।', 'offer', 'offer'],
    ['Your application', 'Thank you for applying. Unfortunately, we will not be moving forward with your application.', 'rejected', 'rejection'],
    ['Update on your candidacy', 'After careful review, we have decided to move forward with another candidate.', 'rejected', 'rejection'],
    ['Application update', 'We regret to inform you that you have not been selected for this position.', 'rejected', 'rejection'],
    ['আপনার আবেদন', 'দুঃখিত, আপনাকে এই পদের জন্য নির্বাচিত করা হয়নি।', 'rejected', 'rejection'],
  ]) {
    const result = classify(incoming(subject, snippet))
    assert.deepEqual([result.decision, result.stage, result.reason], ['track', stage, reason], snippet)
  }
})

test('conditional next steps do not promote a receipt, and an uncertain mention never sets a stage', () => {
  for (const snippet of [
    'We have received your application. If shortlisted we will schedule an interview.',
    'We have received your application, if shortlisted we will schedule an interview.',
    'Thank you for applying. Should you be selected, we will invite you to an interview.',
    'Thank you for your application. If successful, your offer letter will follow.',
    'আপনার আবেদন পেয়েছি। নির্বাচিত হলে আপনাকে সাক্ষাৎকারের জন্য আমন্ত্রণ জানানো হবে।',
    'আপনার আবেদন পেয়েছি, শর্টলিস্ট হলে ইন্টারভিউয়ের জন্য ডাকব।',
  ]) assert.deepEqual(classify(incoming('Application update', snippet)), tracked('acknowledged', 'receipt'), snippet)
  for (const snippet of ['If shortlisted we will schedule an interview.', 'Would you still be interested in an interview?',
    'Your application is still under consideration.', 'Unfortunately, the team needs more time to review your application.',
    'If your application is received, we will send a receipt.', 'An offer letter may follow after the interview.',
    'Is your interview on Friday?', 'We have not yet decided to move forward with other candidates.',
    'নির্বাচিত হলে আপনার সাক্ষাৎকারের সময় নির্ধারিত হবে।', 'শর্টলিস্ট হলে ইন্টারভিউয়ের জন্য ডাকব।']) {
    assert.deepEqual(classify(incoming('Your application', snippet)), review('possible'), snippet)
  }
  assert.equal(classify(incoming('Next steps', 'If you need help, contact the hiring team. Your interview is scheduled for Monday.')).stage, 'interview')
  assert.deepEqual(classify(incoming('Interview invitation', 'Your interview has been cancelled.')), review('possible'))
  assert.deepEqual(classify(incoming('Job offer', 'Your offer has been withdrawn.')), review('possible'))
})

test('cold recruiter outreach needs review and is neither a sent application nor an offer', () => {
  for (const [subject, snippet, from] of [
    ['A quick introduction', 'I came across your profile and would love to discuss an opening on our team.', 'Mae <mae@example.test>'],
    ['Career opportunity', 'I am recruiting for a new role. Would you be interested in a conversation?', employer],
    ['A quick note', 'We are hiring for two positions. I thought you might be a great fit.', employer],
    ['পরিচয়', 'আপনার প্রোফাইল দেখেছি। আমাদের প্রতিষ্ঠানে একটি পদের জন্য প্রার্থী খুঁজছি।', employer],
  ]) assert.deepEqual(classify(incoming(subject, snippet, { from })), review('recruiter'), snippet)
})

test('a definite status from a named sender with no employment context is tentative, for an already-confirmed thread only', () => {
  const unknown = { from: 'Private Sender <a.person@example.test>' }
  for (const [snippet, stage, reason] of [
    ['Your application was received.', 'acknowledged', 'receipt'], ['Your interview is on Friday.', 'interview', 'interview'],
    ['শুক্রবার আপনার ইন্টারভিউ।', 'interview', 'interview'], ['Your offer letter is ready.', 'offer', 'offer'],
    ['We will not be moving forward with your application.', 'rejected', 'rejection'],
  ]) assert.deepEqual(classify(incoming('Re: Checking in', snippet, unknown)), signal('review', stage, reason), snippet)
  assert.deepEqual(classify(incoming('Re: Checking in', 'If shortlisted, your interview is on Friday.', unknown)), ignored)
})

test('job alerts, bills, non-employment applications and ordinary conversations are ignored even if sent by HR', () => {
  for (const [subject, snippet] of [
    ['Daily job alert: 8 new matches', 'We invite you to interview for the Analyst role.'],
    ['New jobs matching your search', 'Software Engineer at Canopy Press. Apply now.'],
    ['চাকরির খবর', 'আপনার প্রোফাইলের সঙ্গে মিলে এমন ১০টি পদ।'],
    ['Invoice for career coaching', 'Thank you for your application. Your invoice is attached.'],
    ['Your loan application', 'We received your application.'],
    ['Application received', 'Thank you for applying for a scholarship.'],
    ['Interview invitation', 'Your visa interview is scheduled for Friday.'],
    ['আপনার ভর্তির আবেদন', 'আপনার আবেদনপত্র পেয়েছি।'],
    ['Do you have ten minutes?', 'I saw your profile. Let’s catch up about the family.'],
    ['Schedule', 'Could we get coffee after work?'],
    ['A special offer just for you', 'An exclusive 25% discount for our members.'],
    ['Our anniversary', 'We are delighted to extend an offer of 50% off our courses.'],
  ]) assert.deepEqual(classify(incoming(subject, snippet)), ignored, subject)
  assert.deepEqual(classify(incoming('Hello', 'I am applying for the Designer role at Canopy Press.', { from: 'another-applicant@example.test' })), ignored)
  assert.deepEqual(classify(outgoing('Application for Designer at Canopy Press', 'We have received your application for the Designer position.')), ignored)
  assert.deepEqual(classify(outgoing('Question', 'Please give me feedback on my application for the Designer role.')), ignored)
  assert.deepEqual(classify(outgoing('Application materials', 'Please find attached my CV.')), review('possible'))
  assert.deepEqual(classify(outgoing('Application for an exciting new role', 'I would like to apply for the advertised position.')), review('possible'))
})

test('direction, Gmail system labels, reply subjects and forwarded/quoted content never manufacture a new event', () => {
  const application = 'Application for Software Engineer at Canopy Press'
  for (const row of [
    outgoing(application, '', { to: `Aster <${me}>` }), outgoing(application, '', { to: '' }),
    incoming('Application received', '', { to: `"${me}" <other@example.test>` }), incoming('Application received', '', { from: '' }),
    ...['DRAFT', 'SPAM', 'TRASH'].map(label => outgoing(application, '', { labelIds: ['SENT', label] })),
    outgoing(`Re: ${application}`, 'Thanks, Tuesday works.'),
    outgoing(`Re: Fwd: ${application}`, 'I am applying for the Designer role at Canopy Press.'),
    incoming('Fwd: Your employment offer', 'Your offer letter is attached.'),
    incoming('Re: Interview invitation', 'Thanks. On Tue, May 12, 2026 at 10:00 AM, Mae <mae@example.test> wrote: Your interview is scheduled for Monday.'),
    incoming('FYI', 'See below. ---------- Forwarded message --------- We received your application.'),
    incoming('FYI', 'Old message:\nFrom: Mae\nSent: Thursday\nSubject: Your offer letter'),
    incoming('Re: Application received', 'Thanks.\n&gt; We received your application.\n&gt; Company: Another Firm'),
  ]) assert.deepEqual(classify(row), ignored, row.subject)
  assert.deepEqual(classify(incoming('Your application was received', '', { to: '' })), review('possible'))
  assert.deepEqual(classify(incoming(`Re: ${application}`, 'We have decided to proceed with another candidate.')), tracked('rejected', 'rejection', canopy))
})

test('consumer Gmail aliases identify the recipient; plus tags and dots do not identify a person across other providers', () => {
  const gmail = 'aster.mail@gmail.com', subject = 'Application received: Software Engineer at Canopy Press'
  for (const to of ['Aster <aster.mail+jobs@gmail.com>', 'astermail+careers@googlemail.com', 'Other <b@example.test>, "Mail, Aster" <ast.ermail@gmail.com>']) {
    assert.deepEqual(classifyJobMail(incoming(subject, '', { to }), gmail), tracked('acknowledged', 'receipt', canopy), to)
  }
  for (const to of ['aster.mail+jobs@gmail.com.example.test', 'aster.mail@googlemail.com.other.test', 'aster.mailbox@gmail.com']) {
    assert.deepEqual(classifyJobMail(incoming(subject, '', { to }), gmail), ignored, to)
  }
  assert.deepEqual(classify(incoming(subject, '', { to: 'aster+jobs@example.test' })), ignored)
  assert.deepEqual(classifyJobMail(outgoing('Application for Software Engineer at Canopy Press', '', { from: gmail, to: 'astermail+copy@googlemail.com' }), gmail), ignored)
})

test('only the selected authored body can supplement metadata; neither unbounded prose, addresses nor signatures become output', () => {
  const row = incoming('Following up', 'Routine private preview', { from: 'Secret Person <private-owner@example.test>' })
  assert.deepEqual(classify(row), ignored)
  const body = 'We have received your application for the Program Associate role at Elm House.\nApplication ID: EJ-745.\n-- \nPrivate Person <private-owner@example.test>\nCompany: Unrelated Signature'
  assert.deepEqual(classify(row, body), tracked('acknowledged', 'receipt', { role: 'Program Associate', company: 'Elm House', reference: 'EJ-745' }))
  assert.deepEqual(classify(incoming('Re: Status', 'Your offer letter is attached.'), 'Thank you.\n> Your offer letter is attached.'), ignored)
  assert.deepEqual(classify(incoming('Your application was received', 'Company: secret-owner@example.test; Role: https://private.example.test; Application ID: 7781@example.test')), tracked('acknowledged', 'receipt'))
  assert.deepEqual(classify(incoming('Application received', `Company: ${'x'.repeat(200)}; Order ID: 1234; Role: we would like to speak with you`)), tracked('acknowledged', 'receipt'))
  assert.deepEqual(classify(incoming('Application received', 'Contact no-reply@REQ-123.example.test. See https://private.example/REQ-256.')), tracked('acknowledged', 'receipt'))
})
