export const roles = {
  officer: 'Loan officer', analyst: 'Document analyst', checker: 'Credit reviewer', manager: 'Branch manager',
}
export type Role = keyof typeof roles
export const stages = {
  verify: 'Verification', correct: 'Returned', review: 'Credit review',
  authorize: 'Senior approval', approved: 'Approved', declined: 'Declined',
}
export type Stage = keyof typeof stages
export const owner: Partial<Record<Stage, Role>> = {
  verify: 'analyst', correct: 'officer', review: 'checker', authorize: 'manager',
}
export const actions = {
  VERIFY: 'Verify documents', RETURN: 'Return for correction', RESUBMIT: 'Resubmit',
  APPROVE: 'Approve', DECLINE: 'Decline',
}
export type Action = keyof typeof actions
export const options: Record<Stage, Action[]> = {
  verify: ['VERIFY', 'RETURN'], correct: ['RESUBMIT'], review: ['APPROVE', 'DECLINE'],
  authorize: ['APPROVE', 'DECLINE'], approved: [], declined: [],
}
export type Loan = {
  id: number, applicant: string, purpose: string, amount: number, months: number,
  submittedAt: string, stage: Stage, processId: string, taskId: string | null,
}
export type Detail = {
  loan: Loan
  events: { actor: Role, action: Action | 'SUBMIT', note: string, nextStage: Stage, occurredAt: string }[]
}
export type Queue = 'all' | 'mine' | 'closed' | 'open'

export function matches(loan: Loan, queue: Queue, role: Role, stage: Stage | '', query: string) {
  if (queue === 'mine' && owner[loan.stage] !== role) return false
  if (queue === 'closed' && loan.taskId) return false
  if (queue === 'open' && !loan.taskId) return false
  if (stage && stage !== loan.stage) return false
  return ['LD-' + loan.id, loan.applicant, loan.purpose]
    .some(value => value.toLowerCase().includes(query.trim().toLowerCase()))
}

export function initials(name: string) {
  const words = name.trim().split(/\s+/)
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()
}

export const amount = (value: number) => new Intl.NumberFormat('en-IN').format(value)
export const time = (value: string) => new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
}).format(new Date(value))
