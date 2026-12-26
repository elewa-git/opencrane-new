/** @file Release a candidate key only for the verification agent’s approved identity request. */

import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { requestIdentity } from '@opencrane/agents-personal-verification/check';
import type { IdentityRequest } from '@opencrane/agents-personal-verification/check.types';
import { losslessJson } from '@opencrane/events-json';
import { connectionSubjectSchema } from '@opencrane/events-connections/accounts';
import { exchangeRemote, prepareRemote } from '@opencrane/isolation/network/remote-https';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import { toolCallMethod } from '@opencrane/protocol-tools-requests/call';
import { jsonRpcVersion, toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';
import { credentialPatterns, containsCredentialText } from '@opencrane/secrets/credential-patterns';
import { confirmationWindowMs } from '@opencrane/tools-credentials-approval/channel';
import { unavailableIdentity } from '@opencrane/tools-credentials-registration/refusal';
import { keyCheckReference } from '@opencrane/tools-credentials-verification/check';
import type { ApproveIdentity } from '@opencrane/tools-credentials-approval/approval.types';
import type { CheckPersonalKey, KeyCheck } from '@opencrane/tools-credentials-verification/check.types';
import { toolRevisionHeader } from '@opencrane/tools-dispatch/route';

const identityTimeoutMs = 10_000;
const maximumReplyBytes = 16_384;

const identityFields = { subject: connectionSubjectSchema };
const identityResultFields = {
  isError: z.literal(false),
  structuredContent: z.object(identityFields),
};
const identityReplyFields = {
  jsonrpc: z.literal(jsonRpcVersion),
  id: z.string(),
  result: z.object(identityResultFields),
};
const identitySchema = z.object(identityReplyFields);

/** Keep the candidate inside Gateway. Give Approver only identifiers and the agent only a name. */
export function gatewayIdentity(
  approve: ApproveIdentity,
  network: RemoteNetwork = {},
): CheckPersonalKey
{
  /** Accept just one agent request for this member and this catalogue revision. */
  async function verify(input: KeyCheck): Promise<string>
  {
    const { material, ...fields } = input;
    const reference = keyCheckReference.safeParse(fields);
    if (!reference.success)
      throw new Error(unavailableIdentity);
    const permit = await approve(reference.data);
    let requested = false;

    /** Pin the address and recheck the grant before putting the key in the HTTPS header. */
    async function send(call: IdentityRequest): Promise<string>
    {
      const supplied = Object.keys(call.arguments);
      if (requested || call.name !== permit.toolName || supplied.length > 0)
        throw new Error(unavailableIdentity);
      requested = true;
      const timeout = AbortSignal.timeout(network.deadlineMs ?? identityTimeoutMs);
      const signal = permit.signal ? AbortSignal.any([permit.signal, timeout]) : timeout;
      const target = await prepareRemote(permit.locator, network, signal);
      const deadline = performance.now() + confirmationWindowMs;
      await permit.confirm();
      signal.throwIfAborted();
      const request = identityRequest(call.name, permit.catalogueRevision, material);
      const sendDeadline = { deadline, expiresAt: permit.expiresAt };
      const approved = { ...network, sendDeadline };
      const post = { raw: request.raw, headers: request.headers };
      const checks = { maximumBytes: maximumReplyBytes };
      const reply = await exchangeRemote(target, post, approved, signal, checks);
      return checkedSubject(reply.data, request.id, material);
    }

    try
    {
      return await requestIdentity(permit.toolName, send);
    }
    finally
    {
      permit.close?.();
    }
  }
  return verify;
}

/** Reject ambiguous JSON, replies to another request and subjects containing the credential. */
function checkedSubject(bytes: Uint8Array, requestId: string, material: string): string
{
  const decoderOptions = { fatal: true };
  const decoder = new TextDecoder('utf-8', decoderOptions);
  const text = decoder.decode(bytes);
  losslessJson(text);
  const reply = identitySchema.parse(JSON.parse(text));
  const subject = reply.result.structuredContent.subject;
  const patterns = credentialPatterns(material);
  if (reply.id !== requestId || containsCredentialText(subject, patterns))
    throw new Error(unavailableIdentity);
  return subject;
}

/** Build the empty-argument request and keep the credential in its HTTPS header. */
function identityRequest(toolName: string, revision: string, material: string)
{
  const id = randomUUID();
  const request = {
    jsonrpc: jsonRpcVersion,
    id,
    method: toolCallMethod,
    params: {
      name: toolName,
      arguments: {},
      _meta: { 'io.modelcontextprotocol/protocolVersion': toolProtocolVersion },
    },
  };
  const raw = JSON.stringify(request);
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json',
    authorization: `Bearer ${material}`,
    'mcp-protocol-version': toolProtocolVersion,
    'mcp-method': toolCallMethod,
    'mcp-name': toolName,
    [toolRevisionHeader]: revision,
  };
  return { id, raw, headers };
}
