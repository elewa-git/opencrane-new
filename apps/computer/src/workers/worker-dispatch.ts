/** @file Coordinate a registered operation with a supplied isolated worker launcher. */

import { prepareWorkerInput } from './worker-input.ts';
import { workerRequest } from './requests/worker-request.ts';
import type { Binding, Lookup } from './requests/worker-request.types.ts';

type Plan = ReturnType<typeof workerRequest>;
type WorkerProcess = { exit: Promise<number>; kill: () => void };
type Readiness = { isolated: boolean; scanner: boolean; egress: boolean };
type Dispatch = {
  frame: Buffer;
  binding: Binding | undefined;
  lookup: Lookup;
  parent: string;
  active: (identity: Plan['identity']) => boolean;
  ready: Readiness;
  launch: (plan: Plan, root: string) => WorkerProcess;
  now?: () => number;
};

/** Require all isolation, scanning and network checks before a launch. */
function ready(value: Readiness) {
  return value.isolated === true && value.scanner === true && value.egress === true;
}

/** Wait for one exit or return no result when the process cannot be observed. */
function exitResult(worker: WorkerProcess, wallMs: number): Promise<number | undefined> {
  return new Promise(resolve => {
    let settled = false;
    const timer = setTimeout(timedOut, wallMs);
    /** Resolve once and release the deadline timer. */
    function finish(code: number | undefined) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(code);
    }
    /** Request termination without assuming that the worker exited. */
    function timedOut() {
      try {
        worker.kill();
      } catch {
        // A missing exit remains unknown even if signalling failed.
      }
      finish(undefined);
    }
    /** Record the exit code supplied by the worker. */
    function exited(code: number) { finish(code); }
    /** Preserve uncertainty when exit observation fails. */
    function lost() { finish(undefined); }
    void worker.exit.then(exited, lost);
  });
}

// Keep the result at awaiting_scan until a separate scanner and publisher prove the files safe.
// No caller may turn a missing exit into a retry: validation consumes the saved registration.
/** Check the operation before launch and leave successful output for a separate scan. */
export async function dispatchWorker(options: Dispatch): Promise<'refused' | 'unknown' | 'awaiting_scan'> {
  if (!ready(options.ready)) return 'refused';
  let plan: Plan;
  try {
    const now = options.now ?? Date.now;
    plan = workerRequest(options.frame, options.lookup, options.binding, now());
    if (!options.active(plan.identity) || !ready(options.ready)) return 'refused';
  } catch {
    return 'refused';
  }

  let prepared: ReturnType<typeof prepareWorkerInput>;
  try {
    prepared = prepareWorkerInput(plan, options.parent);
  } catch {
    return 'refused';
  }

  // This path is supervisor-owned. The supplied launcher must prove UID and filesystem
  // isolation before readiness can be true. Production does not supply such a launcher.
  const root = `${options.parent}/${plan.identity.operationId}`;
  let launchAttempted = false;
  try {
    if (!options.active(plan.identity) || !ready(options.ready)) {
      return 'refused';
    }
    // Keep the files for scanning after any attempted launch, including a thrown launch.
    launchAttempted = true;
    const worker = options.launch(plan, root);
    const exit = await exitResult(worker, plan.limits.wallMs);
    if (exit !== 0) return 'unknown';
    return 'awaiting_scan';
  } catch {
    // An exception from a launcher cannot prove that it started no process.
    return 'unknown';
  } finally {
    prepared.cleanup(launchAttempted);
  }
}
