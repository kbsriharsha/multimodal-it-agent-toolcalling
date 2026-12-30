import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE || chromium.executablePath(), args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
try {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const issues = [];
  page.on('pageerror', (error) => issues.push(error.message));
  await page.goto(process.env.SMOKE_BASE_URL || 'http://127.0.0.1:5174/');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const trace = page.getByRole('log', { name: 'Agent tool call trace' });
  const journey = page.getByRole('complementary', { name: 'Resolution Journey' });
  const progress = async (count) => { await journey.getByText(`${count} of 9 milestones completed`, { exact: true }).waitFor(); assert.equal(await journey.getByRole('progressbar').getAttribute('value'), String(count)); };
  const say = async (text) => { await page.getByRole('textbox', { name: 'Message the assistant' }).fill(text); await button('Send').click(); };
  async function openSupport() {
    await button('Start support session').click();
    await button("Watch won't turn on").click();
    await button('Enable camera').click();
    await page.getByText('LIVE CAMERA', { exact: true }).waitFor();
    await button('Ready for front photo').click();
    await page.getByRole('img', { name: 'Captured front' }).waitFor();
    await button('Ready for back photo').click();
    await page.getByRole('img', { name: 'Captured back' }).waitFor();
    await progress(2);
    await button('Confirm model').click();
    await button('EMP1001').waitFor();
    await say('EMP9999');
    await page.getByRole('alert').getByText('Employee ID could not be verified', { exact: false }).waitFor();
    await progress(2);
    await button('EMP1001').click();
    await page.getByText('INC0015824', { exact: true }).waitFor();
    await progress(7);
    assert.ok((await trace.locator('.tool-name').allTextContents()).includes('create_incident'));
  }
  await progress(0);
  await openSupport();
  await button('It works now').click();
  await progress(8);
  await button('Ready for powered-on screen').click();
  await page.getByRole('img', { name: 'Captured powered-on screen' }).waitFor();
  await page.getByText('Resolved', { exact: true }).waitFor();
  await progress(9);
  await button('New session').click();
  await progress(0);
  await openSupport();
  await button('Still not working').click();
  await page.getByText('Escalated', { exact: true }).waitFor();
  await progress(7);
  await page.evaluate(() => { window.cameraTrack = document.querySelector('video').srcObject.getVideoTracks()[0]; });
  await button('End session').click();
  assert.ok(await page.evaluate(() => window.cameraTrack.readyState === 'ended'));
  assert.deepEqual(issues, []);
  console.log('PASS: scripted agent calls the same tools, handles employee retry, resolves and escalates independent sessions');
} finally { await browser.close(); }
