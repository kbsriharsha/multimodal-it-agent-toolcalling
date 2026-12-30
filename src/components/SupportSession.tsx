import { ConversationPanel } from './ConversationPanel';
import { EnterpriseContextPanel } from './EnterpriseContextPanel';
import { ResolutionJourney } from './ResolutionJourney';
import { useSupportSession } from '../state/useSupportSession';

export function SupportSession({ onReset }: { onReset: () => void }) {
  const session = useSupportSession();
  return <div className="app-shell">
    <header className="global-header">
      <div className="brand"><span className="brand-mark">IT</span><div><h1>IoT Watch Triage</h1><small>Gemini Live · Agent-driven tool calls</small></div></div>
      <div className="header-right"><span className="connection-dot" />{session.live ? 'GEMINI LIVE' : 'SCRIPTED AI'}<span className="header-tag">JSON BACKEND</span></div>
    </header>
    <div className="workspace-grid">
      <ConversationPanel state={session.state} connected={session.connected} connecting={session.connecting} ended={session.ended} listening={session.listening} assistantMode={session.assistantMode} live={session.live} onStart={() => void session.start()} onSend={(text) => void session.send(text)} onFrame={session.handleFrame} onCameraState={session.cameraState} onMicrophone={() => void session.microphone()} onEnd={session.end} onReset={onReset} />
      <EnterpriseContextPanel state={session.state} />
      <ResolutionJourney session={session.state.session} active={session.connected && !session.ended} />
    </div>
  </div>;
}
