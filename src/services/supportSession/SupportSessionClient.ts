import type { ToolInvocation } from '../../types/realtime';
import type { SessionSnapshot, ToolExecution } from '../../types/support';

async function request<T>(url: string, options: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, cache: 'no-store', signal: options.signal ?? AbortSignal.timeout(15_000) });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'Support request failed.');
  return value as T;
}

export class SupportSessionClient {
  private id?: string;

  async start(mode: 'mock' | 'live'): Promise<SessionSnapshot> {
    const state = await request<SessionSnapshot>('/api/support/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }) });
    this.id = state.id;
    return state;
  }

  execute(tool: ToolInvocation): Promise<ToolExecution> {
    if (!this.id) throw new Error('Start a support session first.');
    return request(`/api/support/sessions/${this.id}/tools`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(tool) });
  }

  status(): Promise<SessionSnapshot> {
    if (!this.id) throw new Error('Start a support session first.');
    return request(`/api/support/sessions/${this.id}`, { method: 'GET' });
  }

  async end(): Promise<void> {
    if (!this.id) return;
    const id = this.id;
    this.id = undefined;
    await request(`/api/support/sessions/${id}`, { method: 'DELETE', keepalive: true });
  }
}
