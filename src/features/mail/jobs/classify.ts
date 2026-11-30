import type { MailRow } from '@/lib/mail/mailbox'
import type { JobReason, JobSignal, JobStage } from './types'

type Headers = Pick<MailRow, 'from' | 'to' | 'subject' | 'snippet' | 'labelIds'>
type Fields = Pick<JobSignal, 'company' | 'role' | 'reference'>
const blank: Fields = { company: '', role: '', reference: '' }
const ignore = (): JobSignal => ({ ...blank, decision: 'ignore', stage: null, reason: null })

function plain(raw: string, limit: number) {
  return raw.slice(0, limit).normalize('NFC').replace(/\r\n?/g, '\n').replace(/&(?:nbsp|#160);/gi, ' ')
    .replace(/&(?:apos|#39|#x27);|[‘’]/gi, "'").replace(/&quot;/gi, '"').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&amp;/gi, '&').replace(/[\t\u00a0 ]+/g, ' ').trim()
}

function mailboxKey(email: string) {
  const address = email.trim().toLowerCase()
  // Consumer Gmail's dots, plus tags and googlemail.com are aliases. Other providers/Workspace domains need not agree.
  const gmail = /^([a-z\d]+(?:\.[a-z\d]+)*)(?:\+[^\s@]+)?@(?:gmail|googlemail)\.com$/.exec(address)
  return gmail ? `${gmail[1].replace(/\./g, '')}@gmail.com` : address
}

function mailboxes(header: string) {
  // A display name, including a quoted address, is not the mailbox. SENT also covers send-as aliases.
  return header.slice(0, 8192).replace(/"(?:[^"\\]|\\.)*"/g, '').split(/[,;]/).map(item => {
    const value = /<([^<>]+)>\s*$/.exec(item)?.[1] ?? item.trim()
    return /^[^\s<>@,;:"]+@[^\s<>@,;:"]+\.[^\s<>@,;:"]+$/u.test(value) ? mailboxKey(value) : ''
  }).filter(Boolean)
}

// Gmail snippets can flatten quote headers onto the same line. Do not let an old invitation or even
// a labelled company in a signature become evidence about the author of the current message.
const quoted = /(?:^|\s)(?:>\s*|on [^\n]{1,240}? wrote\s*:|(?:-+\s*)?(?:begin forwarded message|forwarded message|original message)\s*[:-]|from:\s+[^\n]{1,180}\s+(?:sent|date|to):|(?:লিখেছেন|ফরওয়ার্ড করা বার্তা)\s*:)|^\s*(?:from:\s*[^\n]+\n\s*(?:sent|date|to):|--\s*$)/im
const forward = /^(?:(?:re|উত্তর)\s*:\s*)*(?:fw|fwd|forwarded|ফরওয়ার্ড)\s*:/i
const reply = /^(?:(?:re|উত্তর)\s*:\s*)+/i

const bulk = /\b(?:jobs? alerts?|(?:daily|weekly|jobs?) digest|recommended jobs|jobs (?:for you|you may like|matching your)|new jobs? match|job recommendations|interview (?:tips|prep(?:aration)?|coaching)|mock interview|newsletter)\b|চাকরির (?:খবর|বিজ্ঞপ্তি|সার্কুলার|অ্যালার্ট)|আপনার জন্য (?:নতুন )?চাকরি/i
const unrelated = [
  /\b(?:loan|mortgage|credit card|visa|passport|rental|housing|insurance|scholarship|grant|membership|benefits?|admissions?|university|college|patent|permit) (?:application|interview|offer)\b/i,
  /\b(?:applying|application|apply) (?:for|to) (?:a |an |the |our |your )?(?:loan|mortgage|credit card|visa|apartment|scholarship|grant|membership|admission|university|college|course|permit)(?=$|[.,!?;:\s](?:\s|$)| (?:at|for|to|of|with|through|has|was|is|program)\b)/im,
  /\b(?:podcast|press|research study|media) interview\b|(?:ঋণ|ভিসা|বৃত্তি|ভর্তি|পাসপোর্ট|লাইসেন্স|সদস্যপদ)(?:র|ের|র জন্য|ের জন্য)? আবেদন/i,
]
const commerce = /\b(?:invoice|payment (?:receipt|confirmation)|purchase order|limited[ -]time offer|discount code|special offer)\b|চালান|পেমেন্ট রসিদ/i
const hiringWords = /\b(?:job application|job offer|offer of employment|employment offer|hiring (?:team|manager|process)|recruit(?:er|ment|ing)|careers? (?:site|page|portal)|candidacy|another candidate|other candidates?|shortlisted candidates?)\b|চাকরি|চাকুর|নিয়োগ|প্রার্থী|পদে(?:র|\s)|পদটির/i
const hiringAddress = /^(?:hr|hiring|jobs|careers|talent|recruit(?:ing|ment|er)?|workday)(?:[.+_-][^@]*)?@|@(?:[^@]+\.)?(?:greenhouse\.io|greenhouse-mail\.io|lever\.co|ashbyhq\.com|myworkday(?:jobs)?\.com|workable(?:mail)?\.com|icims\.com|smartrecruiters\.com|teamtailor\.com|bamboohr\.com|bdjobs\.com)$/i

const receipt = [
  /\b(?:thank you|thanks) for (?:applying|(?:submitting )?your (?:job |online )?application)\b|\b(?:we(?:'ve| have)?|our (?:hiring |recruiting )?team(?: has)?) (?:successfully )?received your (?:job |online )?application\b/i,
  /\bapplication\b.{0,90}?\b(?:(?:has been|was|is) (?:successfully )?(?:received|submitted|sent to|under review)|successfully submitted)\b|^(?:your |job )?application (?:received|submitted|confirmation)\b/i,
  /\byou(?:'ve| have)? successfully applied (?:to|for)\b/i,
  /(?:আপনার\s+)?আবেদন(?:পত্র)?(?:টি)?\s+(?:আমরা\s+)?(?:সফলভাবে\s+)?(?:পেয়েছি|পাওয়া গেছে|গৃহীত হয়েছে|গ্রহণ (?:করেছি|করা হয়েছে)|জমা হয়েছে)|আবেদন(?:ের জন্য| করার জন্য| করায়) ধন্যবাদ/,
]
const interview = [
  /\b(?:invite|inviting) you (?:to|for) (?:attend |schedule |join )?(?:an? |the |our )?(?:(?:first|second|technical|video|phone|virtual) )?interview\b|\byou(?:'re| are| have been) (?:invited|shortlisted) (?:to|for) (?:an? )?interview\b/i,
  /\b(?:your (?:\w+ )?interview (?:is|has been|was) (?:scheduled|confirmed)|(?:schedule|book|confirm) your (?:\w+ )?interview|(?:availability|time slots?) for (?:an?|your|the) (?:\w+ )?interview)\b/i,
  /^(?:your )?(?:interview (?:invitation|confirmation|scheduled)|invitation to interview)(?:$|\s*[:–—-]| (?:for|at|with|from)\b)/i,
  /\b(?:like to|let's|please) (?:schedule|arrange|book) (?:an?|your) (?:\w+ )?interview\b/i,
  /\byour (?:\w+ )?interview (?:is |will be )?(?:on |next |this )?(?:tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d{1,2}[/-]\d{1,2}|\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w* \d{1,2})\b/i,
  /(?:সাক্ষাৎকার(?:ের(?: জন্য)?|ে)|ইন্টারভিউ(?:য়ের(?: জন্য)?|র জন্য|তে)) (?:আপনাকে )?(?:আমন্ত্রণ|আমন্ত্রিত|আহ্বান|উপস্থিত (?:থাকুন|থাকার)|অংশগ্রহণ করুন|নির্বাচিত হয়েছেন)/,
  /(?:সাক্ষাৎকার|ইন্টারভিউ)(?:টি|(?:ের|য়ের|র) (?:সময়|তারিখ))? (?:নির্ধারিত|নিশ্চিত করা হয়েছে)/,
  /(?:শনি|রবি|সোম|মঙ্গল|বুধ|বৃহস্পতি|শুক্র)বার আপনার (?:সাক্ষাৎকার|ইন্টারভিউ)(?=\s|$)|আপনার (?:সাক্ষাৎকার|ইন্টারভিউ)(?:টি)? (?:আগামী )?(?:শনি|রবি|সোম|মঙ্গল|বুধ|বৃহস্পতি|শুক্র)বার/,
  /[\d০-৯]{1,2} (?:জানুয়ারি|ফেব্রুয়ারি|মার্চ|এপ্রিল|মে|জুন|জুলাই|আগস্ট|সেপ্টেম্বর|অক্টোবর|নভেম্বর|ডিসেম্বর) আপনার (?:সাক্ষাৎকার|ইন্টারভিউ)(?:\s|$)/,
]
const offer = [
  /\b(?:pleased|delighted|happy|excited|like) to (?:offer you (?:the |an? |our )?(?:position|role|job|post)\b|offer you .{1,64}?\b(?:role|position)\b|extend (?:to you )?(?:an? |this |our )?(?:job offer|offer of employment))\b/i,
  /\b(?:offer(?:ing)? you (?:employment|the (?:role|position) of)|(?:attached|enclosed) (?:is )?(?:your|our|the) offer letter|your (?:job |employment )?offer letter (?:is attached|is ready|is enclosed))\b|^(?:your |formal )?(?:job offer|employment offer|offer of employment|offer letter)(?:$|\s*[:–—-]| (?:for|from)\b)/i,
  /আপনাকে\s+.{0,60}?(?:পদে|চাকরির)\s+(?:নিয়োগের )?(?:প্রস্তাব (?:দিচ্ছি|দেওয়া)|অফার (?:করছি|দিচ্ছি))|^(?:আপনার )?(?:নিয়োগপত্র|চাকরির (?:অফার|প্রস্তাব))(?:$|\s*[:–—-])|আপনার (?:অফার লেটার|নিয়োগপত্র) (?:সংযুক্ত|পাঠানো)/,
]
const rejection = [
  /\b(?:not (?:be )?(?:moving|proceeding) (?:forward )?with your (?:application|candidacy)|(?:decided |able )?not to (?:move forward|proceed|continue) with your (?:application|candidacy)|(?:unable|not able) to (?:proceed|move forward) with your application)\b/i,
  /\b(?:decided|chosen|elected) to (?:move (?:forward|ahead)|proceed|continue) with (?:another|other) candidates?\b|\bwe(?:'re| are| will be) (?:moving (?:forward|ahead)|proceeding|continuing) with (?:another|other) candidates?\b/i,
  /\b(?:your application (?:was|has been|is) (?:unsuccessful|rejected|declined)|your application has not been successful|you (?:were not|have not been) (?:selected|shortlisted))\b/i,
  /\b(?:unable to|cannot|can't) (?:offer you (?:an? |the )?(?:position|role|job|interview)|invite you (?:to|for) an interview)\b/i,
  /আবেদন(?:পত্র)?(?:টি)?\s+(?:প্রত্যাখ্যাত|নাকচ|প্রত্যাখ্যান করা হয়েছে|গ্রহণ করা হয়নি|আর বিবেচনা করা হবে না)|(?:নির্বাচিত|মনোনীত|বিবেচিত) (?:করা )?হয়নি|অন্য প্রার্থীর? (?:সঙ্গে|সাথে) এগিয়ে (?:যাচ্ছি|যাওয়ার সিদ্ধান্ত)/,
]

// Evaluate actual events one sentence at a time: a portal receipt often describes several hypothetical later stages.
const hypothetical = [
  /\b(?:if|unless|should you|in (?:the )?event)\b.{0,110}\b(?:application|shortlist\w*|select\w*|qualify|match\w*|successful|progress\w*|proceed|interview|offer)\b/i,
  /\b(?:might|may|could potentially)\b.{0,60}\b(?:interview|offer|reject)\b|\b(?:interview|offer)\b.{0,50}\b(?:cancelled|canceled|withdrawn|rescinded)\b/i,
  /\bnot (?:yet )?decided to|যদি|(?:নির্বাচিত|মনোনীত|শর্টলিস্ট(?:েড)?|নির্ধারিত|উপযুক্ত) হলে|(?:সাক্ষাৎকার|ইন্টারভিউ).{0,40}(?:বাতিল|স্থগিত|নেই|হবে না)/i,
]
const cancelled = /\b(?:interview|offer) (?:is|was|has been) (?:cancell?ed|withdrawn|rescinded)\b|(?:সাক্ষাৎকার|ইন্টারভিউ)(?:টি)? (?:স্থগিত|বাতিল)/i
const sentIntent = /\b(?:i (?:am (?:writing to apply|applying)|would like to apply|wish to apply|hereby apply)|i'm (?:applying|writing to apply)|(?:accept|consider|submitting|submit) my application|(?:attached|enclosed) (?:is |are )?my (?:cv|r[eé]sum[eé]|cover letter))(?=\s|[.!?,;:]|$)|আবেদন(?:পত্র)?\s+(?:করছি|করলাম|করতে চাই|জমা দিচ্ছি|পেশ করছি)|জীবনবৃত্তান্ত (?:সংযুক্ত|পাঠাচ্ছি)/i
const sentSubject = /^(?:(?:job |my )?application\s*(?:for\b|[:\-–—])|.{1,70}\s+[-–—]\s+(?:job )?application$)|পদে(?:র (?:জন্য|বিপরীতে))? (?:চাকরির )?আবেদন/i
const notSubmission = /\b(?:your application|not (?:applying|an application)|withdraw(?:ing)? my application|review my draft|feedback on my application)\b|আপনার আবেদন|আবেদন করছি না/i
const outreach = [
  /\b(?:came across|found|saw|impressed (?:with|by)) your (?:profile|background|experience)\b|\b(?:recruiting for|(?:opportunity|opening|vacancy) (?:on|with) our team)\b/i,
  /\b(?:open to (?:new opportunities|a (?:new |career )?opportunity|discussing (?:a |an )?(?:role|opening|opportunity))|would you be interested|thought you (?:might|would) be a (?:good|great) fit)\b/i,
  /আপনার (?:প্রোফাইল|অভিজ্ঞতা).{0,40}(?:দেখেছি|পছন্দ|আগ্রহী)|পদের জন্য প্রার্থী খুঁজছি/,
]
const opening = /\b(?:role|recruiter|recruiting|opening|hiring|career|vacancy|opportunity|opportunities)\b|পদে|চাকরি|নিয়োগ/i
const possible = /\b(?:your (?:job )?application|my (?:job )?application|application (?:status|update)|interview|offer letter|job offer|not selected|shortlist(?:ed)?)\b|আপনার আবেদন|আমার আবেদন|সাক্ষাৎকার|ইন্টারভিউ|অফার লেটার|পরবর্তী ধাপ/i
const occupation = /\b(?:engineer|developer|designer|analyst|scientist|manager|officer|coordinator|director|lead|specialist|associate|assistant|executive|administrator|accountant|architect|technician|technologist|consultant|researcher|teacher|lecturer|nurse|intern|editor|writer|mechanic|operator|supervisor|representative|cashier|barista|chef|driver|guard|clerk)(?: (?:[ivx]+|\d+))?$/i

function name(value: string) {
  const v = value.trim()
  if (v.length < 2 || v.length > 72 || v.split(' ').length > 7 || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} '+#&/-]*$/u.test(v) || !/\p{L}/u.test(v)) return ''
  if (/\b(?:i|my|we|us|our|you|your|their|they|this|that|who|will|would|have|has|is|was|are|and then|please|thank|thanks|apply|applying|application|position|role|opportunity|vacancy|attached)\b/i.test(v)) return ''
  if (/^(?:company|employer|the team|team|home|work|job|(?:exciting |newly )?(?:new|open|advertised|available|vacant)|\d+\s*(?:am|pm))$|আমি|আপনার|আমাদের|আপনাদের|আবেদন|করছি|ধন্যবাদ|(?:^| )(?:এই|একটি|উক্ত)(?: |$)/i.test(v)) return ''
  return v
}

const refLabel = /(?:\b(?:application|job|req(?:uisition)?\.?)\s+(?:id|no\b\.?|number|ref(?:erence)?)|\breq(?:uisition)?\.?\s*(?=[:#\s])|\bapplication\s*(?=#)|(?:আবেদন|নিয়োগ|পদ)(?:ের)? (?:নম্বর|আইডি|রেফারেন্স))\s*[:#-]?\s*((?=[a-z\d০-৯_-]{0,39}[\d০-৯])[a-z\d০-৯][a-z\d০-৯_-]{0,39})(?=$|[\s,;)\]]|\.(?:\s|$))/i

function fieldsOf(subject: string, text: string): Fields {
  const fields = { ...blank }, source = `${subject}\n${text}`
  const ref = refLabel.exec(source)?.[1] || /(?:^|[\s[(])(REQ-\d{2,16})(?=$|[\s,;)\]]|\.(?:\s|$))/i.exec(source)?.[1] || ''
  fields.reference = ref
  // Read short, explicitly delimited fields; never use an address/domain, the whole subject, or a snippet as a fallback.
  const parts = source.replace(/\s+(?=(?:company|employer|role|position|job title|প্রতিষ্ঠান|কোম্পানি|পদব[িী])\s*:)/gi, '\n')
    .split(/[\n;|!?।]+|\.(?=\s|$)|[[(]/u)
  for (const part of parts) {
    const s = part.trim()
    const company = /^(?:company|employer|organization|প্রতিষ্ঠান(?:ের নাম)?|কোম্পানি(?:র নাম)?)\s*:\s*(.+)$/i.exec(s)
    const label = /^(?:role|position|job title|পদ(?:ের নাম)?|পদব[িী])\s*:\s*(.+)$/i.exec(s)
    if (company) fields.company ||= name(company[1])
    if (label) fields.role ||= name(label[1])
    const destination = /\b(?:apply(?:ing)?|applied|(?:your |my )?application) to (.+?)(?: for (?:the )?(.+)|$)/i.exec(s)
    if (destination && !/^(?:join|become|work|participate|learn|the (?:team|position))\b|\s+at\s+/i.test(destination[1])) fields.company ||= name(destination[1])
    const prefix = /\b(?:(?:application (?:received|submitted|confirmation)|interview invitation|job offer|application)\s*[:–—-]\s*|(?:application|apply|applying|applied|interview(?: invitation)?) for |(?:position|role|post) of |offer you (?:the |an? )?)(.+)/i.exec(s)
    const candidate = destination?.[2] || prefix?.[1] || /\bapplying to (.{1,75} (?:position|role)\b.*)/i.exec(s)?.[1]
      || /\bfor (.{1,75} (?:position|role)\b.*)/i.exec(s)?.[1] || /^(.{1,72})\s+[-–—]\s+(?:job )?application$/i.exec(s)?.[1]
    if (candidate) {
      const title = candidate.split(/\s+(?:has been|was|is|[-–—])\s+|,/i, 1)[0].replace(/^(?:(?:the|an?|our) )?(?:(?:open )?(?:position|role|post) of )?/i, '')
      const [role, employer] = title.split(/\s+(?:at|with)\s+/i)
      const explicit = /\s+(?:position|role|opening|vacancy)\b/i.exec(role)
      const value = name(explicit ? role.slice(0, explicit.index) : role)
      if (value && (!fields.role || fields.role.toLowerCase() === value.toLowerCase()) && (explicit || occupation.test(value) || /\b(?:role|position|post) of /i.test(s))) {
        fields.role ||= value
        if (employer) fields.company ||= name(employer)
      }
    }
    const bn = /(?:^|[,:])\s*([^,:]+?)\s+পদ(?:ের?|টিতে|টির)(?:\s|$)/u.exec(s)?.[1]
    if (bn) fields.role ||= name(bn.split(/(?:আমি|প্রতিষ্ঠান(?:ের|ে)|কোম্পানি(?:তে|র)|লিমিটেড(?:ের|ে)|আপনাদের|আপনার|পক্ষে|হিসেবে|অনুযায়ী|দেখে)\s+/u).at(-1) || '')
  }
  return fields
}

export function classifyJobMail(row: Headers, accountEmail: string, body?: string): JobSignal {
  if (row.labelIds.some(label => ['DRAFT', 'SPAM', 'TRASH'].includes(label))) return ignore()
  const me = mailboxKey(accountEmail), from = mailboxes(row.from), to = mailboxes(row.to)
  if (!me || from.length !== 1) return ignore()
  const sent = row.labelIds.includes('SENT') || from[0] === me
  if (sent ? !to.some(address => address !== me && address !== from[0]) : to.length && !to.includes(me)) return ignore()

  const subject = plain(row.subject, 512)
  if (forward.test(subject)) return ignore()
  const topic = subject.replace(reply, ''), current = topic === subject ? subject : ''
  // A selected body is authoritative, even if quote removal leaves no authored text. Don't append its Gmail preview.
  const text = (body?.trim() ? plain(body, 8192) : plain(row.snippet, 1024)).split(quoted, 1)[0].trim()
  const authored = `${current}\n${text}`, context = `${topic}\n${text}`
  const lead = text.split(/[\n.!?।;]+/, 1)[0]
  if (!authored.trim() || (!sent && (bulk.test(topic) || bulk.test(lead))) || unrelated.some(rule => rule.test(context)) || commerce.test(topic) || commerce.test(lead)) return ignore()
  const fields = fieldsOf(topic, text)
  const hiring = (sent ? to : from).some(address => hiringAddress.test(address))
    || /\b(?:talent acquisition|recruit(?:ing|ment) team|careers team)\b/i.test(sent ? row.to : row.from)
  const job = hiring || Boolean(fields.role) || hiringWords.test(context)
  const review = (reason: JobReason): JobSignal => ({ ...fields, decision: 'review', stage: null, reason })
  const event = (stage: JobStage, reason: JobReason): JobSignal => !sent && !to.includes(me) ? review('possible')
    : { ...fields, decision: job ? 'track' : 'review', stage, reason }

  if (sent) {
    if (!notSubmission.test(authored) && (sentSubject.test(current) || sentIntent.test(text))) {
      if (fields.role || (job && fields.reference)) return event('applied', 'sent-application')
      if (job) return review('possible')
    }
    return ignore()
  }
  const sentences = authored.replace(/,\s*(?=if |should you |যদি |(?:নির্বাচিত|মনোনীত|শর্টলিস্ট) হলে)/gi, '\n').match(/[^\n.!?।;]+\??/g) || []
  const definite = sentences.map(s => s.trim()).filter(s => (!s.endsWith('?') || /\b(?:availability|time slots?) for (?:an?|your|the)\b/i.test(s)) && !hypothetical.some(rule => rule.test(s)))
  const matches = (rules: RegExp[]) => definite.some(s => rules.some(rule => rule.test(s)))
  if (matches(rejection)) return event('rejected', 'rejection')
  if (cancelled.test(authored)) return job ? review('possible') : ignore()
  if (matches(offer)) return event('offer', 'offer')
  if (matches(interview)) return event('interview', 'interview')
  if (matches(receipt)) return event('acknowledged', 'receipt')
  if (bulk.test(text) || sentIntent.test(text)) return ignore()
  if (opening.test(authored) && outreach.some(rule => rule.test(authored))) return review('recruiter')
  if (job && possible.test(authored)) return review('possible')
  return ignore()
}
