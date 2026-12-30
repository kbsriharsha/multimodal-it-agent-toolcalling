import type { AgentAction, AssetContext, CIContext, IncidentContext, KnowledgeArticle, ResolutionContext } from './serviceNow';
import type { CaptureTarget } from './realtime';

export interface Message { id: string; role: 'user' | 'assistant' | 'system'; text: string; time: string; }
export interface RecognizedDevice { model: string; serialNumber?: string; source: 'visual' | 'employee'; }
export interface EnterpriseContext {
  employee?: { id: string; name: string };
  asset?: AssetContext;
  ci?: CIContext;
  knowledgeArticle?: KnowledgeArticle;
  troubleshootingSteps?: string[];
  incident?: IncidentContext;
  resolution?: ResolutionContext;
}
export interface EvidencePhoto { id: string; capturedAt: string; preview: string; observation: string; }
export interface SessionSnapshot {
  id: string;
  mode: 'mock' | 'live';
  revision: number;
  ended: boolean;
  actions: AgentAction[];
  enterprise: EnterpriseContext;
  deviceCandidate?: RecognizedDevice;
  device?: RecognizedDevice;
  evidence: Partial<Record<CaptureTarget, EvidencePhoto>>;
  issue?: { description: string; recordedAt: number };
  guidance?: { articleNumber: string; stepNumbers: number[]; providedAt: number };
  recovery?: { outcome: 'success' | 'failure'; reportedAt: number };
}
export interface ToolResult { ok: boolean; message?: string; error?: string; missing?: string[]; [key: string]: unknown; }
export interface ToolExecution { result: ToolResult; state: SessionSnapshot; }
export interface SupportState {
  session?: SessionSnapshot;
  messages: Message[];
  pendingActions: AgentAction[];
  error?: string;
}
