import fixture from '../../../server/servicenow-demo.json';
import type { AssistantEvent, CaptureTarget, RealtimeAIService, ToolInvocation, TranscriptEvent } from '../../types/realtime';
import type { SessionSnapshot, ToolResult } from '../../types/support';
import { cameraFrame } from './cameraFrame';

type Listener<T> = (event: T) => void;

/** Scripted model substitute for local, free tests. It invokes the same public tools as Gemini. */
export class MockRealtimeAIService implements RealtimeAIService {
  readonly mode = 'mock' as const;
  private transcript = new Set<Listener<TranscriptEvent>>();
  private assistant = new Set<Listener<AssistantEvent>>();
  private tools = new Set<Listener<ToolInvocation>>();
  private pending = new Map<string, (result: ToolResult) => void>();
  private microphone?: MediaStream;
  private connected = false;
  private state?: SessionSnapshot;
  private issue = '';

  async connect() {
    this.connected = true;
    this.speak('How can I help you with your corporate watch?');
  }
  async disconnect() {
    this.connected = false;
    for (const finish of this.pending.values()) finish({ ok: false, error: 'Session ended.' });
    this.pending.clear();
    await this.stopMicrophone();
  }
  async startMicrophone() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires a supported browser and secure origin.');
    this.microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
  }
  async stopMicrophone() { this.microphone?.getTracks().forEach((track) => track.stop()); this.microphone = undefined; }

  private speak(text: string) {
    if (!this.connected) return;
    this.transcript.forEach((listener) => listener({ role: 'assistant', text, final: true }));
    this.assistant.forEach((listener) => listener({ text, state: 'ready' }));
  }

  private invoke(name: string, args: Record<string, unknown>, frame?: ToolInvocation['frame']): Promise<ToolResult> {
    if (!this.connected) return Promise.resolve({ ok: false, error: 'Session ended.' });
    const callId = crypto.randomUUID();
    return new Promise((resolve) => {
      this.pending.set(callId, resolve);
      this.tools.forEach((listener) => listener({ callId, name, args, frame }));
    });
  }

  respondToTool(callId: string, result: ToolResult, state?: SessionSnapshot) {
    if (state) this.state = state;
    const finish = this.pending.get(callId);
    this.pending.delete(callId);
    finish?.(result);
  }

  private handle(result: ToolResult): boolean {
    if (result.ok) return true;
    this.speak(result.error ?? 'The tool could not complete.');
    return false;
  }

  async sendText(text: string) {
    if (!this.connected) throw new Error('Support session is not connected.');
    this.transcript.forEach((listener) => listener({ role: 'user', text, final: true }));
    if (!this.issue) {
      this.issue = text;
      if (!this.handle(await this.invoke('record_issue', { issue: text }))) return;
      this.speak('I can help. Enable the camera and capture both sides of the watch.');
      return;
    }
    if (!this.state?.deviceCandidate) { this.speak('Please capture both watch photos first.'); return; }
    if (!this.state.device) {
      if (/^(?:yes|correct|confirm)/i.test(text)) {
        if (this.handle(await this.invoke('confirm_device', { model: this.state.deviceCandidate.model }))) this.speak('Thanks for confirming your watch. What is your employee ID?');
      } else {
        const model = text.match(/\b(?:coros\s+)?pace\s*[- ]?(?:2|3|4|pro)\b/i)?.[0];
        if (model && this.handle(await this.invoke('identify_device', { model, source: 'employee' }))) this.speak(`Please confirm ${model}.`);
        else this.speak('Please confirm or correct the watch model.');
      }
      return;
    }
    if (!this.state.enterprise.incident) {
      const employeeId = text.match(/\b(?:EMP\s*)?\d{4}\b/i)?.[0]?.replace(/\s/g, '');
      if (!employeeId && !this.state.enterprise.employee) { this.speak('Please enter your employee ID.'); return; }
      if (employeeId && !this.handle(await this.invoke('verify_employee', { employeeId }))) return;
      if (!this.handle(await this.invoke('lookup_ci', {}))) return;
      if (!this.handle(await this.invoke('verify_asset_assignment', {}))) return;
      if (!this.handle(await this.invoke('create_incident', { issue: this.issue }))) return;
      const knowledge = await this.invoke('search_knowledge', { issue: this.issue });
      if (!this.handle(knowledge)) return;
      const steps = this.state?.enterprise.troubleshootingSteps;
      const article = this.state?.enterprise.knowledgeArticle;
      if (steps?.[0] && article) {
        this.speak(steps[0]);
        await this.invoke('record_guidance', { articleNumber: article.number, stepNumbers: [1] });
      }
      return;
    }
    if (/\b(?:still not working|escalate|didn't work|failed)\b/i.test(text)) {
      if (!this.handle(await this.invoke('report_recovery', { outcome: 'failure' }))) return;
      const escalated = await this.invoke('escalate_incident', { reason: text });
      if (this.handle(escalated)) this.speak(escalated.message ?? 'Incident escalated.');
    } else if (/\b(?:works now|working now|it works|fixed|turned on)\b/i.test(text)) {
      if (this.handle(await this.invoke('report_recovery', { outcome: 'success' }))) this.speak('Great! Show the powered-on screen and capture it.');
    } else this.speak('Did the recovery step work?');
  }

  async captureMock(image: Blob, view: CaptureTarget) {
    const captured = await this.invoke('capture_evidence', { view, observation: `Scripted ${view} watch evidence`, physicalWatch: true, ...(view === 'powered_on' ? { activeDisplayVisible: true } : {}) }, await cameraFrame(image));
    if (!this.handle(captured)) return;
    if (view === 'front') this.speak('Front photo captured. Please show the back.');
    if (view === 'back') {
      const identified = await this.invoke('identify_device', { model: fixture.asset.model, serialNumber: fixture.asset.serialNumber, source: 'visual' });
      if (this.handle(identified)) this.speak(`It looks like a ${fixture.asset.model}. Can you confirm the model?`);
    }
    if (view === 'powered_on') {
      const resolved = await this.invoke('resolve_incident', {});
      if (this.handle(resolved)) this.speak(resolved.message ?? 'Incident resolved.');
    }
  }

  onTranscript(callback: Listener<TranscriptEvent>) { this.transcript.add(callback); return () => { this.transcript.delete(callback); }; }
  onAssistantResponse(callback: Listener<AssistantEvent>) { this.assistant.add(callback); return () => { this.assistant.delete(callback); }; }
  onToolCall(callback: Listener<ToolInvocation>) { this.tools.add(callback); return () => { this.tools.delete(callback); }; }
  onError(_callback: Listener<string>) { return () => {}; }
}
