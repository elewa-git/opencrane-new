/**
 * @file Read the history that a Memory request needs before its short access check.
 *
 * Long histories and permission receipts are read here with their own time limit. The result says
 * what was saved and applied. It never grants access.
 */
import { prepareCatalogueHistory } from '@opencrane/tools-catalogue-authority';
import type { DecisionConversationReader } from '@opencrane/models-decisions-conversation';
import { memberAuthorisation, grantStream } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import { memoryHistory } from '@opencrane/memory/access-history';
import { z } from 'zod';
import { grantRevokedDataSchema } from '@opencrane/events-grants';
import { readFacts, writeFacts } from '@opencrane/events-grants/changes';
import { legacyIdentifierTextSchema } from '@opencrane/events-grants/legacy-identifier';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { ThreadIdentity } from '@opencrane/memory-tools/tool-context.types';
import { prepareMemoryActivity } from './memory-activity.procedure-step.ts';

/** Collect history and matching access receipts before the turn's final permission check. */
export async function prepareMemoryReads(store: EventStore, binding: Binding,
  claims: ThreadIdentity, parsed: ReturnType<typeof parseMemoryRequest>,
  conversationHistory?: DecisionConversationReader) {
  const deadline = performance.now() + 10_000;
  const activityOptions = { deadline, conversationHistory };
  const activity = await prepareMemoryActivity(store, binding, claims, parsed, activityOptions);
  await prepareCatalogueHistory(store, binding.silo, 'memory', deadline);
  const readScopes: string[] = [];
  const writeScopes: string[] = [];
  if (parsed.input) {
    readScopes.push(parsed.input.scopeId);
    if (parsed.input.operation !== 'recall') {
      writeScopes.push(parsed.input.scopeId);
    }
  }
  const applied = await prepareMemoryReceipts(store, binding, claims, activity.conversation,
    readScopes, writeScopes, deadline);
  return { activity, applied };
}

const teamReferences = z.object({
  kind: sessionAssistantSchema.shape.kind.optional().catch(undefined),
  granteeKind: grantRevokedDataSchema.shape.granteeKind.catch(undefined),
});
const teamOwner = z.object({ ownerId: legacyIdentifierTextSchema });
const teamGrant = z.object({ granteeId: legacyIdentifierTextSchema });

/** Convert only the ids of teams that this assistant or grant actually names. */
function includeTeams(subjects: Set<string>, row: StoredEvent)
{
  const roles = readEventFields(row.event, teamReferences);
  if (!roles.success)
    throw roles.error;
  if (row.event.type === 'assistant.created' &&
      roles.data.kind === sessionAssistantSchema.shape.kind.enum.team)
  {
    const owner = readEventFields(row.event, teamOwner);
    if (!owner.success)
      throw owner.error;
    subjects.add('team-' + owner.data.ownerId);
  }
  if (roles.data.granteeKind === grantRevokedDataSchema.shape.granteeKind.unwrap().enum.team)
  {
    const grant = readEventFields(row.event, teamGrant);
    if (!grant.success)
      throw grant.error;
    subjects.add('team-' + grant.data.granteeId);
  }
}

/** Reuse applied receipt facts for these events without caching a permission decision. */
export async function prepareMemoryReceipts(store: EventStore, binding: Binding,
  claims: ThreadIdentity, conversation: StoredEvent[], readScopes: Iterable<string>,
  writeScopes: Iterable<string>, deadline: number) {
  const subjects = new Set([`ownership-${claims.silo}`, `member-${claims.requester}`,
    `assistant-${claims.assistant}`, grantStream('mcp_server', 'memory')]);
  for (const scopeId of readScopes) {
    subjects.add(grantStream(readFacts, scopeId));
  }
  for (const scopeId of writeScopes) {
    subjects.add(grantStream(writeFacts, scopeId));
  }
  const rows = [...conversation];
  for (const subject of subjects) {
    const loaded = await memoryHistory(store, subject, claims.silo, deadline);
    rows.push(...loaded);
    for (const row of loaded)
      includeTeams(subjects, row);
  }
  const receipts = new Map<string, boolean>();
  const auth = memberAuthorisation(binding);
  for (const row of rows) {
    if (row.event.subject.startsWith('conversation-') &&
        !['conversation.created', 'participant.added', 'participant.removed']
          .includes(row.event.type)) continue;
    const applied = await auth.applied(row.event.id);
    if (performance.now() >= deadline) throw new Error('Memory preparation expired');
    receipts.set(row.event.id, applied);
  }
  /** Tell whether the permission service had applied this event when the receipts were read. */
  function applied(eventId: string) {
    // Keep only receipt facts. Permission checks still run for the signed request.
    return Promise.resolve(receipts.get(eventId) === true);
  }
  return applied;
}
