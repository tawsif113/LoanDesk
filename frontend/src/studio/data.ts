import type { Role } from '../model'

export type Kind = 'BPMN' | 'DMN' | 'CMMN'
export type Step = {
  name: string, role: Role | 'policy', field: string, format: 'text' | 'number' | 'date', minimum: number
}
export type Band = { maximum: number, role: Role }
export type Design = { key: string, name: string, kind: Kind, policy: string, steps: Step[], rules: Band[] }
export type Definition = { model: Design, version: number, definitionId: string, xml: string }
export type Work = { id: string, index: number, role: Role }
export type Move = { index: number, actor: Role, decline: boolean, value: string, note: string }
export type Run = {
  id: string, reference: string, amount: number, key: string, version: number, instanceId: string,
  outcome: string, route: Role | '', policyVersion: number, tasks: Work[], history: { move: Move, at: string }[]
}
export type Result = { definition: Definition, run: Run }
export const sandbox = import.meta.env.MODE === 'showcase'
export const storeKey = 'loandesk:studio:2'
export const draftKey = storeKey + ':draft'
type State = { models: Definition[], runs: Run[] }

export const newTask = (name: string, role: Step['role'] = 'analyst'): Step =>
  ({ name, role, field: '', format: 'text', minimum: 0 })

export function template(kind: Kind, models: Definition[]): Design {
  const table = models.find(d => d.model.kind === 'DMN')?.model
  const data: Design = { key: '', name: '', kind, policy: '', steps: [], rules: [] }
  if (kind === 'DMN') {
    data.name = 'Approval authority'
    data.rules = [{ maximum: 100000, role: 'officer' }, { maximum: 500000, role: 'checker' },
      { maximum: 5000000, role: 'manager' }]
  } else if (kind === 'CMMN') {
    data.name = 'Exception investigation'
    data.steps = [newTask('Review evidence'), newTask('Check risk indicators', 'checker')]
  } else {
    data.name = 'Working capital loan'
    data.policy = table?.key || ''
    data.steps = [newTask('Verify documents'), newTask('Credit assessment', table ? 'policy' : 'checker')]
    if (!table) data.steps.push({ ...newTask('Senior approval', 'manager'), minimum: 500001 })
  }
  const key = data.name.toLowerCase().replaceAll(' ', '_')
  data.key = key
  let i = 2
  while (models.some(d => d.model.key === data.key)) data.key = key + '_' + i++
  return data
}

export function latest(models: Definition[]) {
  return models.filter(d => !models.some(x => x.model.key === d.model.key && x.version > d.version))
}

async function request<T>(path: string, body?: object, key?: string): Promise<T> {
  const response = await fetch('/api/studio/' + path, body && {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(key && { 'X-Studio-Key': key }) },
    body: JSON.stringify(body),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw new Error(result?.detail || (response.status === 400
    ? 'Check the model names, limits and required fields.' : 'Flowable could not run this model. Please retry.'))
  return result
}

function read(): State {
  return JSON.parse(sessionStorage.getItem(storeKey) || '{"models":[],"runs":[]}')
}
function write(state: State) { sessionStorage.setItem(storeKey, JSON.stringify(state)) }

export async function workspace(): Promise<State> {
  if (sandbox) return read()
  const [models, runs] = await Promise.all([request<Definition[]>('models'), request<Run[]>('runs')])
  return { models, runs }
}

export function trial(model: Design, models: Definition[], amount: number, moves: Move[] = [], version?: number) {
  const policy = models.find(d => d.model.key === model.policy && (!version || version === d.version))?.model
  // Keep free-form responses and decision notes in the tab during a demo replay.
  const steps = moves.map(({ index, actor, decline }) => ({
    index, actor, decline, note: 'Demo', value: model.steps[index].format === 'date' ? '2026-01-01' : '1',
  }))
  return request<Result>('trial', { model, policy, amount, moves: steps })
}

export async function publish(model: Design, expectedVersion: number, key: string) {
  if (!sandbox) return request<Definition>('models', { model, expectedVersion }, key)
  const state = read()
  const previous = state.models.find(d => d.model.key === model.key)
  if ((previous?.version || 0) !== expectedVersion) throw new Error('Model key already in use or version changed.')
  const result = await trial(model, state.models, 500001)
  const definition = { ...result.definition, version: expectedVersion + 1 }
  state.models.unshift(definition)
  write(state)
  return definition
}

export async function start(d: Definition, reference: string, amount: number) {
  if (!sandbox) return request<Run>('runs', { key: d.model.key, version: d.version, reference, amount })
  const state = read()
  const { run } = await trial(d.model, state.models, amount)
  run.version = d.version
  run.reference = reference
  run.policyVersion = d.model.kind === 'DMN' ? d.version :
    state.models.find(x => x.model.key === d.model.policy)?.version || 0
  state.runs.unshift(run)
  write(state)
  return run
}

export async function complete(d: Definition, run: Run, work: Work, move: Move) {
  if (!sandbox) return request<Run>('runs/' + run.id + '/complete', { taskId: work.id, move })
  const state = read()
  const current = state.runs.find(x => x.id === run.id)
  if (!current?.tasks.some(t => t.id === work.id)) throw new Error('Refresh to see the current tasks.')
  const result = await trial(d.model, state.models, run.amount, [...run.history.map(e => e.move), move], run.policyVersion)
  const updated: Run = { ...run, tasks: result.run.tasks, instanceId: result.run.instanceId,
    outcome: result.run.outcome, history: [...run.history, { move, at: new Date().toISOString() }] }
  state.runs = [updated, ...state.runs.filter(x => x.id !== run.id)]
  write(state)
  return updated
}
