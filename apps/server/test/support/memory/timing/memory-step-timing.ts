import { vi } from 'vitest';
import type { EventStore } from '@opencrane/event-store/jetstream';
import * as memoryOperations from '@opencrane/memory-operations/operations';
import * as loadedMemory from '../../../../../../libs/models/main/src/loaded-memory.ts';
import * as mcp from '../../../../../../libs/models/main/src/mcp.ts';
import * as catalogue from '../../../../../../libs/models/main/src/catalogue-authority.ts';
import * as activity from '../../../../../../libs/models/main/src/decision-activity.ts';

export type MemoryTimingStage = 'prepare' | 'load' | 'release' | 'signed';

export function memoryOperationTiming() {
  const operations: { operation: string; durationMs: number; outcome: string }[] = [];
  async function timed<Result>(operation: string, work: () => Promise<Result>) {
    const started = performance.now();
    let outcome = 'refused';
    try {
      const result = await work();
      outcome = 'complete';
      return result;
    } finally {
      const durationMs = Math.round(performance.now() - started);
      operations.push({ operation, durationMs, outcome });
    }
  }
  const measureOperation = memoryOperations.measureMemoryOperation;
  function operation<Result>(name: Parameters<typeof measureOperation>[0],
    work: () => Promise<Result>) {
    const measured = measureOperation.bind(undefined, name, work);
    return timed(name, measured);
  }
  const prepareLoaded = loadedMemory.prepareLoadedMemory;
  async function dependencies(...args: Parameters<typeof prepareLoaded>) {
    const result = await prepareLoaded(...args);
    function confirm(...args: Parameters<typeof result.confirm>) {
      const check = result.confirm.bind(undefined, ...args);
      return timed('loaded_confirmation', check);
    }
    return { ...result, confirm };
  }
  const readPolicy = mcp.mcpPolicy;
  function policy(...args: Parameters<typeof readPolicy>) {
    return timed('policy_history', readPolicy.bind(undefined, ...args));
  }
  const readCatalogue = catalogue.readCatalogueState;
  function catalogueHistory(...args: Parameters<typeof readCatalogue>) {
    return timed('catalogue_history', readCatalogue.bind(undefined, ...args));
  }
  // Keep a caller's spy; wrapping the same spy would call this wrapper again.
  if (!vi.isMockFunction(measureOperation)) {
    vi.spyOn(memoryOperations, 'measureMemoryOperation').mockImplementation(operation);
  }
  vi.spyOn(loadedMemory, 'prepareLoadedMemory').mockImplementation(dependencies);
  vi.spyOn(mcp, 'mcpPolicy').mockImplementation(policy);
  vi.spyOn(catalogue, 'readCatalogueState').mockImplementation(catalogueHistory);
  return operations;
}

export function memoryHistoryTiming(store: EventStore, currentStage: () => MemoryTimingStage) {
  const readStream = store.readStream.bind(store);
  const histories: { stage: MemoryTimingStage; subject: string; from: number; rows: number; durationMs: number }[] = [];
  async function* readHistory(...args: Parameters<typeof readStream>) {
    const started = performance.now();
    const sample = { stage: currentStage(), subject: args[0], from: args[1] ?? 1, rows: 0, durationMs: 0 };
    try {
      for await (const row of readStream(...args)) {
        sample.rows += 1;
        yield row;
      }
    } finally {
      sample.durationMs = Math.round(performance.now() - started);
      histories.push(sample);
    }
  }
  vi.spyOn(store, 'readStream').mockImplementation(readHistory);
  return histories;
}

export function memoryConfirmationTiming(currentStage: () => MemoryTimingStage,
  slowDatabase: boolean) {
  const confirm = activity.confirmDecisionAccess;
  async function confirmation(...args: Parameters<typeof confirm>) {
    const started = performance.now();
    try {
      return await confirm(...args);
    } finally {
      const durationMs = Math.round(performance.now() - started);
      const result = { stage: currentStage(), step: 'confirmation', slowDatabase, durationMs };
      process.stdout.write(`Initial Memory timing: ${JSON.stringify(result)}\n`);
    }
  }
  vi.spyOn(activity, 'confirmDecisionAccess').mockImplementation(confirmation);
}
