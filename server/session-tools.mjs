import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createDemoServiceNow, normalizeEmployeeId } from './servicenow.mjs';

export const toolDefinitions = JSON.parse(readFileSync(new URL('../shared/tools.json', import.meta.url), 'utf8'));
const definitions = new Map(toolDefinitions.map((tool) => [tool.name, tool]));
const maxFrameAge = 8000;
const maxActions = 200;
const modelKey = (value) => String(value ?? '').toLowerCase().replace(/^coros\s+/i, '').replace(/[^a-z0-9]/g, '');
const serialKey = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const terminal = (incident) => incident && incident.state !== 'In Progress';
const verifiedAssignment = (session) => Boolean(session.enterprise.asset && session.enterprise.employee && session.enterprise.ci);

class ToolError extends Error {
  constructor(message, missing = []) { super(message); this.missing = missing; }
}

function requireFacts(facts) {
  const missing = Object.entries(facts).filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) throw new ToolError(`Missing prerequisites: ${missing.join(', ')}.`, missing);
}

function validateArgs(name, args) {
  const definition = definitions.get(name);
  if (!definition) throw new ToolError('Unknown tool.');
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ToolError('Tool arguments must be an object.');
  const { properties = {}, required = [] } = definition.parametersJsonSchema;
  const validated = {};
  for (const key of required) if (!Object.hasOwn(args, key)) throw new ToolError(`Missing argument: ${key}.`);
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, key)) throw new ToolError(`Unexpected argument: ${key}.`);
    const property = properties[key];
    if (property.type === 'array' ? !Array.isArray(value) || value.length < 1 || value.length > 10 || value.some((item) => !Number.isInteger(item)) : typeof value !== property.type) throw new ToolError(`Invalid argument: ${key}.`);
    if (property.enum && !property.enum.includes(value)) throw new ToolError(`Invalid value for ${key}.`);
    if (typeof value === 'string') {
      const text = value.trim();
      const limit = ['model', 'serialNumber', 'employeeId'].includes(key) ? 100 : 500;
      if (text.length > limit || (required.includes(key) && !text)) throw new ToolError(`Invalid length for ${key}.`);
      validated[key] = text;
    } else validated[key] = value;
  }
  return validated;
}

function readFrame(frame) {
  if (!frame || typeof frame.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(frame.id) || typeof frame.data !== 'string' || !Number.isFinite(frame.capturedAt)) throw new ToolError('No camera frame available. Ask the employee to show the watch clearly.');
  const age = Date.now() - frame.capturedAt;
  if (age > maxFrameAge || age < -2000) throw new ToolError('The camera frame is stale. Ask the employee to hold the watch steady and capture again.');
  if (frame.data.length > 1_398_104 || !/^[A-Za-z0-9+/]+={0,2}$/.test(frame.data)) throw new ToolError('Invalid or oversized camera frame.');
  const image = Buffer.from(frame.data, 'base64');
  if (image.length > 1024 * 1024 || image[0] !== 0xff || image[1] !== 0xd8 || image.at(-2) !== 0xff || image.at(-1) !== 0xd9) throw new ToolError('A valid JPEG camera frame is required.');
  return { id: frame.id, capturedAt: new Date(frame.capturedAt).toISOString(), preview: `data:image/jpeg;base64,${image.toString('base64')}` };
}

const result = (message, fields = {}) => ({ ok: true, message, ...fields });

const handlers = {
  record_issue(session, args) {
    if (session.issue?.description !== args.issue) session.issue = { description: args.issue, recordedAt: Date.now() };
    return result('Employee issue recorded.', { issue: session.issue });
  },
  identify_device(session, args) {
    if (!modelKey(args.model) || /^(unknown|unclear|unreadable|none|n\/a)$/i.test(args.model)) throw new ToolError('Ask the employee for the exact watch model.');
    const previous = session.deviceCandidate;
    const sameModel = previous && modelKey(previous.model) === modelKey(args.model);
    const serialNumber = args.serialNumber || (sameModel ? previous.serialNumber : undefined);
    const changed = !sameModel || serialKey(serialNumber) !== serialKey(previous?.serialNumber);
    if (changed && session.enterprise.incident) throw new ToolError('An incident already exists for this device. Escalate it for correction or start a new support session.');
    if (changed) session.clearDeviceDependencies();
    session.deviceCandidate = { model: sameModel ? previous.model : args.model, ...(serialNumber ? { serialNumber } : {}), source: args.source };
    return result('Device candidate recorded. Ask the employee to confirm the model after both views are captured.', { deviceCandidate: session.deviceCandidate });
  },
  capture_evidence(session, args, frame) {
    if (!args.physicalWatch) throw new ToolError('Show a clearly visible physical watch.');
    if (args.view === 'powered_on') {
      requireFacts({ open_incident: session.enterprise.incident?.state === 'In Progress', employee_reported_success: session.recovery?.outcome === 'success' });
      if (args.activeDisplayVisible !== true) throw new ToolError('A clearly active physical watch display is required.');
    }
    const evidence = readFrame(frame);
    if (args.view === 'powered_on' && Date.parse(evidence.capturedAt) < session.recovery.reportedAt) throw new ToolError('Capture a fresh powered-on frame after the employee reports recovery.');
    const priorView = session.capturedFrames.get(evidence.id);
    if (priorView && priorView !== args.view) throw new ToolError('This frame is already linked to a different view. Capture a new frame.');
    if (priorView) return result('This frame has already been captured.', { view: args.view, evidenceId: evidence.id });
    session.capturedFrames.set(evidence.id, args.view);
    session.evidence[args.view] = { ...evidence, observation: args.observation };
    return result(`Captured the ${args.view === 'powered_on' ? 'powered-on display' : args.view + ' of the watch'}.`, { view: args.view, evidenceId: evidence.id, capturedAt: evidence.capturedAt });
  },
  confirm_device(session, args) {
    requireFacts({ device_candidate: session.deviceCandidate, front_photo: session.evidence.front, back_photo: session.evidence.back });
    if (modelKey(args.model) !== modelKey(session.deviceCandidate.model)) throw new ToolError('The confirmed model differs from the candidate. Record the corrected model first.');
    session.device = { ...session.deviceCandidate };
    return result(`Confirmed ${session.device.model}.`, { device: session.device });
  },
  verify_employee(session, args) {
    if (!/^(?:EMP)?\d{4}$/i.test(args.employeeId)) throw new ToolError('Provide the employee ID as EMP followed by four digits.');
    const employeeId = normalizeEmployeeId(args.employeeId);
    if (session.enterprise.incident && session.enterprise.employee?.id !== employeeId) throw new ToolError('An incident already exists for another employee. Start a new session or escalate.');
    if (session.enterprise.employee?.id !== employeeId) {
      delete session.enterprise.employee;
      delete session.enterprise.ci;
      delete session.enterprise.asset;
      delete session.enterprise.knowledgeArticle;
      delete session.enterprise.troubleshootingSteps;
      session.guidance = undefined;
    }
    const employee = session.serviceNow.verifyEmployee(employeeId);
    Object.assign(session.enterprise, employee);
    return result(`Verified employee ${employee.employee.name}.`, employee);
  },
  lookup_ci(session) {
    requireFacts({ confirmed_device: session.device, verified_employee: session.enterprise.employee });
    const ci = session.serviceNow.lookupCI(session.device);
    Object.assign(session.enterprise, ci);
    return result(`Found ${ci.ci.name}.`, ci);
  },
  verify_asset_assignment(session) {
    requireFacts({ confirmed_device: session.device, verified_employee: session.enterprise.employee, matched_ci: session.enterprise.ci });
    const asset = session.serviceNow.verifyAssetAssignment(session.enterprise.employee, session.enterprise.ci);
    Object.assign(session.enterprise, asset);
    return result(`Matched asset ${asset.asset.assetId}.`, asset);
  },
  search_knowledge(session, args) {
    requireFacts({ confirmed_device: session.device, matched_ci: session.enterprise.ci });
    const knowledge = session.serviceNow.searchKnowledge(session.device.model, args.issue);
    if (session.enterprise.knowledgeArticle?.number !== knowledge.knowledgeArticle.number) session.guidance = undefined;
    Object.assign(session.enterprise, knowledge);
    session.issue ??= { description: args.issue, recordedAt: Date.now() };
    return result(`Found ${knowledge.knowledgeArticle.number}. Follow its approved steps.`, knowledge);
  },
  create_incident(session, args) {
    if (session.enterprise.incident) return result('An incident already exists for this session.', { incident: session.enterprise.incident, alreadyCreated: true });
    requireFacts({ confirmed_device: session.device, verified_employee: session.enterprise.employee, matched_ci: session.enterprise.ci, verified_assignment: verifiedAssignment(session) });
    const incident = session.serviceNow.createIncident(args.issue);
    Object.assign(session.enterprise, incident);
    session.issue ??= { description: args.issue, recordedAt: Date.now() };
    return result(`Created incident ${incident.incident.number}.`, incident);
  },
  record_guidance(session, args) {
    requireFacts({ knowledge_article: session.enterprise.knowledgeArticle, approved_steps: session.enterprise.troubleshootingSteps?.length });
    const article = session.enterprise.knowledgeArticle;
    const steps = session.enterprise.troubleshootingSteps;
    if (args.articleNumber !== article.number || args.stepNumbers.some((number) => number < 1 || number > steps.length)) throw new ToolError('Record only steps from the retrieved knowledge article.');
    const previous = session.guidance?.articleNumber === article.number ? session.guidance.stepNumbers : [];
    const stepNumbers = [...new Set([...previous, ...args.stepNumbers])].sort((a, b) => a - b);
    session.guidance = { articleNumber: article.number, stepNumbers, providedAt: session.guidance?.articleNumber === article.number ? session.guidance.providedAt : Date.now() };
    return result('Provided guidance recorded.', { guidance: session.guidance });
  },
  report_recovery(session, args) {
    requireFacts({ open_incident: session.enterprise.incident?.state === 'In Progress' });
    if (session.recovery?.outcome !== args.outcome) session.recovery = { outcome: args.outcome, reportedAt: Date.now() };
    return result(args.outcome === 'success' ? 'Employee reported recovery. Capture the fresh powered-on display before resolving.' : 'Employee reported continued failure.', { recovery: session.recovery });
  },
  resolve_incident(session) {
    if (session.enterprise.incident?.state === 'Resolved') return result('Incident is already resolved.', { incident: session.enterprise.incident, resolution: session.enterprise.resolution });
    requireFacts({ open_incident: session.enterprise.incident?.state === 'In Progress', employee_reported_success: session.recovery?.outcome === 'success', fresh_powered_on_evidence: session.evidence.powered_on && session.recovery && Date.parse(session.evidence.powered_on.capturedAt) >= session.recovery.reportedAt });
    const resolved = session.serviceNow.resolveIncident(session.enterprise.incident);
    Object.assign(session.enterprise, resolved);
    return result(`Resolved incident ${resolved.incident.number}.`, resolved);
  },
  escalate_incident(session, args) {
    if (session.enterprise.incident?.state === 'Escalated') return result('Incident is already escalated.', { incident: session.enterprise.incident });
    requireFacts({ open_incident: session.enterprise.incident?.state === 'In Progress' });
    const escalated = session.serviceNow.escalateIncident(session.enterprise.incident);
    Object.assign(session.enterprise, { incident: { ...escalated.incident, escalationReason: args.reason } });
    return result(`Escalated ${escalated.incident.number} to Hardware Support.`, { incident: session.enterprise.incident });
  },
};

export class SupportSession {
  constructor({ mode = 'live', serviceNow = createDemoServiceNow() } = {}) {
    this.id = randomUUID();
    this.mode = mode;
    this.serviceNow = serviceNow;
    this.revision = 0;
    this.lastTouched = Date.now();
    this.ended = false;
    this.actions = [];
    this.enterprise = {};
    this.evidence = {};
    this.completedCalls = new Map();
    this.capturedFrames = new Map();
  }

  snapshot() {
    return structuredClone({ id: this.id, mode: this.mode, revision: this.revision, ended: this.ended, actions: this.actions, enterprise: this.enterprise, deviceCandidate: this.deviceCandidate, device: this.device, evidence: this.evidence, issue: this.issue, guidance: this.guidance, recovery: this.recovery });
  }

  clearDeviceDependencies() {
    this.device = undefined;
    delete this.enterprise.ci;
    delete this.enterprise.asset;
    delete this.enterprise.knowledgeArticle;
    delete this.enterprise.troubleshootingSteps;
    this.guidance = undefined;
  }

  execute({ callId, name, args, frame }) {
    this.lastTouched = Date.now();
    const fingerprint = JSON.stringify([name, args && typeof args === 'object' && !Array.isArray(args) ? Object.fromEntries(Object.entries(args).sort(([a], [b]) => a.localeCompare(b))) : args, frame?.id]);
    const previous = this.completedCalls.get(callId);
    if (previous) {
      if (previous.fingerprint !== fingerprint) return { result: { ok: false, error: 'Call ID already used for another operation.' }, state: this.snapshot() };
      return { result: structuredClone(previous.result), state: this.snapshot() };
    }
    if (this.ended || this.actions.length >= maxActions) return { result: { ok: false, error: this.ended ? 'This session has ended.' : 'Tool limit reached. Start a new session.' }, state: this.snapshot() };
    const action = { id: callId, label: name, args, state: 'running', timestamp: new Date().toISOString() };
    this.actions.push(action);
    const started = performance.now();
    let outcome;
    try {
      const validated = validateArgs(name, args);
      if (terminal(this.enterprise.incident) && !['create_incident', 'resolve_incident', 'escalate_incident'].includes(name)) throw new ToolError('The incident is closed or escalated. Start a new session for further support.');
      outcome = handlers[name](this, validated, frame);
      action.state = 'complete';
    } catch (error) {
      outcome = { ok: false, error: error instanceof Error ? error.message : 'Tool execution failed.', ...(error instanceof ToolError && error.missing.length ? { missing: error.missing } : {}) };
      action.state = 'failed';
    }
    action.result = outcome;
    action.durationMs = Math.round(performance.now() - started);
    this.completedCalls.set(callId, { fingerprint, result: structuredClone(outcome) });
    this.revision += 1;
    return { result: structuredClone(outcome), state: this.snapshot() };
  }

  end() {
    this.ended = true;
    this.evidence = {};
    this.capturedFrames.clear();
    this.completedCalls.clear();
    this.revision += 1;
  }
}
