/** @file Check one reviewed identity tool before a personal key can enter custody. */
import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { losslessJson } from '@opencrane/events-json';
import { connectionSubjectSchema } from '@opencrane/events-connections/accounts';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { exchangeRemote, prepareRemote } from '@opencrane/isolation/network/remote-https';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import { toolCallMethod } from '@opencrane/protocol-tools-requests/call';
import { jsonRpcVersion, toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';
import { credentialPatterns, containsCredentialText } from '@opencrane/secrets/credential-patterns';
import { toolRevisionHeader } from '@opencrane/tools-dispatch/route';

import { toolPolicyFromRows } from './tool-policy.ts';

type ReviewedTool = ReturnType<typeof toolPolicyFromRows>['tools'][number];

/** Keep the member's candidate key separate from the saved, administrator-reviewed tool. */
interface BearerIdentityInput
{
  /** Supply only the saved catalogue history for the selected server. */
  rows: StoredEvent[];
  /** Use the candidate once. Never include it in a reply or an event. */
  material: string;
  /** Allow the test fixture to supply a pinned HTTPS endpoint. */
  network?: RemoteNetwork;
}

/** Report an unverified identity to the account route without returning the underlying failure. */
export class BearerIdentityRefused extends Error
{
}

const identityTimeoutMs = 10_000;
const maximumReplyBytes = 16_384;
const unavailable = 'Identity check unavailable';

const registrationFields = { kind: z.literal(ToolServerSource.Remote), locator: z.url() };
const registrationSchema = z.object(registrationFields);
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

/** Check only the administrator's reviewed tool. Leave an absent identity tool unverified. */
export async function verifyBearerIdentity(input: BearerIdentityInput)
{
  try
  {
    return await checkIdentity(input);
  }
  catch (cause)
  {
    throw new BearerIdentityRefused('Identity not verified', { cause });
  }
}

/** Find the registered address independently of any URL supplied by the member. */
function isRegistration(row: StoredEvent)
{
  return row.event.type === ToolRegistrationEventType.Registered;
}

/** Resolve one free, read-only identity tool from the administrator's published review. */
export function reviewedIdentity(rows: StoredEvent[])
{
  const policy = toolPolicyFromRows(rows);
  if (!policy.identityTool)
    return undefined;

  /** Resolve the tool from the current catalogue and return its reviewed revision. */
  function namedIdentity(tool: ReviewedTool)
  {
    return tool.name === policy.identityTool;
  }

  const tool = policy.tools.find(namedIdentity);
  if (!policy.serverId || !policy.catalogue || !tool?.readOnly || !tool.reviewed || tool.costCents !== 0 ||
      policy.accountMode !== ToolAccountMode.Personal || !policy.published)
    throw new Error(unavailable);

  const registration = rows.findLast(isRegistration);
  const source = registrationSchema.parse(registration?.event.data);
  return {
    serverId: policy.serverId,
    sequence: policy.sequence,
    locator: source.locator,
    toolName: tool.name,
    toolRevision: tool.revision,
    catalogueRevision: policy.catalogue.schemaDigest,
  };
}

type IdentityReview = NonNullable<ReturnType<typeof reviewedIdentity>>;

/** Bind a verified subject to the saved registration and the reviewed tool revision. */
export function identityEvidence(review: IdentityReview, subject: string)
{
  const account = {
    issuer: review.locator,
    subject,
    scopes: [],
    expiresAt: Number.MAX_SAFE_INTEGER,
  };
  const { toolName, toolRevision } = review;
  return { toolName, toolRevision, account };
}

/** Make one read-only call after checking the review, price and publication status. */
async function checkIdentity(input: BearerIdentityInput)
{
  const review = reviewedIdentity(input.rows);
  if (!review)
    return undefined;
  const network = input.network ?? {};
  const signal = AbortSignal.timeout(network.deadlineMs ?? identityTimeoutMs);
  const request = identityRequest(review.toolName, review.catalogueRevision, input.material);
  const target = await prepareRemote(review.locator, network, signal);
  const reply = await exchangeRemote(
    target, request.raw, request.headers, network, signal, maximumReplyBytes,
  );
  const subject = checkedSubject(reply.data, request.id, input.material);
  return identityEvidence(review, subject);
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
    throw new Error(unavailable);
  return subject;
}

/** Build the empty-argument request and keep the credential in its HTTPS header. */
function identityRequest(toolName: string, revision: string | undefined, material: string)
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
