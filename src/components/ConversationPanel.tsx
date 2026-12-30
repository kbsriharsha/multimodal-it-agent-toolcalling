import { Camera, Mic, MicOff, Phone, PhoneOff, RotateCcw, Send } from 'lucide-react';
import { useState } from 'react';
import type { SupportState } from '../types/support';
import type { CaptureTarget } from '../types/realtime';
import { CameraPanel } from './CameraPanel';
import { Transcript } from './Transcript';

interface Props {
  state: SupportState;
  connected: boolean;
  connecting: boolean;
  ended: boolean;
  listening: boolean;
  assistantMode: 'speaking' | 'thinking' | 'ready';
  live: boolean;
  onStart: () => void;
  onSend: (text: string) => void;
  onCameraState: (enabled: boolean) => void;
  onFrame: (blob: Blob, target: CaptureTarget | null, signal: AbortSignal) => Promise<void>;
  onMicrophone: () => void;
  onEnd: () => void;
  onReset: () => void;
}

const evidenceLabels = { front: 'Front', back: 'Back', powered_on: 'Powered-on screen' };

export function ConversationPanel({ state, connected, connecting, ended, listening, assistantMode, live, onStart, onSend, onFrame, onCameraState, onMicrophone, onEnd, onReset }: Props) {
  const [draft, setDraft] = useState('');
  const session = state.session;
  const captures = (['front', 'back', 'powered_on'] as const).filter((target) => session?.evidence[target]);
  const active = connected && !ended;
  const terminal = session?.enterprise.incident?.state === 'Resolved' || session?.enterprise.incident?.state === 'Escalated';
  const bothViews = Boolean(session?.evidence.front && session.evidence.back);
  const mockTarget: CaptureTarget | null = live || terminal ? null : !session?.evidence.front ? 'front' : !session.evidence.back ? 'back' : session.recovery?.outcome === 'success' && (!session.evidence.powered_on || Date.parse(session.evidence.powered_on.capturedAt) < session.recovery.reportedAt) ? 'powered_on' : null;
  const lastResult = session?.actions.at(-1)?.result;
  const instruction = String(lastResult?.error ?? lastResult?.message ?? 'Tell the assistant what is happening with your watch.');
  const status = ended ? 'Ended' : connecting ? 'Connecting' : !active ? 'Offline' : assistantMode === 'speaking' ? 'Speaking' : assistantMode === 'thinking' ? 'Thinking' : listening ? 'Listening' : 'Connected';
  const submit = () => { if (draft.trim() && active && !terminal) { onSend(draft.trim()); setDraft(''); } };

  return <main className="conversation-panel">
    <div className="panel-heading"><h2>Live support call</h2><span className={`status-pill ${active ? 'online' : ''}`}><i />{status}</span></div>
    <div className="conversation-body">
      <div className="call-controls">
        {!active ? <button className="button call-start" disabled={connecting} onClick={ended ? onReset : onStart}><Phone size={21} />{ended ? 'Start new session' : 'Start support session'}</button> : <button className={`button ${listening ? 'selected' : ''}`} onClick={onMicrophone}>{listening ? <MicOff size={21} /> : <Mic size={21} />}{listening ? 'Mute microphone' : 'Enable microphone'}</button>}
        <button className="button" disabled={!active} onClick={onEnd}><PhoneOff size={21} />End session</button>
        <button className="button" onClick={onReset}><RotateCcw size={21} />New session</button>
      </div>
      {active ? <CameraPanel target={mockTarget} live={live} onFrame={onFrame} onCameraState={onCameraState} /> : <div className="camera-stage"><div className="camera-placeholder"><Camera size={32} /><span>Camera preview</span><small>{ended ? 'Call ended' : 'Start a session to enable camera'}</small></div></div>}
      {session && captures.length > 0 && <section className="evidence-section" aria-label="Captured watch photos">
        <div className="captured-photos">
          {captures.map((target) => <figure key={target}>
            <img src={session.evidence[target]?.preview} alt={`Captured ${evidenceLabels[target].toLowerCase()}`} />
            <figcaption>{evidenceLabels[target]}</figcaption>
          </figure>)}
        </div>
      </section>}
      {!session?.device && session?.deviceCandidate && <div className="observed"><span>{session.deviceCandidate.source === 'employee' ? 'EMPLOYEE PROVIDED' : 'DETECTED'} · AWAITING CONFIRMATION</span>{session.deviceCandidate.model}</div>}
      {session?.device && <div className="observed"><span>CONFIRMED DEVICE</span>{session.device.model}{session.device.serialNumber && <code>{session.device.serialNumber}</code>}</div>}
      {session && active && <p className="workflow-instruction" role="status">{instruction}</p>}
      {state.error && <p className="inline-error" role="alert">{state.error}</p>}
      <div className="transcript-heading"><h3>Conversation</h3>{!live && <span>Scripted demo · Employee ID EMP1001</span>}</div>
      {state.messages.length ? <Transcript messages={state.messages} /> : <div className="transcript-empty">{ended ? 'Support session ended.' : 'Conversation will appear here.'}</div>}
      {active && !terminal && <div className="quick-actions">
        {!state.messages.some((message) => message.role === 'user') && <button className="suggestion" onClick={() => onSend("My corporate watch won't turn on.")}>Watch won't turn on</button>}
        {bothViews && session?.deviceCandidate && !session.device && <><button className="suggestion" onClick={() => onSend('Yes, that is correct.')}>Confirm model</button><button className="suggestion" onClick={() => onSend('No, that is not correct.')}>Correct model</button></>}
        {session?.device && !session.enterprise.employee && <button className="suggestion" onClick={() => onSend('My employee ID is EMP1001.')}>EMP1001</button>}
        {session?.enterprise.incident?.state === 'In Progress' && <><button className="suggestion" onClick={() => onSend('It works now.')}>It works now</button><button className="suggestion" onClick={() => onSend('Still not working.')}>Still not working</button></>}
        {session?.actions.at(-1)?.state === 'failed' && <button className="suggestion" onClick={() => onSend('Recheck the back of the watch.')}>Recheck the watch</button>}
      </div>}
      {ended && <div className="ended-note">Support session ended</div>}
    </div>
    <form className="composer" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <input aria-label="Message the assistant" placeholder="Type a message…" value={draft} disabled={!active || terminal} onChange={(event) => setDraft(event.target.value)} />
      <button type="submit" className="button send" disabled={!active || terminal || !draft.trim()}><Send size={16} />Send</button>
    </form>
  </main>;
}
