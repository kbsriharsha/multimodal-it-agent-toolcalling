import { useEffect, useRef } from 'react';
import { Database, Terminal } from 'lucide-react';
import type { AgentAction } from '../types/serviceNow';
import type { EnterpriseContext, SupportState } from '../types/support';

function summarize(action: AgentAction) {
  const result = action.result as (Partial<EnterpriseContext> & { error?: string }) | undefined;
  if (!result) return '';
  if (result.error) return result.error;
  if (result.employee) return `${result.employee.name} (${result.employee.id}) verified`;
  if (result.ci) return `Found CI ${result.ci.name}`;
  if (result.asset) return `Matched ${result.asset.assetId} · Assigned to ${result.asset.assignedUser}`;
  if (result.knowledgeArticle) return `${result.knowledgeArticle.number} · ${result.knowledgeArticle.title}`;
  if (result.incident) return `${result.incident.number} · ${result.incident.state}`;
  if (typeof (result as { message?: string }).message === 'string') return (result as { message: string }).message;
  return JSON.stringify(result);
}

export function EnterpriseContextPanel({ state }: { state: SupportState }) {
  const { employee, asset, ci, knowledgeArticle, incident, resolution } = state.session?.enterprise ?? {};
  const completed = state.session?.actions ?? [];
  const actions = [...completed, ...state.pendingActions.filter((action) => !completed.some((item) => item.id === action.id))];
  const trace = useRef<HTMLDivElement>(null);
  useEffect(() => { if (trace.current) trace.current.scrollTop = trace.current.scrollHeight; }, [actions]);
  const running = actions.some((action) => action.state === 'running');
  return <aside className="enterprise-panel">
    <div className="panel-heading"><h2><Database size={18} />ServiceNow · CMDB & incident</h2><span className="status-pill">DEMO BACKEND</span></div>
    <div className="enterprise-body">
      <section>
        <h3>Identity & configuration item</h3>
        <dl className="record">
          <div><dt>Employee</dt><dd>{employee ? `${employee.name} (${employee.id})` : 'Awaiting verification'}{employee && <span className="success"> ✓ Verified</span>}</dd></div>
          <div><dt>CI name</dt><dd>{ci?.name ?? 'Awaiting lookup'}</dd></div>
          <div><dt>Class</dt><dd>{ci?.className ?? '—'}</dd></div>
          <div><dt>Serial</dt><dd>{asset?.serialNumber ?? '—'}</dd></div>
          <div><dt>Asset / assignment</dt><dd>{asset ? `${asset.assetId} · ${asset.assignedUser}` : '—'}{asset && <span className="success"> ✓ Matched</span>}</dd></div>
          <div><dt>Operational status</dt><dd>{ci?.operationalStatus ?? '—'}</dd></div>
        </dl>
      </section>
      <section>
        <h3><Terminal size={16} /> Live tool call trace <span className="trace-count">{actions.length} calls</span></h3>
        <div className="tool-trace" ref={trace} role="log" aria-label="Agent tool call trace">
          {!actions.length && <div className="trace-empty">Waiting for the agent to call a tool…</div>}
          {actions.map((action) => <div className="trace-entry" key={action.id}>
            <div className="trace-call"><span className="success">› </span><span className="tool-name">{action.label}</span> <span className="trace-args">{JSON.stringify(action.args ?? {})}{action.durationMs !== undefined && ` · ${action.durationMs} ms`}</span></div>
            <div className={`trace-result ${action.state}`}><span>↳ </span>{action.state === 'running' ? 'Calling backend…' : action.state === 'failed' ? 'ERROR ' : '200 OK '}{action.result && <span className="result-json">{summarize(action)}</span>}</div>
            {action.result && <details className="raw-response"><summary>JSON response</summary><pre>{JSON.stringify(action.result, null, 2)}</pre></details>}
          </div>)}
          <div className="trace-status"><span className={running ? 'success' : ''}>●</span> {running ? 'TOOL CALL IN PROGRESS' : 'STREAM IDLE'}</div>
        </div>
      </section>
      <section>
        <h3>Knowledge & incident</h3>
        <dl className="record">
          <div><dt>Knowledge</dt><dd>{knowledgeArticle ? `${knowledgeArticle.number} · ${knowledgeArticle.title}` : '—'}</dd></div>
          <div><dt>Incident</dt><dd>{incident?.number ?? '—'}</dd></div>
          <div><dt>State</dt><dd className={incident?.state === 'Resolved' ? 'success' : ''}>{incident?.state ?? '—'}</dd></div>
          {incident?.assignmentGroup && <div><dt>Assignment group</dt><dd>{incident.assignmentGroup}</dd></div>}
          {resolution && <div><dt>Resolution</dt><dd>{resolution.code} · {resolution.notes}</dd></div>}
        </dl>
        {state.session?.enterprise.troubleshootingSteps && <ol className="steps">{state.session.enterprise.troubleshootingSteps.map((step) => <li key={step}>{step}</li>)}</ol>}
      </section>
    </div>
  </aside>;
}
