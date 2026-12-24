/** @file Install a reviewed tool list and confirm that the running gateway loaded it. */
import { randomUUID } from 'node:crypto';
import { renameSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';

import { appendCheckedState, history, type StoredEvent } from '@opencrane/event-store';
import { envelope } from '@opencrane/event-store/model-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import {
  GatewayEventType,
  gatewayConfigurationSchema,
  gatewayLoaded,
  gatewayObservationSchema,
} from '@opencrane/events-tools-gateway';
import type { GatewayAcknowledgement } from '@opencrane/events-tools-gateway/types';
import { gatewayConfigurationCurrent, gatewayMemberCurrent } from '@opencrane/models/gateway-generation';
import { publicationDigest } from '@opencrane/models/publication';
import { toolPolicyFromRows } from '@opencrane/models/tool-policy';
import type { Db } from '@opencrane/projections';

import type { GatewayDeliveryOptions } from './gateway-delivery.types.ts';
import { gatewayPort, prepareGatewayRoutes } from './gateway-renderer.ts';

const deliveryUnavailable = 'Gateway delivery unavailable';
const lockTimeoutMs = 1_000;
const probeTimeoutMs = 1_000;
const receiptDeadlineMs = 10_000;
const controlListener = 'control';
const controlSuccess = 200;
const privateFile = { mode: 0o600, flag: 'wx' } as const;
const removeSibling = { force: true } as const;

/** Decide whether this worker may change the running gateway. */
export const GatewayDeliveryMode = {
  /** Install the approved routes and check which revision the process loaded. */
  Live: 'live',
  /** Rebuild state without replacing files or acknowledging a running gateway. */
  Replay: 'replay',
} as const;

type Configuration = ReturnType<typeof gatewayConfigurationSchema.parse>;

/** Remember the exact control response expected from the child that loaded this file. */
interface Delivery
{
  /** Identify the approved list and generation that must still be current. */
  record: Configuration;
  /** Check the reviewed routes before the process-specific control route was added. */
  configDigest: string;
  /** Match the control reply byte for byte. */
  response: string;
  /** Challenge this process at its generation-specific path. */
  path: string;
}

/** Bind the control response to loopback and keep it outside the repeatable route digest. */
function controlFile(
  config: ReturnType<typeof prepareGatewayRoutes>['config'],
  controlPort: number,
  path: string,
  response: string,
)
{
  const { gateways, routes, ...settings } = config;
  const control = { port: gatewayPort(controlPort) };
  const controlRoute = {
    name: 'configuration',
    gateways: controlListener,
    matches: [{ path: { exact: path }, method: 'GET' }],
    policies: {
      authorization: { rules: ['source.address == "127.0.0.1"'] },
      directResponse: { status: controlSuccess, body: response },
    },
  };
  const file = {
    gateways: { ...gateways, [controlListener]: control },
    routes: [...routes, controlRoute],
    ...settings,
  };
  return JSON.stringify(file);
}

/** Keep the current file intact until the replacement has been written in full. */
async function replaceConfiguration(file: string, contents: string,
  replace: (sibling: string) => Promise<void>)
{
  const sibling = `${file}.${randomUUID()}.next`;
  try {
    await writeFile(sibling, contents, privateFile);
    await replace(sibling);
  } finally {
    await rm(sibling, removeSibling);
  }
}

/** Confirm the exact configuration loaded by one running gateway before admitting tool calls. */
export function gatewayDelivery(options: GatewayDeliveryOptions)
{
  const processRef = randomUUID();
  const subject = `gateway-config-${options.silo}`;
  let active: Delivery | null = null;
  let writing = false;
  let closed = false;
  let observation: GatewayAcknowledgement | null = null;

  /** Stop a former leader from recording the response of another process. */
  async function requireLeader()
  {
    await options.requireLeader?.();
  }

  /** Use the control reply only while the child that loaded the file is alive. */
  function alive()
  {
    return !closed && options.child.pid !== undefined && options.child.exitCode === null &&
      options.child.signalCode === null && !options.child.killed;
  }

  /** Replace the running configuration only while the saved publication is still current. */
  async function deliver(input: Configuration)
  {
    if (options.mode === GatewayDeliveryMode.Replay)
      return;
    if (writing || !alive())
      throw new Error(deliveryUnavailable);
    writing = true;
    observation = null;
    active = null;
    try {
      const record = gatewayConfigurationSchema.parse(input);
      if (!await gatewayConfigurationCurrent(options.store, options.silo, record)) {
        throw new Error(deliveryUnavailable);
      }
      const rendered = prepareGatewayRoutes(record, options.settings);
      const identity = {
        generation: record.generation,
        recordDigest: record.recordDigest,
        configDigest: rendered.configDigest,
        processRef,
      };
      const response = JSON.stringify(identity);
      const path = `/configuration/${record.generation}/${processRef}`;
      const file = controlFile(rendered.config, options.controlPort, path, response);
      /** Wait for the same database lock used to prepare a new configuration. */
      async function replace(sibling: string)
      {
        await requireLeader();
        if (!options.db.lock)
          throw new Error('Gateway locking unavailable');
        /** Check the lock and leadership again before the atomic rename. */
        async function replaceLatest(locked: Db)
        {
          if (!await gatewayConfigurationCurrent(options.store, options.silo, record)) {
            throw new Error(deliveryUnavailable);
          }
          await requireLeader();
          // Recheck after leadership waits. Hold preparation until the rename finishes.
          if (!await gatewayConfigurationCurrent(options.store, options.silo, record)) {
            throw new Error(deliveryUnavailable);
          }
          // Check the gateway lock connection after all other waits. Budget leadership
          // uses a different session and cannot prove this lock is still held.
          const checkOptions = { deadline: performance.now() + lockTimeoutMs };
          await locked.query('SELECT 1', [], checkOptions);
          if (!alive())
            throw new Error(deliveryUnavailable);
          // Avoid yielding between the final check and the atomic file replacement.
          renameSync(sibling, options.configFile);
        }
        const lockOptions = { timeoutMs: lockTimeoutMs };
        await options.db.lock(`gateway-configuration:${options.silo}`, replaceLatest, lockOptions);
      }
      await replaceConfiguration(options.configFile, file, replace);
      active = { record, configDigest: rendered.configDigest, response, path };
    } catch (cause) {
      // The worker logs the error name only. Keep file paths out of the public message.
      throw new Error(deliveryUnavailable, { cause });
    } finally {
      writing = false;
    }
  }

  /** Reject an observation from an earlier delivery, a stopped process or replay. */
  function usable(delivered: Delivery | null)
  {
    return options.mode === GatewayDeliveryMode.Live && delivered !== null && active === delivered &&
      !writing && alive();
  }

  /** Confirm all member receipts before exposing the acknowledged position. */
  async function currentObservation(delivered: Delivery, row: StoredEvent)
  {
    // Recheck after saving or recovering a receipt: its sources or child may have changed.
    const current = await gatewayConfigurationCurrent(options.store, options.silo, delivered.record);
    if (!current || !usable(delivered)) {
      return null;
    }
    for (const member of delivered.record.members) {
      if (!await saveMemberReceipt(delivered, member, row))
        return null;
    }
    const stillCurrent = await gatewayConfigurationCurrent(options.store, options.silo,
      delivered.record);
    if (!stillCurrent || !usable(delivered))
      return null;
    observation = { generation: delivered.record.generation,
      recordDigest: delivered.record.recordDigest, members: delivered.record.members,
      position: row.sequence };
    return row;
  }

  /** Bind each receipt to its reviewed list and the process that confirmed it. */
  async function saveMemberReceipt(delivered: Delivery,
    member: Configuration['members'][number], observation: StoredEvent)
  {
    const subject = `mcp-${member.entry.serverId}`;
    const deadline = performance.now() + receiptDeadlineMs;
    const expectedGlobalSequence = await options.store.head(undefined, deadline);
    const rows = await history(options.store, subject, options.silo, deadline);
    if (!gatewayMemberCurrent(rows, member))
      return false;
    const operation = { serverId: member.entry.serverId, changeRef: member.changeRef,
      fragmentDigest: member.fragmentDigest };
    const { outcome: _outcome, ...observed } = gatewayObservationSchema.parse(observation.event.data);
    const data = { ...operation, ...observed, reviewRevision: member.entry.reviewRevision,
      sourceSequence: member.sourceSequence };
    // Confirm each new process or configuration without repeating a saved observation.
    const id = `mcp-observed:${publicationDigest(data)}`;
    const state = toolPolicyFromRows(rows);
    for (const row of rows) {
      if (row.event.id === id) {
        return state.configurationObservation !== undefined &&
          publicationDigest(state.configurationObservation) === publicationDigest(data);
      }
    }
    const current = await gatewayConfigurationCurrent(options.store, options.silo,
      delivered.record, deadline);
    if (!current || !usable(delivered))
      return false;
    const event = envelope(options.silo, subject, GatewayEventType.MemberObserved, data, id);
    // Refuse withdrawal on this server and newer preparations on the gateway stream.
    const command = { event, expectedSequence: state.sequence, expectedGlobalSequence, deadline };
    /** Reject a concurrent withdrawal or a replacement configuration before saving. */
    async function unchanged()
    {
      const position = await options.store.head(subject, deadline);
      const current = await gatewayConfigurationCurrent(options.store, options.silo,
        delivered.record, deadline);
      await requireLeader();
      return position === state.sequence && current && usable(delivered);
    }
    const result = await appendCheckedState(options.store, command, unchanged);
    return result.status === AppendStatus.Appended;
  }

  /** Verify the live control reply and recover a saved observation after a lost reply. */
  async function probe()
  {
    const delivered = active;
    if (!delivered || !usable(delivered))
      return null;
    try {
      await requireLeader();
      const url = `http://127.0.0.1:${options.controlPort}${delivered.path}`;
      const signal = AbortSignal.timeout(probeTimeoutMs);
      const request = { signal, redirect: 'error' } as const;
      const response = await fetch(url, request);
      if (response.status !== controlSuccess || await response.text() !== delivered.response)
        return null;
      const rows = await history(options.store, subject, options.silo);
      const current = await gatewayConfigurationCurrent(options.store, options.silo, delivered.record);
      if (!current)
        return null;
      if (!usable(delivered))
        return null;
      const id = `gateway-observed:${delivered.record.recordDigest}:` +
        `${delivered.configDigest}:${processRef}`;
      for (const row of rows) {
        if (row.event.id === id) {
          return await currentObservation(delivered, row);
        }
      }
      const data = { generation: delivered.record.generation,
        recordDigest: delivered.record.recordDigest, configDigest: delivered.configDigest,
        processRef, outcome: gatewayLoaded, observedAt: new Date().toISOString() };
      const event = envelope(options.silo, subject, GatewayEventType.Observed, data, id);
      const command = { event, expectedSequence: rows.at(-1)?.sequence ?? 0 };
      await requireLeader();
      const result = await options.store.append(command);
      if (result.status !== AppendStatus.Appended || !usable(delivered))
        return null;
      const row = await options.store.readEvent(result.sequence);
      return await currentObservation(delivered, row);
    } catch {
      // Leave an uncertain append for the next exact probe to recover from saved history.
      return null;
    }
  }
  /** Withdraw the previous confirmation if the latest probe fails. */
  async function observe()
  {
    const row = await probe();
    if (!row)
      observation = null;
    return row;
  }
  /** Return the confirmation only for the running gateway that supplied it. */
  function acknowledged()
  {
    if (!usable(active))
      return null;
    return observation;
  }
  /** Revoke the confirmation when this worker stops. */
  function close()
  {
    closed = true;
    observation = null;
  }
  return { deliver, observe, acknowledged, close };
}
