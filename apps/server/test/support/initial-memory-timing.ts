import { vi } from 'vitest';
import type { Db } from '@opencrane/projections';
import type { MemoryOptions } from '../../src/memory/access.ts';
import * as activity from '../../../../libs/models/src/decision-activity.ts';

type Stage = 'prepare' | 'load' | 'release';

function accessWindows() {
  const windows = new Map<number, { limitMs: number; elapsedMs: number; started: number }>();
  function observe(deadline: number | undefined, started: number, finished: number) {
    if (deadline === undefined || !Number.isFinite(deadline)) {
      return;
    }
    let window = windows.get(deadline);
    if (!window) {
      window = { limitMs: Math.round(deadline - started), elapsedMs: 0, started };
      windows.set(deadline, window);
    }
    window.elapsedMs = Math.round(finished - window.started);
  }
  function duration(window: { limitMs: number; elapsedMs: number }) {
    return { limitMs: window.limitMs, elapsedMs: window.elapsedMs };
  }
  function samples() {
    const recorded = [...windows.values()];
    return recorded.map(duration);
  }
  return { observe, samples };
}


// Keep samples free of facts, identities, database arguments and dependency errors.
export function initialMemoryTiming(options: MemoryOptions, slowDatabase: boolean,
  positionLatencyMs = 0) {
  let stage: Stage = 'prepare';
  let windows = accessWindows();
  let databaseReads = 0;
  let positionReads = 0;
  const query = options.db.query.bind(options.db);
  const head = options.store.head.bind(options.store);
  const readStream = options.store.readStream.bind(options.store);
  const histories: { stage: Stage; subject: string; from: number; rows: number; durationMs: number }[] = [];
  async function* readHistory(...args: Parameters<typeof readStream>) {
    const started = performance.now();
    const sample = { stage, subject: args[0], from: args[1] ?? 1, rows: 0, durationMs: 0 };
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
  vi.spyOn(options.store, 'readStream').mockImplementation(readHistory);
  const confirm = activity.confirmDecisionAccess;
  let now = performance.now();
  function clock() {
    return now;
  }
  if (positionLatencyMs > 0) {
    vi.spyOn(performance, 'now').mockImplementation(clock);
  }
  async function database<Row extends Record<string, unknown>>(...args: Parameters<Db['query']>) {
    databaseReads += 1;
    if (slowDatabase) {
      await query('SELECT pg_sleep(0.08)');
    }
    return query<Row>(...args);
  }
  async function position(...args: Parameters<typeof head>) {
    positionReads += 1;
    const started = now;
    const measuredStart = performance.now();
    try {
      return await head(...args);
    } finally {
      // Charge overlapping reads once, as their responses arrive in the same interval.
      now = Math.max(now, started + positionLatencyMs);
      windows.observe(args[1], measuredStart, performance.now());
    }
  }
  async function confirmation(...args: Parameters<typeof confirm>) {
    const started = performance.now();
    try {
      return await confirm(...args);
    } finally {
      const durationMs = Math.round(performance.now() - started);
      const result = { stage, step: 'confirmation', slowDatabase, durationMs };
      process.stdout.write(`Initial Memory timing: ${JSON.stringify(result)}\n`);
    }
  }
  vi.spyOn(options.db, 'query').mockImplementation(database);
  vi.spyOn(options.store, 'head').mockImplementation(position);
  vi.spyOn(activity, 'confirmDecisionAccess').mockImplementation(confirmation);
  async function measure<Value>(nextStage: Stage, work: () => Promise<Value>) {
    stage = nextStage;
    windows = accessWindows();
    databaseReads = 0;
    positionReads = 0;
    histories.length = 0;
    const started = performance.now();
    try {
      return await work();
    } finally {
      const durationMs = Math.round(performance.now() - started);
      const result = { stage, slowDatabase, positionLatencyMs, durationMs,
        databaseReads, positionReads, histories, accessChecks: windows.samples() };
      process.stdout.write(`Initial Memory timing: ${JSON.stringify(result)}\n`);
    }
  }
  return { measure };
}
