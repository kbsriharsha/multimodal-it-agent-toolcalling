import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE || chromium.executablePath() });
try {
  const page = await browser.newPage();
  let tokenRequests = 0;
  await page.route('**/api/gemini/token', async (route) => {
    tokenRequests += 1;
    await route.fulfill(tokenRequests === 1
      ? { status: 503, json: { error: 'Set GEMINI_API_KEY in .env.local to enable Gemini Live.' } }
      : { status: 200, json: { token: 'auth_tokens/test', model: 'gemini-3.8-live' } });
  });
  await page.addInitScript(() => {
    const NativeWebSocket = window.WebSocket;
    window.geminiSocketMode = 'spending-cap';
    window.geminiSetupSent = false;
    window.WebSocket = class {
      constructor(url, protocols) {
        if (!String(url).includes('generativelanguage.googleapis.com')) return new NativeWebSocket(url, protocols);
        setTimeout(() => this.onopen?.(new Event('open')), 0);
      }
      send() {
        window.geminiSetupSent = true;
        if (window.geminiSocketMode === 'spending-cap') setTimeout(() => this.onclose?.(new CloseEvent('close', { code: 1011, reason: 'Your project has exceeded its monthly spending cap.' })), 0);
      }
      close() {}
    };
  });
  await page.goto(process.env.SMOKE_BASE_URL || 'http://127.0.0.1:5174/');
  const start = page.getByRole('button', { name: 'Start support session', exact: true });
  await start.click();
  await page.getByRole('alert').getByText('Set GEMINI_API_KEY', { exact: false }).waitFor();
  assert.ok(await start.isEnabled());
  await start.click();
  await page.getByRole('alert').getByText(/exceeded its monthly spending cap/).waitFor();
  assert.ok(await start.isEnabled());
  await page.locator('.conversation-panel .status-pill').getByText('Offline', { exact: true }).waitFor();
  await page.evaluate(() => { window.geminiSocketMode = 'hang'; window.geminiSetupSent = false; });
  await page.clock.install();
  await start.click();
  await page.waitForFunction(() => window.geminiSetupSent);
  await page.clock.fastForward(31_000);
  await page.getByRole('alert').getByText(/Gemini Live connection timed out/).waitFor();
  assert.ok(await start.isEnabled());
  console.log('PASS: missing key, provider spending cap, and stalled WebSocket setup show errors and unblock retry');
} finally {
  await browser.close();
}
