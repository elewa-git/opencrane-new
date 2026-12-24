/** @file Coordinate a registered operation with a supplied isolated worker launcher. */

import { prepareWorkerInput } from './worker-input.ts';
import { workerRequest } from './requests/worker-request.ts';
import type { Binding, Lookup } from './requests/worker-request.types.ts';

/** A missing exit leaves the registration consumed and the outcome unresolved. */
const DispatchResult = {
  /** Stop without starting a process. */
  Refused: 'refused',
  /** Do not start a second process when the first may still have run. */
  Unconfirmed: 'unknown',
  /** Wait for the scanner before making files available. */
  AwaitingScan: 'awaiting_scan',
} as const;
type DispatchResult = typeof DispatchResult[keyof typeof DispatchResult];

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
function ready(value: Readiness)
{
  return value.isolated === true && value.scanner === true && value.egress === true;
}

/** Wait for one exit or return no result when the process cannot be observed. */
function exitResult(worker: WorkerProcess, wallMs: number): Promise<number | undefined>
{
  /** Settle on the first process exit, lost observation or deadline. */
  function observeExit(resolve: (result: number | undefined) => void)
  {
    let settled = false;
    const timer = setTimeout(timedOut, wallMs);
    /** Resolve once and release the deadline timer. */
    function finish(code: number | undefined)
    {
      if (settled)
        return;
      settled = true;
      clearTimeout(timer);
      resolve(code);
    }
    /** Request termination without assuming that the worker exited. */
    function timedOut()
    {
      try {
        worker.kill();
      } catch {
        // A missing exit remains unknown even if signalling failed.
      }
      finish(undefined);
    }
    /** Record the exit code supplied by the worker. */
    function exited(code: number)
    {
      finish(code);
    }
    /** Preserve uncertainty when exit observation fails. */
    function lost()
    {
      finish(undefined);
    }
    void worker.exit.then(exited, lost);
  }
  return new Promise(observeExit);
}

// Keep the result at awaiting_scan until a separate scanner and publisher prove the files safe.
// No caller may turn a missing exit into a retry: validation consumes the saved registration.
/** Check the operation before launch and leave successful output for a separate scan. */
export async function dispatchWorker(options: Dispatch): Promise<DispatchResult>
{
  if (!ready(options.ready))
    return DispatchResult.Refused;
  let plan: Plan;
  try {
    const now = options.now ?? Date.now;
    plan = workerRequest(options.frame, options.lookup, options.binding, now());
    if (!options.active(plan.identity) || !ready(options.ready))
      return DispatchResult.Refused;
  } catch {
    return DispatchResult.Refused;
  }

  let prepared: ReturnType<typeof prepareWorkerInput>;
  try {
    prepared = prepareWorkerInput(plan, options.parent);
  } catch {
    return DispatchResult.Refused;
  }

  // This path is supervisor-owned. The supplied launcher must prove UID and filesystem
  // isolation before readiness can be true. Production does not supply such a launcher.
  const root = `${options.parent}/${plan.identity.operationId}`;
  let launchAttempted = false;
  try {
    if (!options.active(plan.identity) || !ready(options.ready)) {
      return DispatchResult.Refused;
    }
    // Keep the files for scanning after any attempted launch, including a thrown launch.
    launchAttempted = true;
    const worker = options.launch(plan, root);
    const exit = await exitResult(worker, plan.limits.wallMs);
    if (exit !== 0)
      return DispatchResult.Unconfirmed;
    return DispatchResult.AwaitingScan;
  } catch {
    // An exception from a launcher cannot prove that it started no process.
    return DispatchResult.Unconfirmed;
  } finally {
    prepared.cleanup(launchAttempted);
  }
}
