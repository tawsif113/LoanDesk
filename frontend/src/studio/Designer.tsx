import { useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowUp, Check, FlaskConical, GitBranch, GripVertical, Plus, Save, Send, Trash2, UserRound } from 'lucide-react'
import { amount, roles, type Role } from '../model'
import { draftKey, latest, newTask, publish, sandbox, trial, type Definition, type Design, type Result, type Step } from './data'
import { Diagram } from './Diagram'

type Props = {
  initial: Design, revision: number, models: Definition[], back: () => void, released: (d: Definition) => void
}

export function Designer({ initial, revision, models, back, released }: Props) {
  const [model, setModel] = useState(initial)
  const [selected, setSelected] = useState(0)
  const [testAmount, setTestAmount] = useState(500001)
  const [result, setResult] = useState<Result>()
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const { kind, steps, rules } = model
  const tables = latest(models).filter(d => d.model.kind === 'DMN')
  const step = steps[selected]
  const isCase = kind === 'CMMN'
  const isTable = kind === 'DMN'

  function update(data: Partial<Design>) {
    setModel({ ...model, ...data })
    setError('')
    setSaved(false)
    setResult(undefined)
  }

  function editStep(patch: Partial<Step>) {
    const next = steps.map((s,i) => i === selected ? { ...s, ...patch } : s)
    update({ steps: next, policy: next.some(s => s.role === 'policy') ? model.policy || tables[0]?.model.key || '' : '' })
  }

  function reorder(from: number,to: number) {
    if (from < 0 || from >= steps.length || to < 0 || to >= steps.length || from === to) return
    const next = [...steps]
    next.splice(to,0,next.splice(from,1)[0])
    if (next[0].minimum) next[0] = { ...next[0], minimum: 0 }
    setSelected(to)
    update({ steps: next })
  }

  function remove() {
    const next = steps.filter((_,i) => i !== selected)
    next[0] = { ...next[0], minimum: 0 }
    setSelected(0)
    update({ steps: next, policy: next.some(s => s.role === 'policy') ? model.policy : '' })
  }

  async function execute(deploy: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (!/^[a-z][a-z0-9_]{1,35}$/.test(model.key)) throw new Error('Use 2–36 lowercase letters, digits or underscores. Start with a letter.')
      if (!revision && models.some(d => d.model.key === model.key)) throw new Error('Choose an unused model key.')
      for (const name of [model.name, ...steps.flatMap(s => [s.name, ...(s.field ? [s.field] : [])])]) {
        if (!name.trim() || !/^[\p{L}\p{M}\p{N} .,'()/_-]{1,64}$/u.test(name))
          throw new Error('Use a short, plain name for each model, task and field.')
      }
      if (isTable && rules.some((b,i) => b.maximum < 10000 || (i > 0 && b.maximum <= rules[i-1].maximum))) {
        throw new Error('Enter ascending limits starting at BDT 10,000 or more.')
      }
      if (deploy) {
        const d = await publish(model,revision,secret)
        sessionStorage.removeItem(draftKey)
        released(d)
      } else setResult(await trial(model,models,testAmount))
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return <>
    <button className="s-text" onClick={back} disabled={busy}><ArrowLeft/>Model library</button>
    <div className="spread s-title">
      <div><h1>{isTable ? 'Decision table' : isCase ? 'Case designer' : 'Process designer'}</h1>
        <p>{kind} · {revision ? 'Editing version ' + revision : 'New model'} · Publishing creates v{revision+1}</p></div>
      <button className="outline" onClick={() => {
        sessionStorage.setItem(draftKey,JSON.stringify({ model, revision }))
        setSaved(true)
      }}>{saved ? <Check/> : <Save/>}{saved ? 'Draft saved' : 'Save draft'}</button>
    </div>
    <fieldset disabled={busy} className="s-form">
      <div className="s-panel s-pair">
        <label>Model name<input maxLength={64} value={model.name} onChange={e => update({ name: e.target.value })}/></label>
        <label>Model key<input value={model.key} disabled={!!revision} maxLength={36} onChange={e => update({ key: e.target.value })}/></label>
      </div>
      {isTable ? <div className="s-panel">
        <div className="spread"><h3>Approval rules</h3><span className="s-tag DMN">First match</span></div>
        <p>Flowable reads rows from the top. The first matching amount selects the reviewer.</p>
        <div className="s-rules">
          <div><small>From (BDT)</small><small>Up to (BDT)</small><small>Assign to</small><span/></div>
          {rules.map((b,i) => <div key={i}>
            <span>{amount(i ? rules[i-1].maximum + 1 : 10000)}</span>
            <input type="number" aria-label={'Upper limit ' + (i+1)} min={10000} max={5000000} disabled={i === rules.length-1}
              value={b.maximum || ''} onChange={e => update({ rules: rules.map((v,k) => k === i ? { ...v, maximum: Number(e.target.value) } : v) })}/>
            <select aria-label={'Reviewer ' + (i+1)} value={b.role}
              onChange={e => update({ rules: rules.map((v,k) => k === i ? { ...v, role: e.target.value as Role } : v) })}>
              {Object.entries(roles).map(([key,name]) => <option key={key} value={key}>{name}</option>)}
            </select>
            <button className="icon" aria-label={'Remove rule ' + (i+1)} disabled={i===rules.length-1}
              onClick={() => update({ rules: rules.filter((_,k) => i!==k) })}><Trash2/></button>
          </div>)}
        </div>
        <button className="s-text" disabled={rules.length>=10} onClick={() => update({ rules: [
          ...rules.slice(0,-1), { maximum: Math.floor(((rules.at(-2)?.maximum ?? 9999)+5000000)/2), role:'manager' }, rules[rules.length-1],
        ] })}><Plus/>Add rule</button>
      </div> : <div className="s-layout">
        <section className="s-panel s-map">
          <div className="spread"><h3>{isCase ? 'Case plan' : 'Approval path'}</h3><span className={'s-tag ' + kind}>{steps.length} tasks</span></div>
          <p>{isCase ? 'These tasks open together. Finish them in any order.' : 'Drag to reorder. Select a task to edit its role and form.'}</p>
          <div className={'s-path ' + kind}>
            {steps.map((s,i) => <button key={i} draggable aria-pressed={selected === i}
              onClick={() => setSelected(i)} onDragStart={e => e.dataTransfer.setData('text/plain',String(i))}
              onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const n = e.dataTransfer.getData('text/plain'); if (/^[0-7]$/.test(n)) reorder(Number(n),i) }}>
              <span className="s-node"><UserRound/></span>
              <span><strong>{s.name || 'Untitled task'}</strong>
                <span>{s.role === 'policy' ? 'DMN result' : roles[s.role]}{s.minimum ? ' · From BDT ' + amount(s.minimum) : ''}</span>
              </span><GripVertical/>
            </button>)}
          </div>
          <button className="s-text" disabled={steps.length>=8} onClick={() => {
            update({ steps:[...steps,newTask('Review ' + (steps.length + 1))] })
            setSelected(steps.length)
          }}><Plus/>Add task</button>
        </section>
        <section className="s-panel s-properties">
          <div className="spread"><h3>Task {selected + 1}</h3><div className="row">
            <button className="icon" aria-label="Move up" disabled={!selected} onClick={() => reorder(selected,selected-1)}><ArrowUp/></button>
            <button className="icon" aria-label="Move down" disabled={selected===steps.length-1} onClick={() => reorder(selected,selected+1)}><ArrowDown/></button>
            <button className="icon" aria-label="Delete task" disabled={steps.length===1} onClick={remove}><Trash2/></button>
          </div></div>
          <label>Task name<input maxLength={64} value={step.name} onChange={e => editStep({ name:e.target.value })}/></label>
          <label>Assigned role<select value={step.role} onChange={e => editStep({ role:e.target.value as Step['role'] })}>
            {Object.entries(roles).map(([key,name]) => <option key={key} value={key}>{name}</option>)}
            <option disabled={!tables.length} value="policy">Decision table result</option>
          </select></label>
          {!tables.length && <p>Deploy a DMN table to assign tasks by loan amount.</p>}
          {step.role === 'policy' && <label>Decision table for this model<select value={model.policy} onChange={e => update({ policy:e.target.value })}>
            {tables.map(d => <option key={d.model.key} value={d.model.key}>{d.model.name} · v{d.version}</option>)}
          </select></label>}
          {!isCase && selected>0 && <label>Minimum amount (BDT)<input type="number" min={0} max={5000000} value={step.minimum || ''}
            placeholder="All amounts" onChange={e => editStep({ minimum:Number(e.target.value) })}/></label>}
          <label>Required field label<input maxLength={64} placeholder="Optional, e.g. Inspection date" value={step.field}
            onChange={e => editStep({ field:e.target.value })}/></label>
          {step.field && <label>Field type<select value={step.format} onChange={e => editStep({ format:e.target.value as Step['format'] })}>
            <option value="text">Text</option><option value="number">Number</option><option value="date">Date</option>
          </select></label>}
        </section>
      </div>}
      <div className="s-panel">
        <div className="s-actions">
          <label>Test amount (BDT)<input type="number" value={testAmount || ''} min={10000} max={5000000}
            onChange={e => { setTestAmount(Number(e.target.value)); setResult(undefined) }}/></label>
          <button className="outline" onClick={() => execute(false)}><FlaskConical/>Test model</button>
          {!sandbox && <label>Administrator key<input type="password" autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)}/></label>}
          <button className="primary" onClick={() => execute(true)}><Send/>Deploy v{revision+1}</button>
        </div>
        <p>{sandbox ? 'Deployments and drafts stay in this tab. Export XML to keep a copy.' :
          'Drafts stay in this tab. Deployments are shared across this installation.'}</p>
        {busy && <p role="status">Running Flowable…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {result && <>
          <div className="row s-success" role="status"><GitBranch/> {result.run.route ? 'Decision · ' + roles[result.run.route] + '. ' : ''}
            {isTable ? 'Table evaluated' : 'Active · ' + result.run.tasks.map(t => model.steps[t.index].name).join(', ')}</div>
          <Diagram definition={result.definition} tasks={result.run.tasks}/>
        </>}
      </div>
    </fieldset>
  </>
}
