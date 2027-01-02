/** @file Read the saved welcome step and restrict redirects to known browser pages. */

import { z } from 'zod';
import { onboardingEntrySchema } from '@opencrane/protocol-agents-onboarding/entry';
import { WorkspaceAddress } from '../navigation/workspace/workspace-addresses';
import { OnboardingRoute } from '@opencrane/protocol-agents-onboarding/routes';
import { EntryKind, type EntryPage, type EntryResult } from './entry.types';

/** Bound the initial check, retries and body reads together. */
const entryDeadlineMs = 10_000;
/** Leave enough time for a just-accepted membership to become visible. */
const membershipWaitMs = 300;
/** Tell a missed deadline apart from a page closing during the request. */
const timeoutName = 'TimeoutError';

/** Interpret status codes before looking for a destination in the reply. */
const EntryStatus = {
  /** Setup is unavailable by design on this installation. */
  Disabled: 204,
  /** The current session has ended. */
  SignedOut: 401,
  /** Allow time for membership only immediately after joining. */
  Denied: 403,
  /** Access checks have not yet caught up with the saved membership. */
  Pending: 425,
} as const;

/** Open only a known local address, even if the server returns an unexpected page name. */
export const entryPaths = {
  /** Collect the answers needed to prepare a persona. */
  survey: '/welcome/survey',
  /** Show the proposed persona before approval. */
  persona: '/welcome/persona',
  /** Open the last welcome conversation. */
  welcome: '/welcome',
  /** Open the workspace when the member can leave setup. */
  workspace: WorkspaceAddress.Assistant,
} as const;

class EntryRequestError extends Error
{
  readonly status: number;

  /** Keep the HTTP status for diagnostics without retaining the reply. */
  constructor(status: number)
  {
    super('Onboarding progress unavailable');
    this.status = status;
  }
}

/** Share one deadline across the entry request and any waits for membership. */
export async function onboardingEntry(signal: AbortSignal, justJoined = false)
{
  const deadline = new AbortController();
  const requestSignal = AbortSignal.any([signal, deadline.signal]);
  /** Stop the request and its response body with a recognisable timeout. */
  function expire()
  {
    deadline.abort(new DOMException('Onboarding progress check timed out', timeoutName));
  }
  const timer = setTimeout(expire, entryDeadlineMs);
  try {
    return await readEntry(requestSignal, justJoined);
  } finally {
    clearTimeout(timer);
  }
}

/** Give the membership and permission workers time to apply a confirmed invitation. */
async function readEntry(signal: AbortSignal, justJoined: boolean): Promise<EntryResult>
{
  for (;;) {
    signal.throwIfAborted();
    const response = await fetch(OnboardingRoute.Entry, { cache: 'no-store', signal });
    signal.throwIfAborted();
    if (response.status === EntryStatus.Pending || (justJoined && response.status === EntryStatus.Denied)) {
      // Let Fetch finish the request before the browser checks membership again.
      const finishedReply = response.arrayBuffer();
      try {
        await Promise.all([finishedReply, waitForMembership(signal)]);
      } catch (error) {
        // A Fetch body read can report a generic abort instead of the deadline reason.
        signal.throwIfAborted();
        throw error;
      }
      continue;
    }
    return parseEntry(response);
  }
}

/** Keep disabled setup and access problems distinct from a checked destination. */
async function parseEntry(response: Response): Promise<EntryResult>
{
  switch (response.status) {
    case EntryStatus.Disabled:
      return { kind: EntryKind.Disabled };
    case EntryStatus.SignedOut:
      return { kind: EntryKind.SignedOut };
    case EntryStatus.Denied:
      return { kind: EntryKind.Denied };
  }
  if (!response.ok) {
    throw new EntryRequestError(response.status);
  }
  const { next } = onboardingEntrySchema.parse(await response.json());
  return { kind: EntryKind.Destination, path: entryPaths[next] };
}

/** Give the workers time to catch up without delaying cancellation. */
function waitForMembership(signal: AbortSignal)
{
  /** End the wait as soon as the page closes or the shared deadline expires. */
  function wait(resolve: () => void, reject: () => void)
  {
    /** Remove the listener before the next membership check. */
    function ready()
    {
      signal.removeEventListener('abort', cancel);
      resolve();
    }
    /** Wake readEntry immediately. Its throwIfAborted call preserves the original reason. */
    function cancel()
    {
      clearTimeout(timer);
      reject();
    }
    const timer = setTimeout(ready, membershipWaitMs);
    signal.addEventListener('abort', cancel, { once: true });
  }
  return new Promise<void>(wait);
}

/** Report the failure category without logging private words or exception text. */
export function reportEntryFailure(error: Error | undefined, page: EntryPage)
{
  let cause: string | number = 'unexpected';
  if (error instanceof EntryRequestError) {
    cause = error.status;
  } else if (error instanceof z.ZodError) {
    cause = 'invalid response';
  } else if (error instanceof SyntaxError) {
    cause = 'invalid JSON';
  } else if (error instanceof TypeError) {
    cause = 'network';
  } else if (error instanceof DOMException && error.name === timeoutName) {
    cause = 'timeout';
  }
  // Give the cause without recording the contents of a reply or an exception.
  console.warn('Could not check welcome progress', { page, cause });
}
