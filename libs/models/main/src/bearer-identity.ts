/** @file Check a personal tool credential against the identity lookup reviewed by an administrator. */
import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { losslessJson } from '@opencrane/events/lossless-json';
import { exchangeRemote, prepareRemote } from '@opencrane/isolation/network/remote-https';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import { credentialPatterns, containsCredentialText } from '@opencrane/secrets/credential-patterns';
import { toolRevisionHeader } from '@opencrane/tools-dispatch/route';

import { toolPolicyFromRows } from './tool-policy.ts';

type ReviewedTool = ReturnType<typeof toolPolicyFromRows>['tools'][number];

interface BearerIdentityInput {
  rows: StoredEvent[];
  material: string;
  network?: RemoteNetwork;
}
export class BearerIdentityRefused extends Error {}

const registrationFields = { kind: z.literal('remote'), locator: z.url() };
const registrationSchema = z.object(registrationFields);
const subjectTextSchema = z.string();
const subjectSchema = subjectTextSchema.regex(/^[\x21-\x7e]{1,255}$/u);
const identityFields = { subject: subjectSchema };
const identityResultFields = {
  isError: z.literal(false),
  structuredContent: z.object(identityFields),
};
const identityReplyFields = {
  jsonrpc: z.literal('2.0'),
  id: z.string(),
  result: z.object(identityResultFields),
};
const identitySchema = z.object(identityReplyFields);

/** Check only the admin's reviewed read-only tool; never accept a tool name from a member. */
export async function verifyBearerIdentity(input: BearerIdentityInput) {
  try {
    return await checkIdentity(input);
  } catch (error) {
    throw new BearerIdentityRefused('Identity not verified', { cause: error });
  }
}

async function checkIdentity(input: BearerIdentityInput) {
  const policy = toolPolicyFromRows(input.rows);
  if (!policy.identityTool) {
    return undefined;
  }
  function namedIdentity(tool: ReviewedTool) {
    return tool.name === policy.identityTool;
  }
  const tool = policy.tools.find(namedIdentity);
  if (!tool?.readOnly || !tool.reviewed || tool.costCents !== 0 ||
      policy.accountMode !== 'personal' || !policy.published) {
    throw new Error('Identity check unavailable');
  }
  function isRegistration(row: StoredEvent) {
    return row.event.type === 'mcp.server_registered';
  }
  const registration = input.rows.findLast(isRegistration);
  const source = registrationSchema.parse(registration?.event.data);
  const network = input.network ?? {};
  const signal = AbortSignal.timeout(network.deadlineMs ?? 10_000);
  const request = identityRequest(policy.identityTool, policy.catalogue?.schemaDigest, input.material);
  const target = await prepareRemote(source.locator, network, signal);
  const reply = await exchangeRemote(target, request.raw, request.headers, network, signal, 16_384);
  const decoderOptions = { fatal: true };
  const decoder = new TextDecoder('utf-8', decoderOptions);
  const text = decoder.decode(reply.data);
  losslessJson(text);
  const replyBody: unknown = JSON.parse(text);
  const parsed = identitySchema.parse(replyBody);
  const subject = parsed.result.structuredContent.subject;
  const patterns = credentialPatterns(input.material);
  if (parsed.id !== request.id || containsCredentialText(subject, patterns)) {
    throw new Error('Identity check unavailable');
  }
  const account = {
    issuer: source.locator,
    subject,
    scopes: [],
    expiresAt: Number.MAX_SAFE_INTEGER,
  };
  return { toolName: tool.name, toolRevision: tool.revision, account };
}

/** Build a request for the reviewed identity tool. Keep its bearer value out of logs and events. */
function identityRequest(toolName: string, revision: string | undefined, material: string) {
  const id = randomUUID();
  const version = '2026-07-28';
  const request = {
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: {
      name: toolName,
      arguments: {},
      _meta: { 'io.modelcontextprotocol/protocolVersion': version },
    },
  };
  const raw = JSON.stringify(request);
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json',
    authorization: `Bearer ${material}`,
    'mcp-protocol-version': version,
    'mcp-method': 'tools/call',
    'mcp-name': toolName,
    [toolRevisionHeader]: revision,
  };
  return { id, raw, headers };
}
