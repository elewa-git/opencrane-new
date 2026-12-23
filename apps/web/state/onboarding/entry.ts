import { z } from 'zod';
import { onboardingEntrySchema } from '@opencrane/protocol';

const paths = {
  survey: '/welcome/survey',
  persona: '/welcome/persona',
  welcome: '/welcome',
  workspace: '/workspace',
} as const;
type EntryResult = { kind: 'destination'; path: string } |
  { kind: 'disabled' } | { kind: 'signed-out' } | { kind: 'denied' };

class EntryRequestError extends Error {
  readonly status: number;

  /** Keep the HTTP status for diagnostics without retaining the reply. */
  constructor(status: number) {
    super('Onboarding progress unavailable');
    this.status = status;
  }
}

/** Share one deadline across the entry request and any waits for membership. */
export async function onboardingEntry(signal: AbortSignal, justJoined = false) {
  const deadline = new AbortController();
  const requestSignal = AbortSignal.any([signal, deadline.signal]);
  /** Stop the request and its response body with a recognisable timeout. */
  function expire() {
    deadline.abort(new DOMException('Onboarding progress check timed out', 'TimeoutError'));
  }
  const timer = setTimeout(expire, 10_000);
  try {
    return await readEntry(requestSignal, justJoined);
  } finally {
    clearTimeout(timer);
  }
}

/** Give the membership and permission workers time to apply a confirmed invitation. */
async function readEntry(signal: AbortSignal, justJoined: boolean): Promise<EntryResult> {
  for (;;) {
    signal.throwIfAborted();
    const response = await fetch('/api/onboarding/entry', { cache: 'no-store', signal });
    signal.throwIfAborted();
    if (response.status === 425 || (justJoined && response.status === 403)) {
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
async function parseEntry(response: Response): Promise<EntryResult> {
  switch (response.status) {
    case 204:
      return { kind: 'disabled' };
    case 401:
      return { kind: 'signed-out' };
    case 403:
      return { kind: 'denied' };
  }
  if (!response.ok) {
    throw new EntryRequestError(response.status);
  }
  const body: unknown = await response.json();
  const { next } = onboardingEntrySchema.parse(body);
  return { kind: 'destination', path: paths[next] };
}

/** Give the workers time to catch up without delaying cancellation. */
function waitForMembership(signal: AbortSignal) {
  /** End the wait as soon as the page closes or the shared deadline expires. */
  function wait(resolve: () => void, reject: (reason: unknown) => void) {
    /** Remove the listener before the next membership check. */
    function ready() {
      signal.removeEventListener('abort', cancel);
      resolve();
    }
    /** Preserve the original reason for cancelling the entry check. */
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    const timer = setTimeout(ready, 300);
    signal.addEventListener('abort', cancel, { once: true });
  }
  return new Promise<void>(wait);
}

/** Report the failure category without logging private words or exception text. */
export function reportEntryFailure(error: unknown, page: 'sign-in' | 'invitation' | 'workspace') {
  let cause: string | number = 'unexpected';
  if (error instanceof EntryRequestError) {
    cause = error.status;
  } else if (error instanceof z.ZodError) {
    cause = 'invalid response';
  } else if (error instanceof SyntaxError) {
    cause = 'invalid JSON';
  } else if (error instanceof TypeError) {
    cause = 'network';
  } else if (error instanceof DOMException && error.name === 'TimeoutError') {
    cause = 'timeout';
  }
  // Give the cause without recording the contents of a reply or an exception.
  console.warn('Could not check welcome progress', { page, cause });
}
