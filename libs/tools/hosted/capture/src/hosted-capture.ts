/** @file Record one admitted hosted run and the tools it reports through Gateway. */
import type { z } from 'zod';

import { discoverInventory } from '@opencrane/agents-catalogue/discover';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { sha256Hex } from '@opencrane/events-digest';
import { isModelsWorker } from '@opencrane/events-envelope';
import { data as eventFields } from '@opencrane/events-envelope/fields';
import {
  ToolDiscoveryEventType,
  mcpHostedRunSchema,
  mcpHostedStartObservedSchema,
  mcpServerDiscoveredDataSchema,
  sameHostedRun,
} from '@opencrane/events-tools-catalogue';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { type hostedImageCheckedSchema, HostedImageVerdict } from '@opencrane/events-tools-images';
import { hostedAdmissionSchema } from '@opencrane/protocol/integrations';
import type { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';
import { databaseLifetimeMs } from '@opencrane/tools-images-contracts/settings';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';

import { foldHostedAdmission } from '@opencrane/tools-catalogue/hosted-image-reader';

/** Name only the two catalogue changes this worker may record. */
type CaptureEvent =
  typeof ToolDiscoveryEventType.Discovered | typeof ToolDiscoveryEventType.ToolsChanged;

type HostedRun = z.infer<typeof mcpHostedRunSchema>;
type Catalogue = z.infer<typeof mcpServerDiscoveredDataSchema>;
type ImageChecks = z.infer<typeof hostedImageCheckedSchema>['checks'];

/** Restrict the catalogue agent to one verified workload and two inventory methods. */
export interface HostedCaptureTransport
{
  /** Return the image and Pod currently owned by the worker. */
  observe(signal: AbortSignal): Promise<HostedRun>;
  /** Ask Gateway for the review description or one page of tool definitions. */
  request(method: InventoryMethod, cursor: string | undefined, signal: AbortSignal): Promise<string>;
}

const admitted = hostedAdmissionSchema.shape.status.enum.admitted;
const admissionUnavailable = 'Hosted image admission unavailable';
const uncertainStart = 'Hosted start outcome unknown';
const captureTimeoutMs = 30_000;

/** Identify a single Pod run across retries and lost replies. */
function hostedStartId(silo: string, serverId: string, run: HostedRun) {
  // Include the Pod UID so a new workload attempt cannot reuse an earlier event ID.
  // Keep the ID stable so a lost reply can be found after the worker restarts.
  const identity = JSON.stringify([silo, serverId, run.podUid, run.runGeneration]);
  const digest = sha256Hex(identity);
  return `hosted-start-${digest}`;
}

/** Check the original writer and current workload before retrying discovery after a lost reply. */
function savedStart(rows: StoredEvent[], startId: string, serverId: string, run: HostedRun)
{
  /** Find the start under its original command reference. */
  function matches(row: StoredEvent)
  {
    return row.event.type === ToolDiscoveryEventType.HostedStartObserved &&
      row.event.commandId === startId;
  }
  const saved = rows.findLast(matches);
  if (!saved)
    return;
  const start = mcpHostedStartObservedSchema.parse(saved.event.data);
  const { serverId: savedServerId, admissionExpiresAt: _expiry, ...savedRun } = start;
  if (savedServerId !== serverId || !sameHostedRun(savedRun, run))
    throw new Error('Hosted start identity changed');

  // Replay checks the writer, stream and generation of every start, including this one.
  const current = toolPolicyFromRows(rows);
  if (!sameHostedRun(current.hostedRun, run))
    throw new Error('Hosted run was replaced');
  return saved;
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
  if (!isModelsWorker(saved.event)) {
    throw new Error('Hosted catalogue source unavailable');
  }
  const data = eventFields(saved.event);
  const raw = saved.event.type === ToolDiscoveryEventType.ToolsChanged ? data['catalogue'] : data;
  const catalogue = mcpServerDiscoveredDataSchema.parse(raw);
  if (!catalogue.hostedRun || !sameHostedRun(catalogue.hostedRun, run)) {
    throw new Error('Hosted catalogue belongs to another run');
  }
  return catalogue;
}

/** Require current image checks for the exact registered workload. */
function requireAdmission(rows: StoredEvent[], silo: string, serverId: string, run: HostedRun) {
  // Admission already requires the original human registration and a credential-free installation.
  const admission = foldHostedAdmission(rows, silo, serverId);
  if (!admission || admission.status !== admitted ||
      admission.imageDigest !== run.imageDigest || admission.platform !== run.platform ||
      !admission.checks) {
    throw new Error(admissionUnavailable);
  }
  return earliestAdmissionExpiry(admission.checks);
}

/** Limit a capture to the shortest remaining image check. */
function earliestAdmissionExpiry(checks: ImageChecks) {
  let expiresAt = Infinity;
  for (const check of Object.values(checks)) {
    if (check.verdict !== HostedImageVerdict.Pass) {
      throw new Error(admissionUnavailable);
    }
    expiresAt = Math.min(expiresAt, Date.parse(check.expiresAt));
    if ('databaseUpdatedAt' in check) {
      const databaseExpiry = Date.parse(check.databaseUpdatedAt) + databaseLifetimeMs;
      expiresAt = Math.min(expiresAt, databaseExpiry);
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
  if (!sameHostedRun(checked, expected)) {
    throw new Error('Hosted workload changed');
  }
}

/** Record the observed start before requesting any tool definitions. */
async function appendStart(store: EventStore, silo: string, serverId: string,
  run: HostedRun, rows: StoredEvent[], startId: string, admissionExpiresAt: string) {
  const prior = savedStart(rows, startId, serverId, run);
  if (prior)
    return prior.sequence;
  const policy = toolPolicyFromRows(rows);
  if (policy.hostedRun && run.runGeneration <= policy.hostedRun.runGeneration) {
    throw new Error('Hosted run generation did not advance');
  }
  const data = { serverId, ...run, admissionExpiresAt };
  const event = envelope(silo, `mcp-${serverId}`,
    ToolDiscoveryEventType.HostedStartObserved, data, startId);
  try {
    const result = await store.append({ event, expectedSequence: policy.sequence });
    if (result.status === AppendStatus.Appended) {
      return result.sequence;
    }
  } catch {
    // Read the original command after an uncertain reply; never issue a second start.
  }
  const recovered = await readRows(store, silo, serverId);
  requireAdmission(recovered, silo, serverId, run);
  const saved = savedStart(recovered, startId, serverId, run);
  if (!saved)
    throw new Error(uncertainStart);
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
      !sameHostedRun(policy.hostedRun, run)) {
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
  try {
    const result = await store.append({ event, expectedSequence: startSequence });
    if (result.status === AppendStatus.Appended) {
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
  rawRun: HostedRun, transport: HostedCaptureTransport) {
  const run = mcpHostedRunSchema.parse(rawRun);
  const signal = AbortSignal.timeout(captureTimeoutMs);
  const rows = await readRows(store, silo, serverId);
  const admissionExpiresAt = requireAdmission(rows, silo, serverId, run);
  checkedIdentity(await transport.observe(signal), run);
  const current = toolPolicyFromRows(rows);
  if (current.hostedRun && !sameHostedRun(current.hostedRun, run) &&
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
  async function request(method: InventoryMethod, cursor?: string) {
    signal.throwIfAborted();
    return transport.request(method, cursor, signal);
  }
  const inventory = await discoverInventory(request);
  checkedIdentity(await transport.observe(signal), run);
  signal.throwIfAborted();
  const catalogue = { serverId, ...inventory, hostedRun: run,
    connectionId: `installed-${serverId}`, accountMode: ToolAccountMode.None };
  const saved = await appendCatalogue(store, silo, serverId, run, catalogue,
    startSequence, captureId);
  return { schemaDigest: saved.schemaDigest };
}

/** Keep rejected tool replies and workload details out of caller errors. */
export async function captureHostedStart(store: EventStore, silo: string, serverId: string,
  run: HostedRun, transport: HostedCaptureTransport) {
  try {
    return await capture(store, silo, serverId, run, transport);
  } catch {
    // Do not pass a tool reply, workload error or parser detail to logs or callers.
    throw new Error('Hosted catalogue capture unavailable');
  }
}
