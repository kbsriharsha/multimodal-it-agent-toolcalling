export type ActionState = 'running' | 'complete' | 'failed';

export interface AssetContext {
  assetId: string;
  model: string;
  serialNumber: string;
  assignedUser: string;
  status: string;
  warrantyStatus: string;
}
export interface CIContext { name: string; className: string; sysId?: string; operationalStatus?: string; }
export interface KnowledgeArticle { number: string; title: string; confidence: number; summary: string; }
export interface IncidentContext { number: string; state: 'In Progress' | 'Resolved' | 'Escalated'; assignmentGroup?: string; escalationReason?: string; }
export interface ResolutionContext { code: string; notes: string; }
export interface AgentAction { id: string; label: string; state: ActionState; timestamp: string; durationMs?: number; args?: Record<string, unknown>; result?: Record<string, unknown>; }
