import { deploymentReader } from '../../apps/server/src/qualification/reader.ts';
import { hash } from '@opencrane/events-digest';
import { randomUUID } from 'node:crypto';
import { renameSync, writeFileSync } from 'node:fs';
import {
  assertFresh, assertInstallation, assertSame, bindingSchema, deploymentTarget,
  measure, resultPath,
} from '@opencrane/isolation/protection/deployment';
import { z } from 'zod';
import { checks, qualifications } from '@opencrane/isolation/protection/qualification-checks';
import { runInContainer } from '../../apps/server/src/qualification/container-process.ts';
import { computerInstallation, containerIdentity, proveComputerBridge } from './bridge-proof.ts';
import { proveComputerSupervisor } from './supervisor-proof.ts';
import {
  isPrivateProcessFailure, isProtectionFailure, protectionMessages, type ProtectionFailure,
} from '@opencrane/isolation/protection/failure';
import {
  joinInventory, readCurrentInventory, type InventoryCode, type InventoryContext,
} from './joined-inventory.ts';

const receiptSchema = bindingSchema.extend({
  name: z.string(), challengeId: z.uuid(), observedAt: z.number().int(),
  result: z.enum(['PASS', 'PARTIAL', 'NOT RUN']), complete: z.boolean(),
});
type LegacyProtectionFailure = Exclude<ProtectionFailure,
  'private_process_missing' | 'private_process_unreadable' | 'private_process_identity_changed'>;

function isLegacyProtectionFailure(value: unknown): value is LegacyProtectionFailure {
  return isProtectionFailure(value) && !isPrivateProcessFailure(value);
}

const legacyHostRefusalSchema = z.strictObject({
  result: z.literal('FAIL'), reason: z.literal('host_refused'),
  protectionFailure: z.custom<LegacyProtectionFailure>(isLegacyProtectionFailure).optional(),
});
const incompleteHostRefusalSchema = z.strictObject({
  result: z.literal('FAIL'), reason: z.literal('host_refused'),
  protectionFailure: z.custom<ProtectionFailure>(isProtectionFailure),
  complete: z.literal(false),
});
const hostRefusalSchema = z.union([legacyHostRefusalSchema, incompleteHostRefusalSchema]);
const checkReply = z.union([hostRefusalSchema, receiptSchema]);
type Binding = z.infer<typeof bindingSchema>;
type Status = 'PASS' | 'PARTIAL' | 'NOT RUN';
type Result = { result: 'FAIL'; reason: 'collection_failed' } |
  (z.infer<typeof hostRefusalSchema> & { message: string; group?: InventoryCode }) | Binding & {
  result: 'PASS' | 'PARTIAL'; checks: Record<string, Status>; qualifications: Record<string, Status>;
  receiptDigests: string[];
};

function saveResult(result: Result): void {
  const temporary = `${resultPath}.${randomUUID()}`;
  writeFileSync(temporary, JSON.stringify(result), { flag: 'wx', mode: 0o600 });
  renameSync(temporary, resultPath);
}

/** Accept only a recognised refusal or a complete reply to this exact challenge. */
export async function runCheck(containerId: string, binding: Binding, name: string,
  challengeId: string) {
  const request = { ...binding, name, challengeId };
  const input = JSON.stringify(request);
  const startedAt = Date.now();
  const args = ['/usr/local/bin/node', '--experimental-strip-types',
    '/app/scripts/private-memory-qualification/journey.mjs'];
  const receipt = await runInContainer(containerId, args, input, checkReply);
  if ('reason' in receipt)
    return receipt;
  assertSame(request, receipt);
  if (receipt.complete !== (receipt.result === 'PASS')) {
    throw new Error('inconsistent_receipt');
  }
  if (receipt.observedAt < startedAt || receipt.observedAt > Date.now()) {
    throw new Error('stale_receipt');
  }
  return { result: receipt.result, digest: hash(JSON.stringify(receipt)) };
}

function saveProcessRefusal(failure: ProtectionFailure, group?: InventoryCode): Result {
  const refusal: Result = { result: 'FAIL', reason: 'host_refused',
    protectionFailure: failure, complete: false, message: protectionMessages[failure] };
  if (group !== undefined) {
    refusal.group = group;
  }
  saveResult(refusal);
  return refusal;
}

function computerStillInstalled(containerId: string, expected: string): boolean {
  try {
    const current = containerIdentity(containerId);
    return computerInstallation(current) === expected;
  } catch {
    return false;
  }
}

// Read the permitted deployment from a root-owned file, never from the caller.
/** Save the result only for the installation that ran the private Memory checks. */
export async function collectDeployment(...unexpectedArguments: unknown[]): Promise<Result> {
  try {
    if (unexpectedArguments.length !== 0) {
      throw new Error('unexpected_argument');
    }
    saveResult({ result: 'FAIL', reason: 'collection_failed' });
    const target = deploymentTarget();
    const containerId = target.containerId;
    const before = measure(containerId, deploymentReader);
    if (before.siloId !== hash(target.siloId)) {
      throw new Error('wrong_silo');
    }
    const streamCreated = await assertFresh(containerId, before.created, deploymentReader.probe);
    const installationId = hash(JSON.stringify([before.installationId, streamCreated]));
    const binding = bindingSchema.parse({
      sourceSha: before.sourceSha, imageDigest: before.imageDigest,
      environmentId: before.environmentId, siloId: before.siloId,
      installationId, runId: randomUUID(), freshInstall: true,
    });
    const computerContainerId = target.computerContainerId;
    if (!computerContainerId) {
      return saveProcessRefusal('private_process_missing');
    }
    let computerAtStart: string;
    try {
      computerAtStart = computerInstallation(containerIdentity(computerContainerId));
    } catch {
      return saveProcessRefusal('private_process_unreadable');
    }
    const supervisorBeforeBridge = await proveComputerSupervisor(computerContainerId,
      installationId);
    await assertInstallation(containerId, before, streamCreated, deploymentReader);
    assertSame(target, deploymentTarget());
    if (!computerStillInstalled(computerContainerId, computerAtStart)) {
      return saveProcessRefusal('private_process_identity_changed');
    }
    if (supervisorBeforeBridge !== true) {
      return saveProcessRefusal(supervisorBeforeBridge);
    }
    const bridge = await proveComputerBridge(computerContainerId, installationId);
    await assertInstallation(containerId, before, streamCreated, deploymentReader);
    assertSame(target, deploymentTarget());
    if (!computerStillInstalled(computerContainerId, computerAtStart)) {
      return saveProcessRefusal('private_process_identity_changed');
    }
    if (bridge !== true) {
      return saveProcessRefusal(bridge);
    }
    const supervisorAfterBridge = await proveComputerSupervisor(computerContainerId,
      installationId);
    await assertInstallation(containerId, before, streamCreated, deploymentReader);
    assertSame(target, deploymentTarget());
    if (!computerStillInstalled(computerContainerId, computerAtStart)) {
      return saveProcessRefusal('private_process_identity_changed');
    }
    if (supervisorAfterBridge !== true) {
      return saveProcessRefusal(supervisorAfterBridge);
    }
    const results: Record<string, Status> = {};
    const complete: Record<string, Status> = {};
    const receiptDigests: string[] = [];
    let status: 'PASS' | 'PARTIAL' = 'PASS';
    for (const name of [...checks, ...qualifications]) {
      await assertInstallation(containerId, before, streamCreated, deploymentReader);
      const challengeId = randomUUID();
      const inventoryContext: InventoryContext = {
        serverInstallationId: installationId,
        computerInstallationId: computerAtStart,
        serverImageDigest: binding.imageDigest,
        computerImageDigest: containerIdentity(computerContainerId).Image,
        challengeId,
        generationId: computerAtStart,
        helperIds: [challengeId],
      };
      const inventoryContainers = { serverId: containerId, computerId: computerContainerId };
      const initialInventory = readCurrentInventory(inventoryContext, inventoryContainers);
      const initialJoin = joinInventory(inventoryContext, initialInventory, initialInventory);
      if (!initialJoin.ok) {
        return saveProcessRefusal('private_process_missing', initialJoin.group);
      }
      await assertInstallation(containerId, before, streamCreated, deploymentReader);
      assertSame(target, deploymentTarget());
      if (!computerStillInstalled(computerContainerId, computerAtStart)) {
        return saveProcessRefusal('private_process_identity_changed');
      }
      let receipt: Awaited<ReturnType<typeof runCheck>> | undefined;
      try {
        receipt = await runCheck(containerId, binding, name, challengeId);
      } catch {
        // Recheck the supervisor even if private work lost its reply.
      }
      const supervisorAfterWork = await proveComputerSupervisor(computerContainerId,
        installationId);
      await assertInstallation(containerId, before, streamCreated, deploymentReader);
      assertSame(target, deploymentTarget());
      if (!computerStillInstalled(computerContainerId, computerAtStart)) {
        return saveProcessRefusal('private_process_identity_changed');
      }
      if (supervisorAfterWork !== true) {
        return saveProcessRefusal(supervisorAfterWork);
      }
      const finalInventory = readCurrentInventory(inventoryContext, inventoryContainers);
      const finalJoin = joinInventory(inventoryContext, initialInventory, finalInventory);
      if (!finalJoin.ok) {
        return saveProcessRefusal('private_process_missing', finalJoin.group);
      }
      if (!receipt) {
        throw new Error('journey_failed');
      }
      if (receipt.result === 'FAIL') {
        let message = 'Host safety checks failed: swap and core dumps must be disabled.';
        if (receipt.protectionFailure) {
          message = protectionMessages[receipt.protectionFailure];
        }
        const refusal: Result = { ...receipt, message };
        saveResult(refusal);
        return refusal;
      }
      receiptDigests.push(receipt.digest);
      if (receipt.result !== 'PASS') {
        status = 'PARTIAL';
      }
      await assertInstallation(containerId, before, streamCreated, deploymentReader);
      if (checks.includes(name)) {
        results[name] = receipt.result;
      } else {
        complete[name] = receipt.result;
      }
    }
    const result: Result = { ...binding, result: status, checks: results,
      qualifications: complete, receiptDigests };
    saveResult(result);
    return result;
  } catch {
    return { result: 'FAIL', reason: 'collection_failed' };
  }
}
