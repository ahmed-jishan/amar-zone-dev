export type ReplyCard = { taskId: string; title: string; dueDate?: string; receivedAt: number; count: number; canFinish: boolean }
export type ReplyDecision = 'reply' | 'wait' | 'done'
