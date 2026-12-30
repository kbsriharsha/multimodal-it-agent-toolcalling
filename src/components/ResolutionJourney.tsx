import { Check, GitBranch, CircleAlert } from 'lucide-react';
import type { SessionSnapshot } from '../types/support';

interface Props {
  session?: SessionSnapshot;
  active: boolean;
}

export function ResolutionJourney({ session, active }: Props) {
  const enterprise = session?.enterprise;
  const resolved = enterprise?.incident?.state === 'Resolved';
  const escalated = enterprise?.incident?.state === 'Escalated';
  const recoveryReported = session?.recovery?.outcome === 'success' || resolved;
  const milestones = [
    { label: 'Issue understood', complete: Boolean(session?.issue) },
    { label: 'Device recognized', complete: Boolean((session?.device || session?.deviceCandidate) && session.evidence.front && session.evidence.back) },
    { label: 'Employee verified', complete: Boolean(enterprise?.employee) },
    { label: 'CMDB record identified', complete: Boolean(enterprise?.ci) },
    { label: 'Incident created', complete: Boolean(enterprise?.incident) },
    { label: 'Knowledge article retrieved', complete: Boolean(enterprise?.knowledgeArticle) },
    { label: 'Troubleshooting guidance provided', complete: Boolean(session?.guidance?.stepNumbers.length) },
    { label: 'User confirms resolution', complete: Boolean(recoveryReported) },
    { label: 'Incident updated to Resolved', complete: Boolean(resolved) },
  ];
  const completed = milestones.filter((milestone) => milestone.complete).length;
  const nextIndex = active && !escalated ? milestones.findIndex((milestone) => !milestone.complete) : -1;

  return <aside className="journey-panel" aria-label="Resolution Journey">
    <div className="panel-heading"><h2><GitBranch size={18} />Resolution Journey</h2></div>
    <div className="journey-body">
      <ol className="journey-list">
        {milestones.map((milestone, index) => {
          const current = index === nextIndex;
          const status = milestone.complete ? 'complete' : current ? 'current' : 'pending';
          return <li className={`journey-step ${status}`} key={milestone.label} aria-current={current ? 'step' : undefined}>
            <span className="journey-marker" aria-hidden="true">{milestone.complete && <Check size={15} strokeWidth={3} />}</span>
            <span className="journey-label">{milestone.label}<span className="sr-only">, {status}</span></span>
          </li>;
        })}
      </ol>
      {escalated && <div className="journey-escalated" role="status"><CircleAlert size={17} />Escalated to Hardware Support</div>}
      <div className="journey-progress">
        <p>{completed} of {milestones.length} milestones completed</p>
        <progress aria-label="Resolution progress" value={completed} max={milestones.length} />
      </div>
    </div>
  </aside>;
}
