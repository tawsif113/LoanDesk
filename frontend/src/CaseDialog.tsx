import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Check, CircleCheck, History, RefreshCw, UserRound, X } from 'lucide-react'
import { api } from './api'
import { actions, amount, options, owner, roles, stages, time, type Action, type Detail, type Role } from './model'

const showcase = import.meta.env.MODE === 'showcase'

type Props = {
  selected: number | 'new'
  role: Role
  switchRole: (role: Role) => void
  onClose: () => void
  onSubmit: () => void
}

const verbs = {
  SUBMIT: 'Application submitted', RETURN: 'Correction requested', RESUBMIT: 'File resubmitted',
  VERIFY: 'Documents verified', APPROVE: 'Approved', DECLINE: 'Declined',
}

export function CaseDialog({ selected, role, switchRole, onClose, onSubmit }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [requestId] = useState(() => crypto.randomUUID())
  const [data, setData] = useState<Detail>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const loan = data?.loan
  const required = loan ? owner[loan.stage] : 'officer'
  const create = !loan && selected === 'new'

  async function run(request: () => Promise<Detail>) {
    setBusy(true)
    setError('')
    try {
      setData(await request())
      setNote('')
      dialog.current?.scrollTo(0, 0)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function load(id: number) {
    void run(() => api<Detail>('/' + id))
  }

  useEffect(() => {
    dialog.current?.showModal()
    if (selected !== 'new') load(selected)
  }, [selected])

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || role !== 'officer') return
    const values = new FormData(e.currentTarget)
    const body = { requestId, applicant: values.get('applicant'), purpose: values.get('purpose'),
      amount: Number(values.get('amount')), months: Number(values.get('months')) }
    void run(async () => {
      const result = await api<Detail>('', { role, body })
      onSubmit()
      return result
    })
  }

  function decide(action: Action) {
    if (!loan || !note.trim() || busy) return
    void run(() => api<Detail>('/' + loan.id + '/decisions', { role, body: { taskId: loan.taskId, action, note } }))
  }

  const changeRole = required && required !== role && <button type="button" className="primary" disabled={busy}
    key="switch-role" onClick={e => { e.preventDefault(); switchRole(required) }}><UserRound/>Switch to {roles[required].toLowerCase()}<ArrowRight/></button>

  return <dialog ref={dialog} aria-labelledby="case-title" onClose={onClose}
    onCancel={e => { if (busy) e.preventDefault() }}
    onClick={e => { if (!busy && e.target === dialog.current) dialog.current.close() }}>
    <div className="drawer">
      <div className="spread bar">
        <small>{loan ? 'Application  /  LD-' + loan.id : 'Loan origination'}</small>
        <div className="row">
          {loan && <button aria-label="Refresh case" className="icon" disabled={busy} onClick={() => load(loan.id)}><RefreshCw/></button>}
          <button className="icon" aria-label="Close" disabled={busy} onClick={() => dialog.current?.close()}><X/></button>
        </div>
      </div>
      <div className="inner">
        <h2 id="case-title">{loan ? loan.applicant : create ? 'New application' : 'Application details'}</h2>
        {busy && <p role="status">{showcase ? 'Running the workflow… The first decision can take a few seconds.' : 'Updating…'}</p>}
        {error && <div className="error" role="alert">{error}
          {!create && <button className="outline" onClick={() => load(loan?.id ?? Number(selected))}>Refresh case</button>}
        </div>}
        {create && <>
          <p>Use fictional details only. {showcase ? 'Changes stay in this tab.' : 'This is a local demo.'}</p>
          <form onSubmit={submit}>
            <label>Applicant name<input required maxLength={80} pattern=".*\S.*" name="applicant" placeholder="Full name"/></label>
            <label>Loan purpose<input required maxLength={120} pattern=".*\S.*" name="purpose" placeholder="e.g. Equipment purchase"/></label>
            <div className="pair">
              <label>Amount (BDT)<input name="amount" type="number" min="10000" max="5000000" required defaultValue={500001}/></label>
              <label>Term (months)<input name="months" type="number" min="3" max="60" required defaultValue={24}/></label>
            </div>
            <p>Requests above BDT 5,00,000 need a second approval.</p>
            {changeRole || <button className="primary" type="submit" disabled={busy}>Submit application<ArrowRight/></button>}
          </form>
        </>}
        {loan && data && <>
          <p>{loan.purpose}</p>
          <div className="attributes">
            <span>Requested<strong>BDT {amount(loan.amount)}</strong></span>
            <span>Term<strong>{loan.months} months</strong></span>
            <span>Stage<span className={'badge ' + loan.stage}>{stages[loan.stage]}</span></span>
          </div>
          {required ? <section className="decision" aria-label="Current task">
            <div className="spread"><h3>{stages[loan.stage]}</h3><span className="role">{roles[required]}</span></div>
            <p>{loan.stage === 'review' ? (loan.amount > 500000
              ? 'Approval sends this request to the branch manager.' : 'Your decision will close this application.')
              : loan.stage === 'authorize' ? 'Record the final decision for this request.'
              : loan.stage === 'correct' ? 'Describe the correction before resubmitting the file.'
              : 'Confirm the sample file is complete or explain what is missing.'}</p>
            {changeRole || <>
              <label>Decision note<textarea rows={2} value={note} maxLength={500} placeholder="Add a reason for the audit trail…"
                onChange={e => setNote(e.target.value)}/></label>
              <div className="row">
                {options[loan.stage].map((action, i) => <button key={action} disabled={busy || !note.trim()}
                  className={i === 0 ? 'primary' : 'outline'} onClick={() => decide(action)}>
                  {i === 0 && <Check/>}{actions[action]}
                </button>)}
              </div>
            </>}
          </section> : <div className="row closed" role="status"><CircleCheck/>Application closed · {stages[loan.stage]}</div>}
          <h3 className="row"><History/>Activity timeline</h3>
          <ol>
            {[...data.events].reverse().map((event, i) => <li key={data.events.length - i}>
              <div className="spread"><strong>{event.nextStage === 'authorize' ? 'Sent for senior approval' : verbs[event.action]}</strong>
                <time dateTime={event.occurredAt}>{time(event.occurredAt)}</time></div>
              <span>{roles[event.actor]}</span>
              <p>{event.note}</p>
            </li>)}
          </ol>
          <details>
            <summary>Flowable process details</summary>
            {showcase ? <p>Each change replays the case in a temporary Flowable process. The IDs below describe the latest run.</p>
              : <p>Business key <code>LD-{loan.id}</code></p>}
            {loan.processId ? <p>Process instance <code>{loan.processId}</code></p> :
              <p>Take an action to start a run for this sample.</p>}
            {loan.processId && <p>Active task <code>{loan.taskId ?? 'Completed'}</code></p>}
          </details>
        </>}
      </div>
    </div>
  </dialog>
}
