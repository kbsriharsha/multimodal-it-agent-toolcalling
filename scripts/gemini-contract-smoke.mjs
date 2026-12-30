import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE || chromium.executablePath(), args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
try {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
  const page = await context.newPage();
  const issues = [];
  const toolRequests = [];
  const supportRequests = [];
  page.on('pageerror', (error) => issues.push(error.message));
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/support')) supportRequests.push(path);
    if (path.endsWith('/tools')) toolRequests.push(request.postDataJSON().name);
  });
  await page.route('**/tools', async (route) => {
    // Show the real in-flight UI state while the actual local tool request is pending.
    if (route.request().postDataJSON().name === 'verify_employee') await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });
  await page.goto(process.env.SMOKE_BASE_URL || 'http://127.0.0.1:5174/');
  await page.evaluate(async () => {
    const resource = performance.getEntriesByType('resource').find((entry) => new URL(entry.name).pathname === '/src/services/realtimeAI/GeminiLiveService.ts');
    const { GeminiLiveService } = await import(resource?.name ?? '/src/services/realtimeAI/GeminiLiveService.ts');
    window.liveInputs = [];
    window.liveFrames = [];
    window.toolResponses = [];
    GeminiLiveService.prototype.connect = async function () {
      window.agent = this;
      this.backgroundTools = new Set(['capture_evidence', 'verify_employee', 'lookup_ci', 'verify_asset_assignment', 'search_knowledge', 'record_issue', 'record_guidance']);
      this.session = {
        sendRealtimeInput: (input) => { window.liveInputs.push(input); if (input.video) window.liveFrames.push({ data: input.video.data, at: Date.now() }); },
        sendToolResponse: (response) => window.toolResponses.push(...response.functionResponses),
        close() {},
      };
      this.connected = true;
    };
    GeminiLiveService.prototype.startMicrophone = async function () {};
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const journey = page.getByRole('complementary', { name: 'Resolution Journey' });
  const trace = page.getByRole('log', { name: 'Agent tool call trace' });
  const progress = async (count) => { await journey.getByText(`${count} of 9 milestones completed`, { exact: true }).waitFor(); };
  let sequence = 0;
  async function launch(name, args = {}) {
    const id = `tool-${++sequence}`;
    const before = await page.evaluate(({ id, name, args }) => {
      const latest = window.liveFrames.at(-1)?.data;
      window.agent.handleMessage({ toolCall: { functionCalls: [{ id, name, args }] } });
      return latest;
    }, { id, name, args });
    return { id, before };
  }
  async function outcome(id) {
    await page.waitForFunction((id) => window.toolResponses.some((response) => response.id === id), id);
    return page.evaluate((id) => window.toolResponses.find((response) => response.id === id), id);
  }
  async function tool(name, args = {}, expected = true) {
    const { id, before } = await launch(name, args);
    const response = await outcome(id);
    assert.equal(response.response.result.ok, expected, response.response.result.error);
    return { before, response };
  }
  const evidence = (view) => ({ view, observation: `Clear watch ${view}`, physicalWatch: true, ...(view === 'powered_on' ? { activeDisplayVisible: true } : {}) });
  await button('Start support session').click();
  await page.getByText('LIVE CAMERA', { exact: true }).waitFor();
  await page.waitForFunction(() => window.liveFrames.length > 0);
  await progress(0);
  assert.match(await journey.locator('.journey-step').first().innerText(), /Issue understood/);
  assert.ok(await page.evaluate(() => window.liveInputs.every((input) => !input.text?.includes('APP CAMERA STATE'))));
  // Transcripts alone must not create backend actions. The simulated Live model chooses verify_employee first.
  await page.evaluate(() => {
    window.agent.handleMessage({ serverContent: { inputTranscription: { text: 'My employee ID is ' } } });
    window.agent.handleMessage({ serverContent: { inputTranscription: { text: 'EMP1001', finished: true } } });
  });
  await page.getByText('My employee ID is EMP1001', { exact: true }).waitFor();
  assert.equal(toolRequests.length, 0);
  const verifying = await launch('verify_employee', { employeeId: 'EMP1001' });
  await trace.getByText('Calling backend…', { exact: false }).waitFor();
  const verified = await outcome(verifying.id);
  assert.equal(verified.scheduling, 'WHEN_IDLE');
  assert.equal(verified.response.result.ok, true);
  await progress(1);
  assert.deepEqual(toolRequests, ['verify_employee']);
  const issue = await tool('record_issue', { issue: 'Watch does not turn on' });
  assert.equal(issue.response.scheduling, 'SILENT');
  await progress(2);
  // Back first is permitted; the agent, not a state machine, chooses the visible side.
  const back = await tool('capture_evidence', evidence('back'));
  await page.getByRole('img', { name: 'Captured back' }).waitFor();
  assert.equal(await page.getByRole('img', { name: 'Captured back' }).getAttribute('src'), `data:image/jpeg;base64,${back.before}`);
  await tool('identify_device', { model: 'COROS PACE 3', source: 'visual' });
  await button('Stop camera').click();
  await tool('capture_evidence', evidence('front'), false);
  assert.equal(await page.getByRole('img', { name: 'Captured front' }).count(), 0);
  const stoppedFrames = await page.evaluate(() => window.liveFrames.length);
  await page.waitForTimeout(1400);
  assert.equal(await page.evaluate(() => window.liveFrames.length), stoppedFrames);
  await button('Enable camera').click();
  await page.waitForFunction((count) => window.liveFrames.length > count, stoppedFrames);
  const front = await tool('capture_evidence', evidence('front'));
  await page.getByRole('img', { name: 'Captured front' }).waitFor();
  assert.equal(await page.getByRole('img', { name: 'Captured front' }).getAttribute('src'), `data:image/jpeg;base64,${front.before}`);
  await progress(3);
  await tool('identify_device', { model: 'COROS PACE 4', source: 'employee' });
  await tool('confirm_device', { model: 'COROS PACE 4' });
  assert.equal(await page.getByText('INC0015824', { exact: true }).count(), 0);
  await tool('lookup_ci');
  await progress(4);
  await tool('search_knowledge', { issue: 'Watch does not turn on' });
  await progress(5);
  await tool('create_incident', { issue: 'Watch does not turn on' }, false);
  await tool('verify_asset_assignment');
  await tool('create_incident', { issue: 'Watch does not turn on' });
  await progress(6);
  const guidance = await tool('record_guidance', { articleNumber: 'KB0018472', stepNumbers: [1] });
  assert.equal(guidance.response.scheduling, 'SILENT');
  await progress(7);
  await tool('resolve_incident', {}, false);
  await tool('report_recovery', { outcome: 'success' });
  await progress(8);
  const recoveryFrames = await page.evaluate(() => window.liveFrames.length);
  await page.waitForFunction((count) => window.liveFrames.length > count, recoveryFrames);
  const powered = await tool('capture_evidence', evidence('powered_on'));
  await page.getByRole('img', { name: 'Captured powered-on screen' }).waitFor();
  assert.equal(await page.getByRole('img', { name: 'Captured powered-on screen' }).getAttribute('src'), `data:image/jpeg;base64,${powered.before}`);
  await tool('resolve_incident');
  await progress(9);
  await page.getByText('Resolved', { exact: true }).waitFor();
  assert.deepEqual(await trace.locator('.tool-name').allTextContents(), toolRequests);
  assert.ok(supportRequests.every((path) => !/\/(message|intent|frame|observation)$/.test(path)));
  assert.ok(await page.evaluate(() => window.liveInputs.every((input) => !input.text?.includes('CAMERA INSPECTION') && !input.text?.includes('WORKFLOW UPDATE'))));
  await page.evaluate(() => { window.cameraTrack = document.querySelector('video').srcObject.getVideoTracks()[0]; });
  await button('End session').click();
  assert.ok(await page.evaluate(() => window.cameraTrack.readyState === 'ended'));
  assert.deepEqual(issues, []);
  await page.clock.install();
  await page.evaluate(async () => {
    const { GeminiLiveService } = await import('/src/services/realtimeAI/GeminiLiveService.ts');
    window.watchdog = new GeminiLiveService();
    window.watchdogInputs = [];
    window.watchdogErrors = [];
    window.watchdog.session = { sendRealtimeInput: (input) => window.watchdogInputs.push(input) };
    window.watchdog.connected = true;
    window.watchdog.audio.unlockOutput = async () => {};
    window.watchdog.onError((message) => window.watchdogErrors.push(message));
    await window.watchdog.sendText('First instruction');
    window.watchdog.handleMessage({ serverContent: { outputTranscription: { text: 'Please show the watch.' }, turnComplete: true } });
  });
  await page.clock.fastForward(16_000);
  assert.equal(await page.evaluate(() => window.watchdogInputs.length), 1);
  assert.equal(await page.evaluate(() => window.watchdogErrors.length), 0);
  await page.evaluate(() => window.watchdog.sendText('Second instruction'));
  await page.clock.fastForward(16_000);
  assert.equal(await page.evaluate(() => window.watchdogInputs.length), 2);
  assert.equal(await page.evaluate(() => window.watchdogErrors.length), 1);
  console.log('PASS: agent selects individual tools in its own order, background scheduling, exact transmitted photo evidence, correction, error recovery and nine real milestones');
} finally { await browser.close(); }
