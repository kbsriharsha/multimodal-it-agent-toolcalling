import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { SupportSession, toolDefinitions } from '../server/session-tools.mjs';

const model = 'COROS PACE 4';
const serialNumber = 'CP4-84X2917';
const photo = (fields = {}) => ({ id: randomUUID(), capturedAt: Date.now(), data: Buffer.from([255, 216, 255, 217]).toString('base64'), ...fields });
const evidenceArgs = (view) => ({ view, observation: `Visible physical watch ${view}`, physicalWatch: true, ...(view === 'powered_on' ? { activeDisplayVisible: true } : {}) });
const invoke = (session, name, args = {}, frame) => session.execute({ callId: randomUUID(), name, args, ...(frame ? { frame } : {}) });
const ok = (session, name, args = {}, frame) => {
  const output = invoke(session, name, args, frame);
  assert.equal(output.result.ok, true, output.result.error);
  return output;
};
const fail = (session, name, args = {}, frame, pattern) => {
  const output = invoke(session, name, args, frame);
  assert.equal(output.result.ok, false);
  if (pattern) assert.match(output.result.error, pattern);
  return output;
};
function recognize(session, identified = model, serial = serialNumber) {
  ok(session, 'capture_evidence', evidenceArgs('back'), photo());
  ok(session, 'identify_device', { model: identified, serialNumber: serial, source: 'visual' });
  ok(session, 'capture_evidence', evidenceArgs('front'), photo());
  ok(session, 'confirm_device', { model: identified });
}
function prepare(session) {
  ok(session, 'verify_employee', { employeeId: 'EMP1001' });
  recognize(session);
  ok(session, 'lookup_ci');
  ok(session, 'verify_asset_assignment');
  ok(session, 'search_knowledge', { issue: 'Watch will not turn on' });
  ok(session, 'create_incident', { issue: 'Watch will not turn on' });
}

test('Gemini can choose each independent tool in a different order; actual results build the session', () => {
  const session = new SupportSession();
  ok(session, 'verify_employee', { employeeId: '1001' });
  assert.equal(session.snapshot().actions.length, 1);
  recognize(session);
  assert.equal(session.snapshot().enterprise.incident, undefined);
  ok(session, 'lookup_ci');
  // KB retrieval and asset assignment are individually invoked and may be reordered.
  ok(session, 'search_knowledge', { issue: 'Watch will not power on' });
  ok(session, 'verify_asset_assignment');
  const created = ok(session, 'create_incident', { issue: 'Watch will not power on' });
  assert.equal(created.state.enterprise.incident.number, 'INC0015824');
  assert.deepEqual(created.state.actions.map((action) => action.label), ['verify_employee', 'capture_evidence', 'identify_device', 'capture_evidence', 'confirm_device', 'lookup_ci', 'search_knowledge', 'verify_asset_assignment', 'create_incident']);
  assert.ok(created.state.actions.every((action) => action.state === 'complete' && typeof action.durationMs === 'number'));
  assert.equal(Object.hasOwn(created.state, 'stage'), false);
  assert.equal(created.state.device.model, model);
  assert.ok(created.state.enterprise.asset);
});

test('missing prerequisites, invalid employee and conflicting device cannot advance enterprise operations', () => {
  const session = new SupportSession();
  assert.deepEqual(fail(session, 'lookup_ci').result.missing, ['confirmed_device', 'verified_employee']);
  fail(session, 'create_incident', { issue: 'Watch offline' }, undefined, /verified_assignment/);
  fail(session, 'verify_employee', { employeeId: 'EMP9999' }, undefined, /could not be verified/);
  assert.equal(session.snapshot().enterprise.employee, undefined);
  ok(session, 'verify_employee', { employeeId: 'EMP1001' });
  ok(session, 'identify_device', { model: 'COROS PACE 3', source: 'visual' });
  fail(session, 'confirm_device', { model: 'COROS PACE 3' }, undefined, /front_photo/);
  ok(session, 'capture_evidence', evidenceArgs('front'), photo());
  ok(session, 'capture_evidence', evidenceArgs('back'), photo());
  fail(session, 'confirm_device', { model }, undefined, /differs/);
  ok(session, 'confirm_device', { model: 'COROS PACE 3' });
  fail(session, 'lookup_ci', {}, undefined, /No matching/);
  assert.equal(session.snapshot().enterprise.incident, undefined);
  ok(session, 'identify_device', { model, source: 'employee' });
  assert.equal(session.snapshot().device, undefined);
  ok(session, 'confirm_device', { model });
  ok(session, 'lookup_ci');
  ok(session, 'verify_asset_assignment');
  ok(session, 'create_incident', { issue: 'Power failure' });
  fail(session, 'identify_device', { model: 'COROS PACE 3', source: 'employee' }, undefined, /incident already exists/);
  assert.equal(session.snapshot().device.model, model);
});

test('serial mismatch and employee correction prevent stale asset assignment', () => {
  const session = new SupportSession();
  ok(session, 'verify_employee', { employeeId: 'EMP1001' });
  recognize(session, model, 'WRONG-SERIAL');
  fail(session, 'lookup_ci', {}, undefined, /serial number does not match/);
  ok(session, 'identify_device', { model, serialNumber, source: 'visual' });
  ok(session, 'confirm_device', { model });
  ok(session, 'lookup_ci');
  ok(session, 'verify_asset_assignment');
  fail(session, 'verify_employee', { employeeId: 'EMP9999' }, undefined, /could not be verified/);
  assert.equal(session.snapshot().enterprise.asset, undefined);
  assert.equal(session.snapshot().enterprise.ci, undefined);
  fail(session, 'create_incident', { issue: 'Power failure' }, undefined, /verified_employee/);
});

test('evidence is fresh, exact, and cannot be replayed as another view', () => {
  const session = new SupportSession();
  fail(session, 'capture_evidence', evidenceArgs('front'), undefined, /No camera frame/);
  fail(session, 'capture_evidence', evidenceArgs('front'), photo({ capturedAt: Date.now() - 20_000 }), /stale/);
  fail(session, 'capture_evidence', { ...evidenceArgs('front'), physicalWatch: false }, photo(), /physical watch/);
  fail(session, 'capture_evidence', evidenceArgs('front'), photo({ data: 'notajpeg' }), /valid JPEG/);
  const frame = photo();
  ok(session, 'capture_evidence', evidenceArgs('front'), frame);
  assert.equal(session.snapshot().evidence.front.preview, `data:image/jpeg;base64,${frame.data}`);
  fail(session, 'capture_evidence', evidenceArgs('back'), frame, /different view/);
  assert.equal(session.snapshot().evidence.back, undefined);
});

test('resolution needs explicit reported success and fresh powered-on evidence', async () => {
  const session = new SupportSession();
  prepare(session);
  fail(session, 'resolve_incident', {}, undefined, /employee_reported_success/);
  const old = photo({ capturedAt: Date.now() - 100 });
  fail(session, 'capture_evidence', evidenceArgs('powered_on'), old, /employee_reported_success/);
  ok(session, 'report_recovery', { outcome: 'success' });
  fail(session, 'capture_evidence', evidenceArgs('powered_on'), old, /fresh powered-on frame/);
  fail(session, 'capture_evidence', { ...evidenceArgs('powered_on'), activeDisplayVisible: false }, photo(), /active physical watch display/);
  fail(session, 'resolve_incident', {}, undefined, /fresh_powered_on_evidence/);
  ok(session, 'capture_evidence', evidenceArgs('powered_on'), photo());
  ok(session, 'report_recovery', { outcome: 'failure' });
  fail(session, 'resolve_incident', {}, undefined, /employee_reported_success/);
  await new Promise((resolve) => setTimeout(resolve, 2));
  ok(session, 'report_recovery', { outcome: 'success' });
  fail(session, 'resolve_incident', {}, undefined, /fresh_powered_on_evidence/);
  ok(session, 'capture_evidence', evidenceArgs('powered_on'), photo());
  const closed = ok(session, 'resolve_incident');
  assert.equal(closed.state.enterprise.incident.state, 'Resolved');
  assert.equal(closed.state.enterprise.resolution.code, 'Solved Remotely');
  fail(session, 'escalate_incident', { reason: 'Still failing' }, undefined, /open_incident/);
});

test('incident creation and call retries are idempotent, escalation does not require recovery evidence', () => {
  const session = new SupportSession();
  prepare(session);
  const call = { callId: randomUUID(), name: 'create_incident', args: { issue: 'Watch will not turn on' } };
  const duplicate = session.execute(call);
  assert.equal(duplicate.result.alreadyCreated, true);
  const count = session.snapshot().actions.length;
  assert.deepEqual(session.execute(call).result, duplicate.result);
  assert.equal(session.snapshot().actions.length, count);
  assert.equal(session.execute({ ...call, args: { issue: 'Other' } }).result.ok, false);
  ok(session, 'report_recovery', { outcome: 'failure' });
  const escalated = ok(session, 'escalate_incident', { reason: 'Still failing' });
  assert.equal(escalated.state.enterprise.incident.state, 'Escalated');
  assert.equal(escalated.state.enterprise.incident.assignmentGroup, 'Hardware Support');
  assert.equal(escalated.state.evidence.powered_on, undefined);
  fail(session, 'resolve_incident', {}, undefined, /open_incident/);
});

test('declared tool schemas reject malformed parameters and ended sessions retain no photos', () => {
  const session = new SupportSession();
  assert.equal(toolDefinitions.length, 13);
  fail(session, 'verify_employee', { employeeId: 1001 }, undefined, /Invalid argument/);
  fail(session, 'identify_device', { model, source: 'invented' }, undefined, /Invalid value/);
  fail(session, 'lookup_ci', { unexpected: true }, undefined, /Unexpected argument/);
  fail(session, 'unknown_tool', {}, undefined, /Unknown tool/);
  ok(session, 'capture_evidence', evidenceArgs('front'), photo());
  session.end();
  assert.deepEqual(session.snapshot().evidence, {});
  fail(session, 'capture_evidence', evidenceArgs('back'), photo(), /ended/);
});


test('issue and guidance milestones reflect explicit records and approved steps', () => {
  const session = new SupportSession();
  assert.equal(session.snapshot().issue, undefined);
  assert.equal(session.snapshot().guidance, undefined);
  ok(session, 'record_issue', { issue: 'Watch will not power on' });
  assert.equal(session.snapshot().issue.description, 'Watch will not power on');
  fail(session, 'record_guidance', { articleNumber: 'KB0018472', stepNumbers: [1] }, undefined, /knowledge_article/);
  prepare(session);
  assert.equal(session.snapshot().guidance, undefined);
  fail(session, 'record_guidance', { articleNumber: 'WRONG', stepNumbers: [1] }, undefined, /retrieved knowledge article/);
  fail(session, 'record_guidance', { articleNumber: 'KB0018472', stepNumbers: [99] }, undefined, /retrieved knowledge article/);
  fail(session, 'record_guidance', { articleNumber: 'KB0018472', stepNumbers: [1.5] }, undefined, /Invalid argument/);
  const provided = ok(session, 'record_guidance', { articleNumber: 'KB0018472', stepNumbers: [1] });
  assert.deepEqual(provided.state.guidance.stepNumbers, [1]);
  assert.deepEqual(ok(session, 'record_guidance', { articleNumber: 'KB0018472', stepNumbers: [1, 2] }).state.guidance.stepNumbers, [1, 2]);
});
