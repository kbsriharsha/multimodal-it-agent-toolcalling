import { readFileSync } from 'node:fs';

// This adapter models the ServiceNow operations using local fixture records.
// A real integration can implement the same methods with authorized instance APIs.
const fixture = JSON.parse(readFileSync(new URL('./servicenow-demo.json', import.meta.url), 'utf8'));
const normalize = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function normalizeEmployeeId(value) {
  const match = String(value ?? '').match(/\b(?:EMP[\s-]*)?(\d{4})\b/i);
  return match ? `EMP${match[1]}` : undefined;
}

export function createDemoServiceNow() {
  return {
    verifyEmployee(employeeId) {
      if (normalizeEmployeeId(employeeId) !== fixture.employee.id) throw new Error('Employee ID could not be verified. Please try again.');
      return { employee: { ...fixture.employee } };
    },
    lookupCI(device) {
      const model = normalize(device.model);
      const expected = normalize(fixture.asset.model);
      // Voice and vision may omit the manufacturer while recognizing the model.
      const aliases = [expected, normalize(fixture.asset.model.replace(/^COROS\s+/i, ''))];
      if (!aliases.includes(model)) throw new Error('No matching corporate CI for the recognized watch model.');
      if (device.serialNumber && normalize(device.serialNumber) !== normalize(fixture.asset.serialNumber)) {
        throw new Error('The observed serial number does not match the configured corporate asset. Please recheck the back of the watch.');
      }
      return { ci: { ...fixture.ci } };
    },
    verifyAssetAssignment(employee, ci) {
      if (ci.sysId !== fixture.ci.sysId || employee.name !== fixture.asset.assignedUser) throw new Error('This asset is not assigned to the verified employee.');
      return { asset: { ...fixture.asset } };
    },
    searchKnowledge() {
      return { knowledgeArticle: { ...fixture.knowledge }, troubleshootingSteps: [...fixture.steps] };
    },
    createIncident(issue) {
      return { incident: { ...fixture.incident, issue } };
    },
    resolveIncident(incident) {
      return { incident: { ...incident, state: 'Resolved' }, resolution: { ...fixture.resolution } };
    },
    escalateIncident(incident) {
      return { incident: { ...incident, state: 'Escalated', assignmentGroup: 'Hardware Support' } };
    },
  };
}
