/** @file Answer native Codex requests according to the restrictions of the current session. */

import {
  NativeRequestKind,
  NativeRequestOutcome,
} from '@opencrane/events-conversations-reports/native';
import { CodexNativeRequest } from '../../codex/notifications/native.ts';
import { jsonObject } from '../../json/message.ts';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import type { BridgeReport } from '../../reports/report-journal.types.ts';

const methodNotFound = -32601;
const consentAccepted = 'accept';
const requestDeclined = 'decline';

/** Choose the safe report category and outcome for a native method. */
export function nativeRefusal(method: string): Pick<BridgeReport, 'requestKind' | 'outcome'>
{
  switch (method) {
    case CodexNativeRequest.CommandApproval:
      return { requestKind: NativeRequestKind.Shell, outcome: NativeRequestOutcome.Declined };
    case CodexNativeRequest.FileChange:
      return { requestKind: NativeRequestKind.FileChange, outcome: NativeRequestOutcome.Declined };
    case CodexNativeRequest.Permissions:
      return { requestKind: NativeRequestKind.Permissions, outcome: NativeRequestOutcome.Unsupported };
    case CodexNativeRequest.UserInput:
      return { requestKind: NativeRequestKind.UserInput, outcome: NativeRequestOutcome.Unsupported };
    default:
      return { requestKind: NativeRequestKind.Other, outcome: NativeRequestOutcome.Unsupported };
  }
}

/** Answer each native request once per connection. */
export function nativeRequests(send: (reply: JsonObject) => void,
  report: (message: JsonObject) => void, privateTurn = false,
  permitPrivateConsent?: (message: JsonObject) => boolean)
{
  // Retain ids for the lifetime of this Codex connection, including after a turn ends.
  const answered = new Set<JsonValue>();
  /** Check the private consent exception or return the appropriate refusal. */
  function handle(frame: Record<string, JsonValue | undefined>)
  {
    const id = frame['id'];
    const method = frame['method'];
    if (id === undefined || typeof method !== 'string')
      return false;
    if (answered.has(id))
      return true;
    const message = jsonObject(frame);
    answered.add(id);
    const refusal = nativeRefusal(method);
    if (privateTurn && method === CodexNativeRequest.Consent
      && permitPrivateConsent?.(message)) {
      send({ id, result: { action: consentAccepted } });
      return true;
    }
    if (!privateTurn && refusal.outcome === NativeRequestOutcome.Declined) {
      send({ id, result: { decision: requestDeclined } });
    } else {
      let text = 'Native request is not supported';
      if (method === CodexNativeRequest.Consent)
        text = 'Native consent is not supported';
      if (privateTurn)
        text = 'Not available in a private turn';
      send({ id, error: { code: methodNotFound, message: text } });
    }
    report(message);
    return true;
  }
  return handle;
}
