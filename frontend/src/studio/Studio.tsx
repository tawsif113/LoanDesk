import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronRight, Copy, FileStack, GitFork, History, Pencil, Play, Plus, RefreshCw, Table2 } from 'lucide-react'
import { roles, amount, type Role } from '../model'
import { draftKey, latest, sandbox, start, template, workspace, type Definition, type Design, type Kind, type Run } from './data'
import { Designer } from './Designer'
import { Diagram } from './Diagram'
import { RunView } from './RunView'
import './studio.css'

const types = {
  BPMN: { title:'Workflow', icon:GitFork, text:'Sequence approvals and branch by loan amount.' },
  DMN: { title:'Decision table', icon:Table2, text:'Choose an approver with amount-based rules.' },
  CMMN: { title:'Case plan', icon:FileStack, text:'Open parallel tasks for an investigation.' },
}
type Draft = { model: Design, revision: number }

export function Studio({ role, change, operations, navigate }: {
  role: Role, change: (role: Role) => void, operations: boolean, navigate: (page:'studio'|'operations') => void
}) {
  const [models,setModels] = useState<Definition[]>([])
  const [runs,setRuns] = useState<Run[]>([])
  const [edit,setEdit] = useState<Draft>()
  const [detail,setDetail] = useState<Definition>()
  const [run,setRun] = useState<Run>()
  const [product,setProduct] = useState('')
  const [mine,setMine] = useState(false)
  const [busy,setBusy] = useState(true)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const current = latest(models)
  const draft = sessionStorage.getItem(draftKey)
  const visible = mine ? runs.filter(r => r.tasks.some(t => t.role === role)) : runs
  const selected = current.find(d => d.model.key===product) ?? current[0]

  async function refresh() {
    setBusy(true)
    setError('')
    try {
      const data = await workspace()
      setRuns(data.runs)
      setModels(data.models)
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  useEffect(() => { void refresh() }, [])
  useEffect(() => { setRun(undefined); setEdit(undefined); setDetail(undefined); setError(''); setNotice('') },[operations])
  useEffect(() => { window.scrollTo(0,0) },[edit,detail,run?.id,operations])

  function openEditor(model: Design, revision = 0) {
    setNotice('')
    setEdit({ model,revision })
  }

  function release(d: Definition) {
    setModels([d,...models])
    setNotice(d.model.name + ' v' + d.version + ' deployed' + (sandbox ? ' in this tab.' : '.'))
    setEdit(undefined)
    setDetail(d)
  }

  function openRun(r: Run) {
    setRuns(prev => [r,...prev.filter(x => x.id !== r.id)])
    setRun(r)
  }

  async function begin(data: FormData) {
    if (!selected || busy) return
    const ref = String(data.get('reference')).trim()
    if (!ref) { setError('Enter a sample reference.'); return }
    setBusy(true)
    setError('')
    try { openRun(await start(selected,ref,Number(data.get('amount')))) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  const runDefinition = run && models.find(d => d.model.key === run.key && d.version === run.version)
  return <div className="s-workspace">
    {error && <p role="alert" className="error">{error}</p>}
    {edit ? <Designer initial={edit.model} revision={edit.revision} models={models} back={() => setEdit(undefined)} released={release}/> :
    run && runDefinition ? <RunView definition={runDefinition} run={run} role={role} change={change} back={() => { setRun(undefined); void refresh() }} update={openRun}/> :
    detail ? <>
      <button className="s-text" onClick={() => { setDetail(undefined);setNotice('') }}><ArrowLeft/>Model library</button>
      {notice && <div className="s-success" role="status">{notice}</div>}
      <div className="spread s-title">
        <div><h1>{detail.model.name}</h1><p>{detail.model.kind} · {detail.model.key} · v{detail.version}</p></div>
        <div className="row">
          <button className="outline" onClick={() => openEditor({ ...detail.model, key:'', name:detail.model.name.slice(0,56)+' copy' })}><Copy/>Copy</button>
          <button className="outline" onClick={() => openEditor(detail.model,current.find(d => d.model.key===detail.model.key)!.version)}><Pencil/>Edit as new version</button>
          <button className="primary" onClick={() => { setProduct(detail.model.key); navigate('operations') }}><Play/>Run latest</button>
        </div>
      </div>
      <div className="s-panel"><Diagram definition={detail}/>
        <p className="s-code">Flowable definition · {detail.definitionId}</p>
        {detail.model.policy && <p>Uses the latest {detail.model.policy} decision at start.</p>}
      </div>
      <div className="s-panel"><h3 className="row"><History/>Version history</h3>
        {models.filter(d => d.model.key===detail.model.key).map(d =>
          <button key={d.version} aria-pressed={d.version===detail.version} className="s-list" onClick={() => { setDetail(d);setNotice('') }}>
            <span className={'s-tag '+d.model.kind}>v{d.version}</span><strong>{d.model.name}</strong>
            <span>{runs.filter(r=>r.key===d.model.key && r.version===d.version).length} runs</span><ChevronRight/>
          </button>)}
      </div>
    </> : <>
      <div className="s-title spread">
        <div><h1>{operations ? 'Operations' : 'Workflow studio'}</h1>
          <p>{operations ? 'Start a loan product, evaluate a rule or pick up an assigned task.' :
            'Design and deploy models to Flowable without restarting the app.'}</p></div>
        <div className="row"><button className="outline icon" aria-label="Refresh studio" disabled={busy} onClick={refresh}><RefreshCw/></button>
          <button className="primary" onClick={() => navigate(operations ? 'studio':'operations')}>{operations ? 'Open studio':'Operations'}<ArrowRight/></button></div>
      </div>
      {!operations ? <>
        <div className="s-tiles">
          {(Object.keys(types) as Kind[]).map(kind => {
            const { title,text,icon: Icon } = types[kind]
            return <button key={kind} className="s-panel" disabled={busy} onClick={() => openEditor(template(kind,models))}>
              <span className="spread"><span className={'s-tag '+kind}><Icon/>{kind}</span><Plus/></span>
              <strong>New {title.toLowerCase()}</strong><span>{text}</span>
            </button>
          })}
        </div>
        <section className="s-panel">
          <div className="spread"><h3>Model library</h3>{draft && <button className="s-text" onClick={() => setEdit(JSON.parse(draft))}>Resume draft</button>}</div>
          <p>{sandbox ? 'Private to this tab. Deploy a model to try it in Operations.' :
            'Versions are stored in PostgreSQL. An administrator key is required to deploy.'}</p>
          {!busy && !current.length && <div className="s-hint">
            <Table2/><div><strong>Try an amount-based approval</strong><p>Deploy a decision table first. Then create a workflow and use its result to assign the credit review.</p></div>
          </div>}
          {current.map(d => <button key={d.model.key} className="s-list" onClick={() => setDetail(d)}>
            <span className={'s-tag '+d.model.kind}>{d.model.kind}</span>
            <strong>{d.model.name}<em>{d.model.key}</em></strong>
            <span>v{d.version}</span><ChevronRight/>
          </button>)}
        </section>
      </> : <>
        {selected ? <div className="s-panel">
          <h3>Start a run</h3>
          <p>Use fictional details. Each run keeps the model version it starts with.</p>
          <form className="s-actions" onSubmit={e => {e.preventDefault();void begin(new FormData(e.currentTarget))}}>
            <label>Loan product or model<select value={selected.model.key} onChange={e => setProduct(e.target.value)}>
              {current.map(d => <option key={d.model.key} value={d.model.key}>{d.model.name} · {d.model.kind} v{d.version}</option>)}
            </select></label>
            <label>Sample reference<input name="reference" maxLength={60} required defaultValue={'Sample ' + (runs.length + 1)}/></label>
            <label>Amount (BDT)<input name="amount" type="number" min={10000} max={5000000} required defaultValue={500001}/></label>
            <button className="primary" disabled={busy}><Play/>{selected.model.kind==='DMN' ? 'Evaluate' : 'Start run'}</button>
          </form>
        </div> : !busy && <div className="s-panel"><h3>No deployed models yet</h3><p>Open Studio and deploy a workflow, decision table or case plan to start.</p></div>}
        <div className="s-panel">
          <div className="spread"><h3>Run monitor</h3>
            <button className="s-text" aria-pressed={mine} onClick={() => setMine(!mine)}>{mine ? 'View all runs' : 'My tasks · ' + role}</button></div>
          {!visible.length && <p>{mine ? 'No open tasks for this role.' : 'New runs and their active tasks will appear here.'}</p>}
          {visible.map(r => <button key={r.id} className="s-list" onClick={() => setRun(r)}>
            <span className={'s-tag '+(r.outcome==='Declined'?'declined':'BPMN')}>{r.outcome}</span>
            <strong>{r.reference}<em>{r.key} · v{r.version} · BDT {amount(r.amount)}</em></strong>
            <span>{r.tasks.length ? r.tasks.map(t=>roles[t.role]).join(', ') : r.route && roles[r.route]}</span>
            <ChevronRight/>
          </button>)}
        </div>
      </>}
      {busy && <p role="status">Contacting Flowable…</p>}
    </>}
  </div>
}
