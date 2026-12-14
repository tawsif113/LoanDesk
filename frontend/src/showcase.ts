import samples from './samples.json'
import type { Action, Detail, Loan, Role } from './model'

const key = 'loandesk:showcase:1'
type Case = Detail & { requestId?: string }
type Step = { actor: Role, action: Action }
type Command = { role: Role, body: object }
type Result = Pick<Loan, 'stage' | 'taskId' | 'processId'>

function load(): Case[] {
  const saved = sessionStorage.getItem(key)
  if (saved) return JSON.parse(saved)

  // Snapshot of the 12 example paths from DemoSeeder. Give each tab a separate clock.
  const cases = samples.map(({ events, ...sample }) => {
    const start = Date.now() - (1013 - sample.id) * 3600000
    const history = events.map((event, i) => ({
      ...event, occurredAt: new Date(start + i * 300000).toISOString(),
    })) as Detail['events']
    const stage = history[history.length - 1].nextStage
    const taskId = ['approved', 'declined'].includes(stage) ? null : crypto.randomUUID()
    return { loan: { ...sample, submittedAt: history[0].occurredAt, stage, taskId, processId: '' }, events: history }
  })
  sessionStorage.setItem(key, JSON.stringify(cases))
  return cases
}

// Only the numeric terms and workflow actions cross the network. Keep names,
// purposes and decision notes in this tab, even on a server cold start.
async function evaluate(amount: number, months: number, steps: Step[]): Promise<Result> {
  if (steps.length > 24) throw new Error('This demo allows 24 steps per case. Start a new case to continue.')
  const response = await fetch('/api/showcase', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount, months, steps }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result?.stage) {
    throw new Error(result?.detail || 'The workflow engine is unavailable. Please retry in a moment.')
  }
  return result
}

export function resetShowcase() {
  sessionStorage.removeItem(key)
  sessionStorage.removeItem('loandesk:studio:2')
  sessionStorage.removeItem('loandesk:studio:2:draft')
  location.reload()
}

export async function showcase(path: string, post?: Command) {
  const cases = load()
  if (!path && !post) return cases.map(c => c.loan)
  if (!path && post) {
    if (post.role !== 'officer') throw new Error('Only a loan officer can submit.')
    const { requestId, applicant, purpose, amount, months } = post.body as
      Pick<Loan, 'applicant' | 'purpose' | 'amount' | 'months'> & { requestId: string }
    const existing = cases.find(c => c.requestId === requestId)
    if (existing) return existing
    const result = await evaluate(amount, months, [])
    const submittedAt = new Date().toISOString()
    const created: Case = {
      requestId,
      loan: { id: cases[0].loan.id + 1, applicant: applicant.trim(), purpose: purpose.trim(), amount, months,
        submittedAt, ...result },
      events: [{ actor: 'officer', action: 'SUBMIT', nextStage: result.stage, occurredAt: submittedAt,
        note: 'Application submitted for verification.' }],
    }
    cases.unshift(created)
    sessionStorage.setItem(key, JSON.stringify(cases))
    return created
  }
  const current = cases.find(c => c.loan.id === Number(path.split('/')[1]))
  if (!current) throw new Error('Application not found.')
  if (!post) return current

  const { taskId, action, note } = post.body as { taskId: string, action: Action, note: string }
  if (!taskId || current.loan.taskId !== taskId) throw new Error('This task has changed. Refresh the case.')
  const steps = current.events.slice(1).map(e => ({ actor: e.actor, action: e.action as Action }))
  steps.push({ actor: post.role, action })
  const result = await evaluate(current.loan.amount, current.loan.months, steps)
  Object.assign(current.loan, result)
  current.events.push({ actor: post.role, action, note: note.trim(), nextStage: result.stage,
    occurredAt: new Date().toISOString() })
  sessionStorage.setItem(key, JSON.stringify(cases))
  return current
}
