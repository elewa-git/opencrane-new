/** @file Answer native Codex requests according to the restrictions of the current session. */

import type { BridgeReport } from '../../reports/report-journal.ts';

/** Choose the safe report category and outcome for a native method. */
export function nativeRefusal(method: string): Pick<BridgeReport, 'requestKind' | 'outcome'> {
  switch (method) {
    case 'item/commandExecution/requestApproval':
      return { requestKind: 'shell', outcome: 'declined' };
    case 'item/fileChange/requestApproval':
      return { requestKind: 'file_change', outcome: 'declined' };
    case 'item/permissions/requestApproval':
      return { requestKind: 'permissions', outcome: 'unsupported' };
    case 'item/tool/requestUserInput':
      return { requestKind: 'user_input', outcome: 'unsupported' };
    default:
      return { requestKind: 'other', outcome: 'unsupported' };
  }
}

/** Answer each native request once per connection. */
export function nativeRequests(send: (reply: Record<string, unknown>) => void,
  report: (message: Record<string, unknown>) => void, privateTurn = false,
  permitPrivateConsent?: (message: Record<string, unknown>) => boolean) {
  // Retain ids for the lifetime of this Codex connection, including after a turn ends.
  const answered = new Set<unknown>();
  /** Check the private consent exception or return the appropriate refusal. */
  function handle(message: Record<string, unknown>) {
    const id = message['id'];
    const method = message['method'];
    if (id === undefined || typeof method !== 'string') return false;
    if (answered.has(id)) return true;
    answered.add(id);
    const refusal = nativeRefusal(method);
    if (privateTurn && method === 'mcpServer/elicitation/request'
      && permitPrivateConsent?.(message)) {
      send({ id, result: { action: 'accept' } });
      return true;
    }
    if (!privateTurn && refusal.outcome === 'declined') {
      send({ id, result: { decision: 'decline' } });
    } else {
      let text = 'Native request is not supported';
      if (method === 'mcpServer/elicitation/request') text = 'Native consent is not supported';
      if (privateTurn) text = 'Not available in a private turn';
      send({ id, error: { code: -32601, message: text } });
    }
    report(message);
    return true;
  }
  return handle;
}
