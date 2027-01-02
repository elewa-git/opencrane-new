/** @file Load the process protection helper and check its result before each private operation. */
import { createRequire } from 'node:module';
import { isProtectionFailure, type ProtectionFailure } from './protection-failure.ts';

const require = createRequire(import.meta.url);
type Helper = { protect(): unknown; check(): unknown };
let helper: Helper | undefined;
let started: true | ProtectionFailure = 'helper_unavailable';

/** Require both native operations before attempting to protect the process. */
function isHelper(value: unknown): value is Helper {
  return value !== null && typeof value === 'object' &&
    'protect' in value && typeof value.protect === 'function' &&
    'check' in value && typeof value.check === 'function';
}

/** Keep unrecognised native results out of replies and logs. */
function measuredResult(value: unknown): true | ProtectionFailure {
  if (value === true || isProtectionFailure(value)) {
    return value;
  }
  return 'helper_unavailable';
}

/** Protect once and check again without repairing a later loss of protection. */
export function runnerProtected(): true | ProtectionFailure {
  try {
    if (!helper) {
      const loaded: unknown = require('./runner-protection.node');
      if (!isHelper(loaded)) {
        return 'helper_unavailable';
      }
      helper = loaded;
      started = measuredResult(helper.protect());
    }
    // Measure again without repairing dumpability after an identity change.
    if (started !== true) {
      return started;
    }
    return measuredResult(helper.check());
  } catch {
    return 'helper_unavailable';
  }
}
