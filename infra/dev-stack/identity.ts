/** @file Keep each local stack on its own project, namespace and ports. */

/** Select the owner stack or one of the two spare slots on the development host. */
export const stackId = process.env['DEV_STACK_ID'] ?? 'owner';
if (!['owner', '1', '2'].includes(stackId))
  throw new Error('DEV_STACK_ID must be owner, 1 or 2');
/** Isolate spare slots from the owner's settings and listening ports. */
export const secondary = stackId !== 'owner';
/** Keep the services and volumes for this stack in one Compose project. */
export const project = `opencrane-dev${secondary ? `-${stackId}` : ''}`;
/** Place this stack's Computer workloads in their own Kubernetes namespace. */
export const namespace = `opencrane-dev${secondary ? `-${stackId}` : ''}`;
/** Assign the owner ports in a stable order. Each index also selects a secondary stack port. */
export const ownerPorts = { PG_PORT: '55433', NATS_PORT: '44222', FGA_PORT: '48080',
  MINIO_PORT: '49000', MINIO_CONSOLE_PORT: '49001', SERVER_PORT: '48000', WEB_PORT: '44200',
  MODEL_GATEWAY_PORT: '43000', MODEL_DECISION_PORT: '43001', MODEL_READINESS_PORT: '43002', MODEL_STUB_PORT: '43003', CLAMD_PORT: '43310',
  MODEL_GATEWAY_CONTROL_PORT: '43004', SCANNER_PORT: '43311', CUSTODY_PROXY_PORT: '43312',
  // Append new ports so secondary stacks keep every existing index.
  BUDGET_SETTLEMENT_PORT: '43005', TOOL_DISPATCH_PORT: '43006', GATEWAY_MAINTENANCE_PORT: '43007',
  GATEWAY_COMMAND_PORT: '43008', GATEWAY_KEY_CHECK_PORT: '43009' };

/** Allow the owner to override these ports without changing either test stack's assignments. */
const configurableOwnerPorts = new Set([
  'PG_PORT', 'NATS_PORT', 'FGA_PORT', 'MINIO_PORT', 'MINIO_CONSOLE_PORT',
  'SERVER_PORT', 'WEB_PORT', 'CLAMD_PORT', 'TOOL_DISPATCH_PORT', 'GATEWAY_MAINTENANCE_PORT',
  'GATEWAY_COMMAND_PORT', 'GATEWAY_KEY_CHECK_PORT',
]);

/** Offset the test ranges from the ports used by the owner. */
const secondaryPortBase = 25000;
/** Leave space for each secondary slot to reserve its own service ports. */
const portsPerSlot = 100;

/** Validate a port before a stack starts and reject overrides of a secondary slot. */
function assignPort([name, fallback]: [string, string], index: number): [string, string]
{
  let port = fallback;
  if (secondary)
    port = String(secondaryPortBase + Number(stackId) * portsPerSlot + index);
  else if (configurableOwnerPorts.has(name))
    port = process.env[name] ?? fallback;
  if (!/^\d+$/u.test(port) || Number(port) < 1024 || Number(port) > 65535)
    throw new Error(`Invalid ${name}`);
  if (secondary && process.env[name] && process.env[name] !== port)
    throw new Error(`Secondary ${name} is fixed`);
  return [name, port];
}

const portSettings = Object.entries(ownerPorts);
const assignedPorts = portSettings.map(assignPort);

/** Give each service the port reserved for it in the selected installation. */
export const ports = Object.fromEntries(assignedPorts);
/** Use the selected website for local sign-in and browser journeys. */
export const localOrigin = `http://127.0.0.1:${ports['WEB_PORT']}`;
