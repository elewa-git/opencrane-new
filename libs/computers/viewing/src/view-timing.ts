/** @file Measure desktop operations while keeping rejected values with their caller. */

/** Name each timed step from the first request to the end of delivery. */
export const ViewStage = {
  /** Check access before handing a one-use ticket to the viewer. */
  Ticket: 'ticket_issue',
  /** Redeem the ticket while opening the browser socket. */
  Upgrade: 'websocket_upgrade',
  /** Record the start before allowing any desktop bytes through. */
  Audit: 'start_audit',
  /** Connect Server to the desktop stream. */
  Open: 'upstream_open',
  /** Verify that the running Pod belongs to the saved Computer. */
  Pod: 'pod_lookup',
  /** Measure the wait for the first bytes from the desktop. */
  UpstreamBytes: 'first_upstream_bytes',
  /** Measure the wait for the first picture sent to the browser. */
  BrowserFrame: 'first_browser_frame',
  /** Check whether permission to display the desktop is still current. */
  Check: 'lease_check',
  /** Suspend delivery while permission cannot be confirmed. */
  Pause: 'lease_pause',
  /** Resume delivery after a successful check. */
  Resume: 'lease_resume',
  /** End this viewing session. */
  Stop: 'stop',
} as const;

/** Record how far a timed operation got without logging its input or error. */
export const ViewOutcome = {
  /** The requested operation has begun. */
  Started: 'started',
  /** The operation completed successfully. */
  Succeeded: 'ok',
  /** The viewer lacks permission. */
  Denied: 'denied',
  /** The operation raised an error. */
  Failed: 'error',
} as const;

/** Identify the access check that allowed or refused delivery. */
export const ViewPhase = {
  /** Check initial access before issuing the ticket. */
  Admission: 'admission',
  /** Check again before upgrading the browser connection. */
  Upgrade: 'upgrade',
  /** Confirm access after recording the start of the view. */
  AfterAudit: 'post_audit',
  /** Renew an existing viewing lease. */
  Renewal: 'renewal',
} as const;

/** Report how long the operation took and preserve the original failure for its caller. */
export async function timeStage<T>(
  work: () => Promise<T>,
  started: (() => void) | undefined,
  succeeded: (durationMs: number) => void,
  failed: (error: Error | undefined, durationMs: number) => void,
): Promise<T>
{
  const startedAt = performance.now();
  started?.();
  try {
    const result = await work();
    succeeded(performance.now() - startedAt);
    return result;
  } catch (error) {
    const elapsedMs = performance.now() - startedAt;
    const failure = error instanceof Error ? error : undefined;
    failed(failure, elapsedMs);
    throw error;
  }
}
