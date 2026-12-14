import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpRight, Blocks, Activity, Box, CheckCircle2, ChevronDown, ChevronRight, CircleDashed,
  CircleX, Files, GitFork, Inbox, Layers3, ListChecks, Plus, RefreshCw, Search,
  SlidersHorizontal, SquareKanban, WalletCards,
} from 'lucide-react'
import { api } from './api'
import { CaseDialog } from './CaseDialog'
import { amount, initials, matches, roles, stages, type Loan, type Queue, type Role, type Stage } from './model'
import '@fontsource-variable/dm-sans'
import './styles.css'

const Studio = lazy(() => import('./studio/Studio').then(m => ({ default: m.Studio })))
type Page = Queue | 'workflow' | 'studio' | 'operations'
const pageFromUrl = (): Page => location.hash === '#studio' ? 'studio' : location.hash === '#operations' ? 'operations' : 'all'
const showcase = import.meta.env.MODE === 'showcase'

function reset() {
  if (window.confirm('Clear this tab’s models, drafts and runs and restore the 12 sample cases?')) {
    void import('./showcase').then(module => module.resetShowcase())
  }
}

const nav = [
  ['all', 'Applications', SquareKanban], ['mine', 'My tasks', Inbox],
  ['closed', 'Decisions', ListChecks], ['workflow', 'Workflow', GitFork],
  ['studio', 'Studio', Blocks], ['operations', 'Operations', Activity],
] as const
const stats = [
  ['all', 'Total applications', Files], ['open', 'In progress', CircleDashed],
  ['approved', 'Approved', CheckCircle2], ['declined', 'Declined', CircleX],
] as const

function Workspace() {
  const [loans, setLoans] = useState<Loan[]>([])
  const [role, setRole] = useState<Role>('checker')
  const [queue, setQueue] = useState<Page>(pageFromUrl)
  const [stage, setStage] = useState<Stage | ''>('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<number | 'new' | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const revision = useRef(0)

  async function reload() {
    const version = ++revision.current
    setLoading(true)
    setError('')
    try {
      const rows = await api<Loan[]>()
      if (version === revision.current) setLoans(rows)
    } catch (e) {
      if (version === revision.current) setError((e as Error).message)
    } finally {
      if (version === revision.current) setLoading(false)
    }
  }
  useEffect(() => {
    void reload()
    if (showcase) void fetch('/api/showcase').catch(() => {})
  }, [])

  function navigate(next: typeof queue, status: Stage | '' = '') {
    const hash = next === 'studio' || next === 'operations' ? '#' + next : ''
    if (location.hash !== hash) history.pushState(null,'',location.pathname+location.search+hash)
    setQueue(next)
    setStage(status)
    setQuery('')
  }

  useEffect(() => {
    const back = () => { setQueue(pageFromUrl()); setStage(''); setQuery('') }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  const studio = queue === 'studio' || queue === 'operations'
  const mine = loans.filter(l => matches(l, 'mine', role, '', '')).length
  const visible = studio || queue === 'workflow' ? [] : loans.filter(l => matches(l, queue, role, stage, query))
  const title = queue === 'open' ? 'In progress' : nav.find(([key]) => key === queue)?.[1]

  return <>
    <aside>
      <div className="logo"><span><Layers3 size={23}/></span>LoanDesk</div>
      <nav aria-label="Workspace">
        <small>Workspace</small>
        {nav.map(([key, label, Icon]) => <button key={key}
          aria-current={queue === key || (key === 'all' && queue === 'open') ? 'page' : undefined}
          onClick={() => navigate(key)}>
          <Icon/>{label}{key === 'mine' && <b>{mine}</b>}
        </button>)}
      </nav>
      <div className="sandbox">
        <Box/><strong>Demo workspace</strong>
        <p>{showcase ? 'Switch roles to try each step. Changes stay in this tab until you close or reset it.' :
          'Switch roles to move a sample application through review.'}</p>
        <a href={studio ? 'https://github.com/tawsif113/LoanDesk/blob/main/docs/studio.md' : 'https://github.com/tawsif113/LoanDesk#try-the-workflow'} target="_blank" rel="noreferrer">Demo guide <ArrowUpRight/></a>
      </div>
    </aside>
    <main>
      <header>
        <div className="crumb"><WalletCards/> Loan origination <ChevronRight/> <strong>{title}</strong></div>
        {showcase && <button className="reset" onClick={reset}>Reset demo</button>}
        <label className="identity"><span className="avatar">{initials(roles[role])}</span>
          <span>Demo role<strong>{roles[role]}</strong></span><ChevronDown/>
          <select aria-label="Demo role" value={role} onChange={e => { setRole(e.target.value as Role); setStage('') }}>
            {Object.entries(roles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </header>
      <div className="content">
        {studio ? <Suspense fallback={<p>Opening studio…</p>}>
          <Studio role={role} change={setRole} operations={queue === 'operations'} navigate={navigate}/>
        </Suspense> : queue === 'workflow' ? <Workflow onBack={() => navigate('all')}/> : <>
          <div className="spread heading">
            <div>
              <h1>{queue === 'all' ? 'Loan applications' : title}</h1>
              <p>{queue === 'mine' ? 'Open tasks assigned to your current demo role.' :
                queue === 'closed' ? 'Review the decision history of completed applications.' :
                'Track applications from submission to final decision.'}</p>
            </div>
            <div className="row">
              <button className="outline s-launch" onClick={() => navigate('studio')}><Blocks/>Workflow studio</button>
              <button className="outline icon" aria-label="Refresh applications" title="Refresh applications"
                disabled={loading} onClick={reload}><RefreshCw/></button>
              <button className="primary" onClick={() => setSelected('new')}><Plus/>New application</button>
            </div>
          </div>
          <div className="stats" aria-label="Workspace totals">
            {stats.map(([key, label, Icon]) => {
              const status = key === 'approved' || key === 'declined' ? key : ''
              const bucket = key === 'all' || key === 'open' ? key : 'closed'
              const count = loans.filter(l => matches(l, bucket, role, status, '')).length
              return <button key={key} className={'stat ' + key}
                aria-pressed={queue === bucket && stage === status}
                onClick={() => navigate(bucket, status)}>
                <span><Icon/></span><div>{label}<strong>{(loading || error) && !loans.length ? '–' : count}</strong></div>
              </button>
            })}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <section className="records" aria-label="Application list" aria-busy={loading}>
            <div className="spread toolbar">
              <label className="search"><Search/><input type="search" value={query} onChange={e => setQuery(e.target.value)}
                aria-label="Search applications" placeholder="Search name, ID or purpose"/></label>
              <label className="filter"><SlidersHorizontal/>{stage ? stages[stage] : 'All stages'}<ChevronDown/>
                <select aria-label="Filter by stage" value={stage} onChange={e => setStage(e.target.value as Stage | '')}>
                  <option value="">All stages</option>
                  {Object.entries(stages).filter(([k]) => queue === 'all' ||
                    loans.some(l => l.stage === k && matches(l, queue, role, '', '')))
                    .map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
              </label>
            </div>
            <div className="grid labels" aria-hidden="true">
              <span>Applicant</span><span>Purpose</span><span>Amount (BDT)</span><span>Term</span><span>Stage</span>
            </div>
            {visible.map(l => <button key={l.id} className="grid record" onClick={() => setSelected(l.id)}>
              <span className="applicant"><span className={'avatar tone' + l.id % 5}>{initials(l.applicant)}</span>
                <span>{l.applicant}<em>LD-{l.id}</em></span></span>
              <span className="purpose">{l.purpose}</span>
              <strong><span className="mobile">BDT </span>{amount(l.amount)}</strong>
              <span className="term">{l.months} mo</span>
              <span className={'badge ' + l.stage}>{stages[l.stage]}</span>
              <ChevronRight/>
            </button>)}
            {!visible.length && <div className="empty">
              <Inbox size={28}/><h3>{loading ? 'Loading applications…' : error ? 'Could not load applications' : 'No matching applications'}</h3>
              {!loading && <button className="outline" onClick={() => error ? reload() : navigate('all')}>{error ? 'Retry' : 'View all applications'}</button>}
            </div>}
            {!!visible.length && <footer>{visible.length} of {loans.length} applications</footer>}
          </section>
        </>}
      </div>
    </main>
    {selected !== null && <CaseDialog selected={selected} role={role} switchRole={setRole}
      onClose={() => { setSelected(null); void reload() }} onSubmit={() => navigate('all')}/>}
  </>
}

function Workflow({ onBack }: { onBack: () => void }) {
  return <section className="guide">
    <h1>Approval workflow</h1>
    <p>Follow one application through the Flowable process. Switch demo roles at each handoff.</p>
    {[
      ['Loan officer', 'Submit the application', 'Create a sample case. Start with BDT 500,001 to see every approval step.'],
      ['Document analyst', 'Check the documents', 'Verify the file or return it with a note. The officer can respond and resubmit for a new check.'],
      ['Credit reviewer', 'Review the request', 'Decline to close the case, or approve. Up to BDT 500,000, approval is final. Larger amounts go to a manager.'],
      ['Branch manager', 'Record a final decision', 'Approve or decline the higher-value request. Open Decisions to see the full timeline.'],
    ].map(([actor, title, copy], i) => <article key={actor}>
      <span className="avatar">{i + 1}</span><div><small>{actor}</small><h3>{title}</h3><p>{copy}</p></div>
    </article>)}
    <div className="row"><button className="primary" onClick={onBack}>View applications</button>
      <a href="https://github.com/tawsif113/LoanDesk/blob/main/backend/src/main/resources/processes/loan-origination.bpmn20.xml" target="_blank" rel="noreferrer">View BPMN <ArrowUpRight/></a>
    </div>
  </section>
}

createRoot(document.getElementById('root')!).render(<Workspace/>)
