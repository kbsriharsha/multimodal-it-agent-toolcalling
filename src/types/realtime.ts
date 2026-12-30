import type { ToolResult, SessionSnapshot } from './support';

export interface TranscriptEvent { id?: string; role: 'user' | 'assistant'; text: string; final: boolean; }
export interface AssistantEvent { text: string; state: 'speaking' | 'thinking' | 'ready'; }
export type DeviceSide = 'front' | 'back';
export type CaptureTarget = DeviceSide | 'powered_on';
export interface CameraFrame { id: string; capturedAt: number; data: string; }
export interface ToolInvocation { callId: string; name: string; args: Record<string, unknown>; frame?: CameraFrame; }
export interface RealtimeAIService {
  readonly mode: 'mock' | 'live';
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  startMicrophone(): Promise<void>;
  stopMicrophone(): Promise<void>;
  sendText(text: string): Promise<void>;
  sendCameraFrame?(image: Blob, signal: AbortSignal): Promise<void>;
  captureMock?(image: Blob, view: CaptureTarget): Promise<void>;
  setCameraEnabled?(enabled: boolean): void;
  onTranscript(callback: (event: TranscriptEvent) => void): () => void;
  onAssistantResponse(callback: (event: AssistantEvent) => void): () => void;
  onToolCall(callback: (event: ToolInvocation) => void): () => void;
  onConnectionClosed?(callback: (message: string) => void): () => void;
  onError(callback: (message: string) => void): () => void;
  respondToTool(callId: string, result: ToolResult, state?: SessionSnapshot): void;
}
