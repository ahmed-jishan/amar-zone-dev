export const jobStages = ['applied', 'acknowledged', 'interview', 'offer', 'rejected'] as const
export const jobReasons = ['sent-application', 'receipt', 'interview', 'offer', 'rejection', 'recruiter', 'possible', 'thread', 'manual'] as const
export type JobStage = typeof jobStages[number]
export type JobReason = typeof jobReasons[number]
export type JobSignal = {
  decision: 'track' | 'review' | 'ignore'; stage: JobStage | null; reason: JobReason | null
  company: string; role: string; reference: string
}
export type JobObservation = JobSignal & { id: string; threadId: string; date: number | null; sent: boolean }
export type JobEdit = { company?: string; role?: string; stage?: JobStage; decision?: 'track' | 'dismiss' }
export type JobCard = {
  id: string; threadKeys: string[]; company: string; role: string; reference: string; review: boolean; stage: JobStage | null; reason: JobReason
  appliedAt: number | null; latestAt: number | null; lastReplyAt: number | null; messageId: string; threadId: string
  history: { stage: JobStage; date: number | null }[]
  messages: Pick<JobObservation, 'id' | 'threadId' | 'sent' | 'date'>[]
}
