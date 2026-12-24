/** @file Verify which process answered a private Memory challenge in the selected container. */

import { z } from 'zod';

import { isProtectionFailure, type ProtectionFailure }
  from '@opencrane/isolation/protection/failure';

/** Identify the installation that received this single challenge. */
type ProcessChallenge = {
  /** Container selected by the deployment owner. */
  containerId: string;
  /** Silo and event stream checked for this attempt. */
  installationId: string;
  /** Identity of the running computer before sending the challenge. */
  computerInstallationId: string;
  /** Random identifier that must come back in this reply. */
  challengeId: string;
};

const firstProcess = 1;
const processId = z.int();
const clockTicks = z.string();
const replyBody = z.json();

/** Require the supervisor to be the first process in the container. */
export const supervisorPid = z.literal(firstProcess);

/** Require the bridge and the proxy to run as children of the supervisor. */
export const servicePid = processId.gt(firstProcess);

/** Report a changed installation separately from an unreadable response. */
export const ProcessRefusal = {
  /** Refuse a response issued for a different installation or challenge. */
  Changed: 'private_process_identity_changed',
  /** Reject incomplete or extra fields without revealing process details. */
  Unreadable: 'private_process_unreadable',
} as const satisfies Record<string, ProtectionFailure>;

const refusal = z.strictObject({
  result: z.custom<ProtectionFailure>(isProtectionFailure),
});

/** Bind a proof or a fixed refusal to all four fields sent by the collector. */
export function processReply(request: ProcessChallenge, pid: z.ZodType<number>)
{
  const proof = z.strictObject({
    result: z.literal(true),
    pid,
    startTime: clockTicks.regex(/^[1-9][0-9]*$/u),
  });

  /** Preserve a different identity as a separate failure from an unreadable process. */
  function verify(response: z.core.util.JSONType): true | ProtectionFailure
  {
    if (!response || typeof response !== 'object' || Array.isArray(response))
      return ProcessRefusal.Unreadable;

    const fields = { ...response };
    for (const [name, expected] of Object.entries(request))
    {
      if (fields[name] !== expected)
        return ProcessRefusal.Changed;
      delete fields[name];
    }

    const accepted = proof.safeParse(fields);
    if (accepted.success)
      return true;
    const refused = refusal.safeParse(fields);
    if (refused.success)
      return refused.data.result;
    return ProcessRefusal.Unreadable;
  }

  return replyBody.transform(verify);
}
