import { sha256Hex } from '@opencrane/events-digest';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { hostedImageCheckedSchema } from '@opencrane/events-tools-images';
import {
  ToolDiscoveryEventType,
  mcpHostedRunSchema,
  mcpHostedStartObservedSchema,
  mcpServerDiscoveredDataSchema,
} from '@opencrane/events-tools-catalogue';
import { foldHostedAdmission } from './hosted-image-reader.ts';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { z } from 'zod';
import { discoverInventory } from '@opencrane/tools-discovery/inventory';

/** Name only the two catalogue changes this worker may record. */
type CaptureEvent =
  typeof ToolDiscoveryEventType.Discovered | typeof ToolDiscoveryEventType.ToolsChanged;

type HostedRun = z.infer<typeof mcpHostedRunSchema>;
type Method = 'server/discover' | 'tools/list';
type Catalogue = z.infer<typeof mcpServerDiscoveredDataSchema>;
type ImageChecks = z.infer<typeof hostedImageCheckedSchema>['checks'];

// Only the trusted worker supplies this transport. Its observe call reads the current
// owned workload; its request call uses the checked discovery route through the gateway.
export interface HostedCaptureTransport {
  observe(signal: AbortSignal): Promise<HostedRun>;
  request(method: Method, cursor: string | undefined, signal: AbortSignal): Promise<string>;
}

const registrationSchema = z.object({ serverId: z.string(), kind: z.literal('hosted'),
  locator: z.string(), installation: z.object({ platform: z.string() }),
  credentialContract: z.unknown().optional() });

/** Require the saved and observed run descriptions to match. */
function sameRun(first: HostedRun, second: HostedRun) {
  return JSON.stringify(first) === JSON.stringify(second);
}

/** Identify a single Pod run across retries and lost replies. */
function hostedStartId(silo: string, serverId: string, run: HostedRun) {
  // Include the Pod UID so a new workload attempt cannot reuse an earlier event ID.
  // Keep the ID stable so a lost reply can be found after the worker restarts.
  const identity = JSON.stringify([silo, serverId, run.podUid, run.runGeneration]);
  const digest = sha256Hex(identity);
  return `hosted-start-${digest}`;
}

/** Look for an earlier start before appending another observation. */
function savedStart(rows: StoredEvent[], startId: string) {
  /** Find the start under its original command reference. */
  function matches(row: StoredEvent) {
    return row.event.type === 'mcp.hosted_start_observed' &&
      row.event.commandId === startId;
  }
  return rows.findLast(matches);
}

/** Recover the original list only if the event belongs to the same trusted run. */
function capturedCatalogue(rows: StoredEvent[], captureId: string, run: HostedRun) {
  /** Accept either event that could have saved the requested tool list. */
  function matches(row: StoredEvent) {
    return row.event.commandId === captureId &&
      (row.event.type === ToolDiscoveryEventType.Discovered ||
       row.event.type === ToolDiscoveryEventType.ToolsChanged);
  }
  const saved = rows.findLast(matches);
  if (!saved) {
    return;
  }
  if (saved.event.source !== 'models' || saved.event.principal?.kind !== 'system' ||
      saved.event.principal.id !== 'models') {
    throw new Error('Hosted catalogue source unavailable');
  }
  const data = z.record(z.string(), z.unknown()).parse(saved.event.data);
  const raw = saved.event.type === ToolDiscoveryEventType.ToolsChanged ? data['catalogue'] : data;
  const catalogue = mcpServerDiscoveredDataSchema.parse(raw);
  if (!catalogue.hostedRun || !sameRun(catalogue.hostedRun, run)) {
    throw new Error('Hosted catalogue belongs to another run');
  }
  return catalogue;
}

/** Require current image checks for the exact registered workload. */
function requireAdmission(rows: StoredEvent[], silo: string, serverId: string, run: HostedRun) {
  const first = rows[0];
  const registered = registrationSchema.safeParse(first?.event.data);
  if (!first || first.event.type !== 'mcp.server_registered' || !registered.success ||
      registered.data.serverId !== serverId || registered.data.credentialContract !== undefined ||
      registered.data.installation.platform !== run.platform ||
      !registered.data.locator.endsWith(`@sha256:${run.imageDigest}`)) {
    throw new Error('Hosted registration unavailable');
  }
  const admission = foldHostedAdmission(rows, silo, serverId);
  if (!admission || admission.status !== 'admitted' ||
      admission.imageDigest !== run.imageDigest || admission.platform !== run.platform ||
      !admission.checks) {
    throw new Error('Hosted image admission unavailable');
  }
  return earliestAdmissionExpiry(admission.checks);
}

/** Limit a capture to the shortest remaining image check. */
function earliestAdmissionExpiry(checks: ImageChecks) {
  let expiresAt = Infinity;
  for (const check of Object.values(checks)) {
    if (check.verdict !== 'pass') {
      throw new Error('Hosted image admission unavailable');
    }
    expiresAt = Math.min(expiresAt, Date.parse(check.expiresAt));
    if ('databaseUpdatedAt' in check) {
      expiresAt = Math.min(expiresAt, Date.parse(check.databaseUpdatedAt) + 86_400_000);
    }
  }
  return new Date(expiresAt).toISOString();
}

/** Read the registration and admission history under one deadline. */
async function readRows(store: EventStore, silo: string, serverId: string) {
  return history(store, `mcp-${serverId}`, silo, performance.now() + 10_000);
}

/** Refuse a response from a workload that replaced the observed run. */
function checkedIdentity(observed: HostedRun, expected: HostedRun) {
  const checked = mcpHostedRunSchema.parse(observed);
  if (!sameRun(checked, expected)) {
    throw new Error('Hosted workload changed');
  }
}

/** Record the observed start before requesting any tool definitions. */
async function appendStart(store: EventStore, silo: string, serverId: string,
  run: HostedRun, rows: StoredEvent[], startId: string, admissionExpiresAt: string) {
  const prior = savedStart(rows, startId);
  if (prior) {
    const saved = mcpHostedStartObservedSchema.parse(prior.event.data);
    const { serverId: savedServerId, admissionExpiresAt: _admissionExpiresAt,
      ...savedRun } = saved;
    const current = toolPolicyFromRows(rows);
    if (savedServerId !== serverId || !sameRun(savedRun, run) ||
        !current.hostedRun || !sameRun(current.hostedRun, run)) {
      throw new Error('Hosted start identity changed');
    }
    return prior.sequence;
  }
  const policy = toolPolicyFromRows(rows);
  if (policy.hostedRun && run.runGeneration <= policy.hostedRun.runGeneration) {
    throw new Error('Hosted run generation did not advance');
  }
  const data = { serverId, ...run, admissionExpiresAt };
  const event = envelope(silo, `mcp-${serverId}`, 'mcp.hosted_start_observed', data, startId);
  event.source = 'models';
  event.principal = { kind: 'system', id: 'models' };
  try {
    const result = await store.append({ event, expectedSequence: policy.sequence });
    if (result.status === 'appended') {
      return result.sequence;
    }
  } catch {
    // Read the original command after an uncertain reply; never issue a second start.
  }
  const recovered = await readRows(store, silo, serverId);
  const saved = savedStart(recovered, startId);
  const parsed = mcpHostedStartObservedSchema.safeParse(saved?.event.data);
  if (!saved || !parsed.success || parsed.data.serverId !== serverId) {
    throw new Error('Hosted start outcome unknown');
  }
  const { serverId: _savedServerId, admissionExpiresAt: _admissionExpiresAt,
    ...savedRun } = parsed.data;
  if (!sameRun(savedRun, run)) {
    throw new Error('Hosted start outcome unknown');
  }
  return saved.sequence;
}

/** Recheck admission and the recorded start before saving the tool list. */
async function appendCatalogue(store: EventStore, silo: string, serverId: string,
  run: HostedRun, catalogue: Catalogue, startSequence: number, captureId: string) {
  const rows = await readRows(store, silo, serverId);
  requireAdmission(rows, silo, serverId, run);
  const prior = capturedCatalogue(rows, captureId, run);
  if (prior) {
    return prior;
  }
  const policy = toolPolicyFromRows(rows);
  if (policy.sequence !== startSequence || !policy.hostedRun ||
      !sameRun(policy.hostedRun, run)) {
    throw new Error('Hosted start changed during capture');
  }
  let type: CaptureEvent = ToolDiscoveryEventType.Discovered;
  let data: EventPayload = catalogue;
  if (policy.catalogue && policy.catalogue.schemaDigest !== catalogue.schemaDigest) {
    type = ToolDiscoveryEventType.ToolsChanged;
    data = { serverId, previousSchemaDigest: policy.catalogue.schemaDigest,
      newSchemaDigest: catalogue.schemaDigest, catalogue };
  }
  const event = envelope(silo, `mcp-${serverId}`, type, data, captureId);
  event.source = 'models';
  event.principal = { kind: 'system', id: 'models' };
  try {
    const result = await store.append({ event, expectedSequence: startSequence });
    if (result.status === 'appended') {
      return catalogue;
    }
  } catch {
    // Recover only the original saved capture. A different append leaves access closed.
  }
  const recovered = await readRows(store, silo, serverId);
  const saved = capturedCatalogue(recovered, captureId, run);
  if (!saved || saved.schemaDigest !== catalogue.schemaDigest) {
    throw new Error('Hosted catalogue outcome unknown');
  }
  return saved;
}

/** Bind every discovery request and the resulting snapshot to the same run. */
async function capture(store: EventStore, silo: string, serverId: string,
  rawRun: unknown, transport: HostedCaptureTransport) {
  const run = mcpHostedRunSchema.parse(rawRun);
  const signal = AbortSignal.timeout(30_000);
  const rows = await readRows(store, silo, serverId);
  const admissionExpiresAt = requireAdmission(rows, silo, serverId, run);
  checkedIdentity(await transport.observe(signal), run);
  const current = toolPolicyFromRows(rows);
  if (current.hostedRun && !sameRun(current.hostedRun, run) &&
      run.runGeneration <= current.hostedRun.runGeneration) {
    throw new Error('Hosted run was replaced');
  }
  const startId = hostedStartId(silo, serverId, run);
  const captureId = `${startId}-catalogue`;
  const previous = capturedCatalogue(rows, captureId, run);
  if (previous) {
    return { schemaDigest: previous.schemaDigest };
  }
  const startSequence = await appendStart(store, silo, serverId, run, rows, startId,
    admissionExpiresAt);
  /** Use the checked transport for discovery and each page of results. */
  async function request(method: Method, cursor?: string) {
    signal.throwIfAborted();
    return transport.request(method, cursor, signal);
  }
  const inventory = await discoverInventory(request);
  checkedIdentity(await transport.observe(signal), run);
  signal.throwIfAborted();
  const catalogue = { serverId, ...inventory, hostedRun: run,
    connectionId: `installed-${serverId}`, accountMode: 'none' as const };
  const saved = await appendCatalogue(store, silo, serverId, run, catalogue,
    startSequence, captureId);
  return { schemaDigest: saved.schemaDigest };
}

/** Keep rejected tool replies and workload details out of caller errors. */
export async function captureHostedStart(store: EventStore, silo: string, serverId: string,
  run: unknown, transport: HostedCaptureTransport) {
  try {
    return await capture(store, silo, serverId, run, transport);
  } catch {
    // Do not pass a tool reply, workload error or parser detail to logs or callers.
    throw new Error('Hosted catalogue capture unavailable');
  }
}
