import { createServer } from 'node:http';
import { GoogleGenAI } from '@google/genai';
import { handleSupportApi } from './support-api.mjs';

const port = Number(process.env.GEMINI_TOKEN_PORT || 3003);
const model = process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live';

const server = createServer(async (request, response) => {
  // The demo is intentionally loopback-only. Reject browser requests from other sites.
  if (request.headers.origin) {
    let local = false;
    try { local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.headers.origin).hostname); } catch { /* Invalid origin. */ }
    if (!local) { response.writeHead(403).end(); return; }
  }
  if (request.url?.startsWith('/api/support/')) {
    await handleSupportApi(request, response);
    return;
  }
  if (request.url !== '/api/gemini/token' || request.method !== 'POST') {
    response.writeHead(404).end();
    return;
  }
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json');

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'replace-with-your-ai-studio-api-key') {
    response.writeHead(503).end(JSON.stringify({ error: 'Set GEMINI_API_KEY in .env.local to enable Gemini Live.' }));
    return;
  }

  try {
    const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60 * 1000).toISOString(),
      },
    });
    if (!token.name) throw new Error('Gemini did not return a Live token.');
    response.writeHead(200).end(JSON.stringify({ token: token.name, model }));
  } catch (error) {
    console.error('Gemini token request failed:', error instanceof Error ? error.name : 'Unknown error');
    response.writeHead(502).end(JSON.stringify({ error: 'Unable to create a Gemini Live session token. Check the server log and API key.' }));
  }
});

server.listen(port, '127.0.0.1', () => console.log(`Demo API listening on http://127.0.0.1:${port}`));
