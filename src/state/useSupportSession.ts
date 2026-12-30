import { useCallback, useEffect, useRef, useState } from 'react';
import { GeminiLiveService } from '../services/realtimeAI/GeminiLiveService';
import { MockRealtimeAIService } from '../services/realtimeAI/MockRealtimeAIService';
import { SupportSessionClient } from '../services/supportSession/SupportSessionClient';
import type { AssistantEvent, CaptureTarget, RealtimeAIService, TranscriptEvent } from '../types/realtime';
import type { Message, SessionSnapshot, SupportState, ToolResult } from '../types/support';
import type { AgentAction } from '../types/serviceNow';

const clock = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const createRealtime = (): RealtimeAIService => import.meta.env.VITE_REALTIME_PROVIDER === 'gemini' ? new GeminiLiveService() : new MockRealtimeAIService();

export function useSupportSession() {
  const [state, setState] = useState<SupportState>({ messages: [], pendingActions: [] });
  const [realtime] = useState(createRealtime);
  const [client] = useState(() => new SupportSessionClient());
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [ended, setEnded] = useState(false);
  const [listening, setListening] = useState(false);
  const [assistantMode, setAssistantMode] = useState<AssistantEvent['state']>('ready');
  const closing = useRef(false);
  const snapshot = useRef<SessionSnapshot>();

  const reportError = useCallback((error: unknown) => {
    if (!closing.current) setState((previous) => ({ ...previous, error: error instanceof Error ? error.message : String(error) }));
  }, []);

  const applySnapshot = useCallback((next: SessionSnapshot, error?: string) => {
    if (closing.current) return;
    const previous = snapshot.current;
    if (previous && previous.id === next.id && next.revision < previous.revision) return;
    snapshot.current = next;
    setState((current) => ({ ...current, session: next, error, pendingActions: current.pendingActions.filter((action) => !next.actions.some((completed) => completed.id === action.id)) }));
  }, []);

  const end = useCallback(() => {
    closing.current = true;
    setEnded(true); setConnected(false); setConnecting(false); setListening(false); setAssistantMode('ready');
    setState((current) => ({ ...current, pendingActions: [] }));
    void realtime.disconnect().catch(() => undefined);
    void client.end().catch(() => undefined);
  }, [realtime, client]);

  useEffect(() => {
    closing.current = false;
    const offTranscript = realtime.onTranscript((event: TranscriptEvent) => {
      if (closing.current) return;
      const message: Message = { id: event.id ?? crypto.randomUUID(), role: event.role, text: event.text, time: clock() };
      setState((current) => ({ ...current, messages: current.messages.some((item) => item.id === message.id)
        ? current.messages.map((item) => item.id === message.id ? { ...item, text: message.text } : item)
        : [...current.messages, message] }));
    });
    const offAssistant = realtime.onAssistantResponse((event) => { if (!closing.current) setAssistantMode(event.state); });
    const offError = realtime.onError(reportError);
    const offClosed = realtime.onConnectionClosed?.((message) => { reportError(message); end(); });
    const offTools = realtime.onToolCall(async (tool) => {
      if (closing.current) return;
      const running: AgentAction = { id: tool.callId, label: tool.name, args: tool.args, state: 'running', timestamp: new Date().toISOString() };
      setState((current) => current.pendingActions.some((action) => action.id === tool.callId) || current.session?.actions.some((action) => action.id === tool.callId) ? current : { ...current, pendingActions: [...current.pendingActions, running] });
      try {
        const execution = await client.execute(tool);
        if (closing.current) return;
        applySnapshot(execution.state, execution.result.ok ? undefined : execution.result.error);
        realtime.respondToTool(tool.callId, execution.result, snapshot.current);
      } catch (error) {
        if (closing.current) return;
        // A request may fail after the backend has committed. Read the actual state before reporting failure.
        try {
          const latest = await client.status();
          const completed = latest.actions.find((action) => action.id === tool.callId);
          if (completed?.result) {
            const result = completed.result as ToolResult;
            applySnapshot(latest, result.ok ? undefined : result.error);
            realtime.respondToTool(tool.callId, result, snapshot.current);
            return;
          }
        } catch { /* The backend may be unavailable. Preserve the actual request failure. */ }
        if (closing.current) return;
        const message = error instanceof Error ? error.message : 'Tool request failed.';
        setState((current) => ({ ...current, error: message, pendingActions: current.pendingActions.map((action) => action.id === tool.callId ? { ...action, state: 'failed', result: { ok: false, error: message } } : action) }));
        realtime.respondToTool(tool.callId, { ok: false, error: message }, snapshot.current);
      }
    });
    return () => {
      closing.current = true;
      offTranscript(); offAssistant(); offError(); offTools(); offClosed?.();
      void realtime.disconnect().catch(() => undefined);
      void client.end().catch(() => undefined);
    };
  }, [realtime, client, applySnapshot, reportError, end]);

  const start = async () => {
    if (closing.current || connecting || connected) return;
    setConnecting(true);
    snapshot.current = undefined;
    setState({ messages: [], pendingActions: [] });
    try {
      const initial = await client.start(realtime.mode);
      if (closing.current) { await client.end(); return; }
      applySnapshot(initial);
      await realtime.connect();
      if (closing.current) { await realtime.disconnect(); return; }
      setConnected(true);
      if (realtime.mode === 'live') {
        try {
          await realtime.startMicrophone();
          if (closing.current) await realtime.stopMicrophone();
          else setListening(true);
        } catch (error) { reportError(error); }
      }
    } catch (error) {
      await client.end().catch(() => undefined);
      await realtime.disconnect().catch(() => undefined);
      reportError(error);
    } finally { if (!closing.current) setConnecting(false); }
  };

  const handleFrame = useCallback(async (image: Blob, target: CaptureTarget | null, signal: AbortSignal) => {
    if (closing.current || signal.aborted) return;
    if (realtime.mode === 'mock' && target) await realtime.captureMock?.(image, target);
    else await realtime.sendCameraFrame?.(image, signal);
  }, [realtime]);

  const cameraState = useCallback((enabled: boolean) => { realtime.setCameraEnabled?.(enabled); }, [realtime]);

  const send = async (text: string) => {
    if (!connected || closing.current) return;
    try { await realtime.sendText(text); }
    catch (error) { reportError(error); }
  };

  const microphone = async () => {
    if (closing.current) return;
    try {
      if (listening) { await realtime.stopMicrophone(); setListening(false); }
      else { await realtime.startMicrophone(); if (closing.current) await realtime.stopMicrophone(); else setListening(true); }
    } catch (error) { reportError(error); }
  };

  return { state, connected, connecting, ended, listening, assistantMode, live: realtime.mode === 'live', start, send, handleFrame, cameraState, microphone, end };
}
