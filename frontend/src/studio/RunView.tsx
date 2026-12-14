import { useState } from 'react'
import { ArrowLeft, Check, CircleCheck, CircleDot, UserRound } from 'lucide-react'
import { amount, roles, time, type Role } from '../model'
import { complete, sandbox, type Definition, type Run, type Work } from './data'
import { Diagram } from './Diagram'

export function RunView({ definition, run, role, change, back, update }: {
  definition: Definition, run: Run, role: Role, change: (role: Role) => void, back: () => void, update: (next: Run) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const model = definition.model
  const [selected,setSelected] = useState(run.tasks.find(t => t.role === role)?.index)
  const work = run.tasks.find(t => t.index === selected) ?? run.tasks[0]
  const step = work && model.steps[work.index]
  async function submit(task: Work, data: FormData) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const note = String(data.get('note')).trim()
      const value = String(data.get('value') || '').trim()
      if (!note || (step.field && !value)) throw new Error('Fill in the required fields.')
      update(await complete(definition,run,task,{ index:task.index,actor:role,note,value,decline:data.get('action') === 'decline' }))
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return <>
    <button className="s-text" disabled={busy} onClick={back}><ArrowLeft/>All runs</button>
    <div className="s-title spread">
      <div><h1>{run.reference}</h1><p>{model.name} · v{run.version} · BDT {amount(run.amount)}</p></div>
      <span className="s-tag BPMN">{run.outcome}</span>
    </div>
    <div className="s-panel">
      {run.route && <div className="row s-success"><CircleCheck/>DMN decision · {roles[run.route]} · {model.policy || model.key} v{run.policyVersion}</div>}
      <Diagram definition={definition} tasks={run.tasks}/>
      <p className="s-code">{sandbox ? 'Latest evaluation' : 'Flowable instance'} · {run.instanceId || definition.definitionId}</p>
    </div>
    <div className="s-layout">
      <div className="s-panel">
        <h3>{work ? 'Active tasks' : 'Result'}</h3>
        {work ? <><div className="s-path CMMN">
          {run.tasks.map(t => <button key={t.id} aria-pressed={t.id === work.id} onClick={() => { setSelected(t.index); setError('') }} disabled={busy}>
            <span className="s-node"><CircleDot/></span><span><strong>{model.steps[t.index].name}</strong><span>{roles[t.role]}</span></span>
          </button>)}
        </div>
        {work.role !== role ? <button className="primary" onClick={() => change(work.role)}><UserRound/>Switch to {roles[work.role].toLowerCase()}</button> :
          <form key={work.id} onSubmit={e => {
            e.preventDefault()
            void submit(work,new FormData(e.currentTarget,(e.nativeEvent as SubmitEvent).submitter))
          }}>
            {step.field && <label>{step.field}<input name="value" type={step.format} step={step.format==='number' ? 'any' : undefined} maxLength={120} required/></label>}
            <label>Decision note<textarea name="note" rows={2} required maxLength={400}/></label>
            <div className="row">
              <button disabled={busy} className="primary" name="action" value="complete"><Check/>{model.kind==='CMMN' ? 'Complete task' : 'Approve step'}</button>
              {model.kind === 'BPMN' && <button disabled={busy} className="outline" name="action" value="decline">Decline</button>}
            </div>
          </form>}
        </> : <p>{model.kind==='DMN' && run.route ? 'This amount routes to the ' + roles[run.route].toLowerCase() + '.' :
          run.outcome + '. There are no remaining tasks.'}</p>}
        {busy && <p role="status">Updating tasks…</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="s-panel">
        <h3>Run history</h3>
        <ol>
          {[...run.history].reverse().map(({ move,at },i) => <li key={i}>
            <strong>{model.steps[move.index].name} · {move.decline ? 'Declined' : 'Completed'}</strong>
            <p>{roles[move.actor]} · {time(at)}</p>
            {move.value && <p>{model.steps[move.index].field} · {move.value}</p>}
            <p>{move.note}</p>
          </li>)}
          {run.route && <li><strong>Decision table evaluated</strong><p>Assigned to {roles[run.route].toLowerCase()}</p></li>}
          <li><strong>{model.name} · v{run.version}</strong><p>Started for BDT {amount(run.amount)}</p></li>
        </ol>
      </div>
    </div>
  </>
}
