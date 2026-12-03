import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

const defaults = {
  claim_type: 'auto', amount: 2400, deductible: 500,
  policy_active: true, days_since_incident: 3, incident: 'collision',
}
const incidents = {
  auto: [['collision', 'Collision'], ['theft', 'Theft']],
  home: [['water_damage', 'Water damage'], ['theft', 'Theft']],
  health: [['medical_visit', 'Medical visit']],
}

function App() {
  const [form, setForm] = useState(defaults)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function update(name, value) {
    setForm(previous => ({ ...previous, [name]: value }))
    setResult(null)
    setError('')
  }

  async function evaluate(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/claims/evaluate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, amount: Number(form.amount), deductible: Number(form.deductible), days_since_incident: Number(form.days_since_incident) }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail?.[0]?.msg || data.detail || 'Evaluation failed')
      setResult(data)
    } catch (err) {
      setError(String(err.message || err))
    } finally {
      setBusy(false)
    }
  }

  return <div className="shell">
    <header className="topbar"><div className="brand"><div className="brand-icon">◈</div><span>ClaimPath</span><span className="brand-light">/ workflow lab</span></div><div className="top-right"><span className="live-dot" /> LOCAL DEMO <span className="divider" /> NO LLM REQUIRED</div></header>
    <main>
      <section className="intro"><div className="eyebrow">INSURANCE OPERATIONS <span>·</span> OBSERVABILITY DEMO</div><h1>Follow a claim.<br/><em>See every decision.</em></h1><p>Run a deterministic insurance claim through LangGraph. Inspect every validation, policy check, and decision as a trace in Langfuse.</p></section>
      <div className="workspace">
        <section className="panel form-panel"><div className="panel-head"><span className="step-badge">01</span><div><h2>Claim details</h2><p>Adjust the inputs to explore each workflow path.</p></div></div>
          <form onSubmit={evaluate}>
            <div className="field"><label htmlFor="claim_type">Policy type</label><div className="select-wrap"><select id="claim_type" value={form.claim_type} onChange={e => { const type = e.target.value; setForm(previous => ({...previous, claim_type: type, incident: incidents[type][0][0]})); setResult(null) }}><option value="auto">Auto insurance</option><option value="home">Home insurance</option><option value="health">Health insurance</option></select></div></div>
            <div className="field"><label htmlFor="incident">Incident</label><div className="select-wrap"><select id="incident" value={form.incident} onChange={e => update('incident', e.target.value)}>{incidents[form.claim_type].map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></div></div>
            <div className="field-row"><div className="field"><label htmlFor="amount">Claim amount <span>(USD)</span></label><div className="currency-input"><span>$</span><input id="amount" type="number" min="1" max="100000" value={form.amount} onChange={e => update('amount', e.target.value)} required /></div></div><div className="field"><label htmlFor="deductible">Deductible <span>(USD)</span></label><div className="currency-input"><span>$</span><input id="deductible" type="number" min="0" max="100000" value={form.deductible} onChange={e => update('deductible', e.target.value)} required /></div></div></div>
            <div className="field"><label htmlFor="days">Days since incident</label><input id="days" type="number" min="0" max="365" value={form.days_since_incident} onChange={e => update('days_since_incident', e.target.value)} required /></div>
            <label className="toggle-row"><span><strong>Policy is active</strong><small>Turn off to test the early decline path.</small></span><input type="checkbox" checked={form.policy_active} onChange={e => update('policy_active', e.target.checked)} /><i /></label>
            <button className="primary" disabled={busy}>{busy ? 'Evaluating…' : 'Evaluate claim'} <span>→</span></button>
          </form>
        </section>
        <section className="panel result-panel"><div className="panel-head"><span className="step-badge muted">02</span><div><h2>Workflow result</h2><p>The decision and its Langfuse trace appear here.</p></div></div>
          {error && <div className="error">{error}</div>}
          {result ? <div className="result-content"><div className={'status-card ' + result.status}><div className="status-label">CLAIM DECISION</div><div className="status-title">{result.status.replace('_', ' ')}</div><p>{result.reason}</p>{result.status === 'approved' && <div className="payout">Estimated payout <strong>${result.payout_estimate.toLocaleString()}</strong></div>}</div><h3>Execution path</h3><ol className="steps">{result.steps.map((step, index) => <li key={step}><span>{String(index + 1).padStart(2, '0')}</span>{step}<b>Completed</b></li>)}</ol><div className="trace-box"><span className="trace-icon">⌁</span><div><strong>Trace captured</strong><small>{result.trace_id}</small></div></div><a className="trace-link" href={result.trace_url} target="_blank" rel="noreferrer">Open trace in Langfuse <span>↗</span></a></div> : <div className="empty"><div className="empty-icon">◇</div><strong>Ready to trace</strong><p>Enter a claim and run the workflow to see its decision path and trace ID.</p><div className="flow-mini"><span>Validate</span>→<span>Policy</span>→<span>Risk</span>→<span>Decision</span></div></div>}
        </section>
      </div>
      <footer><span>CLAIMPATH LAB</span><span>LangGraph × Langfuse × FastAPI</span><span>Sample rules for integration testing only</span></footer>
    </main>
  </div>
}

createRoot(document.getElementById('root')).render(<App />)
