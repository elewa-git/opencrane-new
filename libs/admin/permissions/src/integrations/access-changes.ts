/** @file Check, record and confirm changes to a tool server’s grants. */

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { providerAuthority, ProviderConflict }
  from '@opencrane/models-providers-registry';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { history } from '@opencrane/event-store/event-history';
import { modelAccessCommandSchema, modelAccessReceiptSchema, modelAccessChangeSchema }
  from '@opencrane/protocol-models-access';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people-groups/options';
import { TargetConflict } from '@opencrane/models-access/errors';
import { checkOriginal, appendGrant, prepareTargets }
  from '@opencrane/tools-catalogue-access/access-changes';

const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id });
const changeParameters = parameters.extend({ commandId: id });
const modelIdField = { modelId: true } as const;
const serverIdField = { serverId: id };
const receiptWithoutModel = modelAccessReceiptSchema.omit(modelIdField);
const receiptSchema = receiptWithoutModel.extend(serverIdField);
const changeWithoutModel = modelAccessChangeSchema.omit(modelIdField);
const changeSchema = changeWithoutModel.extend(serverIdField);

/** Return only the saved change id, command and position for this resource. */
function receipt(row: StoredEvent, serverId: string) {
  const result = { status: 'appended', serverId,
    commandId: row.event.commandId, operation: row.event.type,
    sequence: row.sequence, changeId: row.event.id };
  return receiptSchema.parse(result);
}

/** Require a current administrator before checking and saving a tool grant. */
export async function writeToolAccess(request: FastifyRequest, reply: FastifyReply,
  options: ModelAccessOptions, memberId: string) {
  const { serverId } = parameters.parse(request.params);
  const input = modelAccessCommandSchema.parse(request.body);
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  const subject = grantStream('mcp_server', serverId);
  const deadline = performance.now() + 10_000;
  const rows = await history(options.store, subject, options.silo, deadline);
  const type = input.action === 'grant' ? 'grant.given' : 'grant.revoked';
  const data = { resourceType: 'mcp_server', resourceId: serverId,
    granteeId: input.granteeId, granteeKind: input.granteeKind,
    ...(input.action === 'grant' ? { grantedBy: memberId } : { revokedBy: memberId }) };
  const event = serverEvent({ commandId: input.commandId, subject, silo: options.silo,
    type, data,
    principal: { kind: 'human' as const, id: memberId } });
  /** Identify a repeated command before attempting to save another event. */
  function matchesCommand(row: StoredEvent) {
    return row.event.commandId === input.commandId;
  }
  const previous = rows.find(matchesCommand);
  if (previous) {
    const index = rows.indexOf(previous);
    if ((rows[index - 1]?.sequence ?? 0) !== input.expectedSequence) throw new ProviderConflict();
    checkOriginal(previous, event);
    await providerAuthority(options.store, options.binding, memberId);
    return reply.send(receipt(previous, serverId));
  }
  if ((rows.at(-1)?.sequence ?? 0) !== input.expectedSequence) throw new ProviderConflict();
  const positions = await prepareTargets(options, input, serverId, deadline);
  const fresh = await providerAuthority(options.store, options.binding, memberId);
  /** Check authority and the target again before confirming a change. */
  async function confirm() {
    await fresh();
    for (const [stream, position] of positions) {
      if (await options.store.head(stream, fresh.deadline) !== position) {
        throw new TargetConflict('target_changed');
      }
    }
    await fresh();
  }
  await confirm();
  const saved = await appendGrant(options, event, input.expectedSequence, fresh.deadline, confirm);
  return reply.send(receipt(saved, serverId));
}

/** Check current admin access before reporting a previous tool grant command. */
export async function readToolAccessChange(request: FastifyRequest, reply: FastifyReply,
  options: ModelAccessOptions, memberId: string) {
  const { serverId, commandId } = changeParameters.parse(request.params);
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  const rows = await history(options.store, grantStream('mcp_server', serverId),
    options.silo, performance.now() + 10_000);
  /** Identify a repeated command before attempting to save another event. */
  function matchesCommand(row: StoredEvent) {
    return row.event.commandId === commandId;
  }
  const original = rows.find(matchesCommand);
  if (!original) {
    const response = { status: 'unknown' };
    reply.code(404);
    return reply.send(response);
  }
  // Confirm this event in the generic inventory worker, never the model-only checkpoint.
  const content = await options.db.query(
    'SELECT event_id FROM projection_events WHERE projection = $1 AND event_id = $2',
    ['members', original.event.id]);
  const applied = await memberAuthorisation(options.binding).applied(original.event.id);
  const projection = { content: content.rows.length ? 'current' : 'applying',
    iam: applied ? 'current' : 'applying' };
  const response = { ...receipt(original, serverId), projection,
    currentSequence: rows.at(-1)?.sequence ?? 0 };
  const validatedResponse = changeSchema.parse(response);
  return reply.send(validatedResponse);
}
