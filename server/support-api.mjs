import { SupportSession } from './session-tools.mjs';

const sessions = new Map();
const ttl = 30 * 60 * 1000;
const maxSessions = 100;
const maxBody = 1_450_000;

function pruneSessions() {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now - session.lastTouched > ttl) { session.end(); sessions.delete(id); }
  }
}
setInterval(pruneSessions, 60_000).unref();

async function readJson(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) throw Object.assign(new Error('JSON request required.'), { status: 415 });
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBody) throw Object.assign(new Error('Request too large.'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw Object.assign(new Error('Invalid JSON request.'), { status: 400 }); }
}

export async function handleSupportApi(request, response) {
  response.setHeader('Content-Type', 'application/json');
  response.setHeader('Cache-Control', 'no-store');
  const reply = (status, value) => { if (!response.destroyed) response.writeHead(status).end(JSON.stringify(value)); };
  try {
    pruneSessions();
    const path = new URL(request.url, 'http://localhost').pathname;
    if (path === '/api/support/sessions' && request.method === 'POST') {
      if (sessions.size >= maxSessions) return reply(503, { error: 'Too many active demo sessions.' });
      const { mode } = await readJson(request);
      if (!['mock', 'live'].includes(mode)) return reply(400, { error: 'Invalid provider.' });
      const session = new SupportSession({ mode });
      sessions.set(session.id, session);
      return reply(201, session.snapshot());
    }
    const match = path.match(/^\/api\/support\/sessions\/([\w-]+)(?:\/(tools))?$/);
    if (!match) return reply(404, { error: 'Unknown support endpoint.' });
    const [, id, action] = match;
    const session = sessions.get(id);
    if (!session) return reply(404, { error: 'Support session expired. Start a new session.' });
    session.lastTouched = Date.now();
    if (!action && request.method === 'GET') return reply(200, session.snapshot());
    if (!action && request.method === 'DELETE') {
      session.end(); sessions.delete(id); return reply(200, session.snapshot());
    }
    if (action === 'tools' && request.method === 'POST') {
      const { callId, name, args, frame } = await readJson(request);
      if (typeof callId !== 'string' || !/^[\w:.-]{1,120}$/.test(callId) || typeof name !== 'string' || !/^[a-z_]{1,60}$/.test(name) || !args || typeof args !== 'object' || Array.isArray(args) || JSON.stringify(args).length > 8192 || (frame !== undefined && name !== 'capture_evidence')) return reply(400, { error: 'Invalid tool request.' });
      if (response.destroyed) return;
      return reply(200, session.execute({ callId, name, args, frame }));
    }
    return reply(405, { error: 'Method not allowed.' });
  } catch (error) {
    reply(error.status || 500, { error: error.status ? error.message : 'Could not execute support tool.' });
  }
}
