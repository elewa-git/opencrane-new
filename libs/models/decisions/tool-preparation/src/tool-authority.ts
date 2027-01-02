/**
 * @file Check access to a tool again just before the call is sent.
 *
 * Preparing and sending can be far apart, because the gateway may first need a saved credential.
 * The first reading never counts as permission. Access is confirmed when the call goes out.
 */
import { confirmDecisionAccess, type decisionActivity } from '@opencrane/models-decisions-activity';
import type { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  decisionAuthorityFence, prepareAuthorityFacts, checkAuthorityPermissions, type authorityFence,
} from '@opencrane/authz-checks/authority';
import { requirePermissions } from '@opencrane/authz-checks/permission-refusals';

/** Name the people, chat and tool server behind one call. */
export interface ToolAuthorityRequest {
  /** Name the member who asked for the work. */
  requesterId: string;
  /** Name the assistant that makes the call. */
  assistantId: string;
  /** Name the conversation where the call was made. */
  conversationId: string;
  /** Name the tool server that receives the call. */
  serverId: string;
  /** Reuse the conversation events already read for this decision. */
  conversationRows: StoredEvent[];
}

/** Prepare saved facts per dispatch. A prepared result never grants permission to send. */
async function prepareToolAuthority(store: EventStore, binding: Binding,
  request: ToolAuthorityRequest, deadline: number) {
  const head = await store.head(undefined, deadline);
  /** Ignore added records here. The later access check watches them instead. */
  function include() {}
  const fresh = { head, deadline, include };
  const input = { requester: request.requesterId, assistant: request.assistantId,
    conversation: request.conversationId, resourceType: 'mcp_server',
    resourceId: request.serverId, conversationRows: request.conversationRows, fresh };
  const saved = await prepareAuthorityFacts(store, binding, input);
  const positions = new Map<string, number>();
  for (const subject of saved.subjects) positions.set(subject, head);
  /** Ask the permission service again and require unchanged access before the call is sent. */
  async function confirm(current: Awaited<ReturnType<typeof decisionAuthorityFence>>) {
    const auth = memberAuthorisation(binding);
    const decisions = await checkAuthorityPermissions(auth, input);
    requirePermissions(decisions);
    await current();
  }
  return { subjects: saved.subjects, positions, confirm };
}

/** Add the turn and loaded notes, which must also still be valid for a member's own account. */
export interface PersonalToolAccessRequest extends ToolAuthorityRequest {
  /** Check that the turn has not been stopped or changed. */
  activity: Pick<Awaited<ReturnType<typeof decisionActivity>>, 'confirm'>;
  /** Show that the call relies on an approval, so its withdrawal must stop the call. */
  needsApproval: boolean;
  /** Check that any notes the turn has loaded are still allowed. */
  memory: Pick<Awaited<ReturnType<typeof prepareLoadedMemory>>, 'confirm'>;
}

/** Keep preparation separate from the live checks used at each send boundary. */
export function personalToolAccess(store: EventStore, binding: Binding,
  request: PersonalToolAccessRequest) {
  let prepared: Awaited<ReturnType<typeof prepareToolAuthority>> | undefined;
  /** Read the saved access facts before the credential is released. */
  async function prepare(deadline: number) {
    prepared = await prepareToolAuthority(store, binding, request, deadline);
  }
  /** Check the turn, access and loaded notes just before sending. Requires `prepare` first. */
  async function confirm() {
    if (!prepared) throw new Error('Personal authority not prepared');
    const snapshot = { deadline: Infinity, positions: prepared.positions };
    const current = await decisionAuthorityFence(store, performance.now(),
      prepared.subjects, request.requesterId, request.assistantId, undefined, snapshot);
    /** Repeat the check of saved access changes without its return value. */
    async function checkCurrent() {
      await current();
    }
    const authority = { include: current.include, head: current.head, deadline: current.deadline };
    const fresh = Object.assign(checkCurrent, authority);
    await confirmDecisionAccess(request.activity, current, request.needsApproval, true);
    await prepared.confirm(current);
    await request.memory.confirm(fresh, true);
    await confirmDecisionAccess(request.activity, current, request.needsApproval, true);
  }
  const preparation = { prepare };
  return Object.assign(confirm, preparation);
}

/** Keep the original access deadline for a server that needs no personal key. */
export function toolAccessWithinDeadline(store: EventStore, binding: Binding,
  request: ToolAuthorityRequest, fresh: Awaited<ReturnType<typeof authorityFence>>) {
  let prepared: Awaited<ReturnType<typeof prepareToolAuthority>> | undefined;
  /** Read the saved access facts within the time left for this decision. */
  async function prepare(deadline: number) {
    const originalDeadline = Math.min(deadline, fresh.deadline);
    prepared = await prepareToolAuthority(store, binding, request, originalDeadline);
    fresh.include(...prepared.subjects);
  }
  /** Keep using the access check that began with this decision. */
  async function confirmOriginal() {
    await fresh();
    return false;
  }
  const snapshot = { include: fresh.include, head: fresh.head, deadline: fresh.deadline };
  const current = Object.assign(confirmOriginal, snapshot);
  /** Check current access just before sending. Requires `prepare` first. */
  async function confirm() {
    if (!prepared) throw new Error('Tool authority not prepared');
    await prepared.confirm(current);
  }
  const preparation = { prepare };
  return Object.assign(confirm, preparation);
}
