import type { personalOAuthRefresh } from '@opencrane/models';
import { effectiveToolMode } from '@opencrane/events';
import type { Binding } from '@opencrane/authz';
import { memberAuthorisation } from '@opencrane/authz';
import type { EventStore } from '@opencrane/event-store';
import { history as modelHistory, readPersonalToolChoice, readConnectionSelection,
  assistantMayUsePersonalKey, readPersonalKeyAssistant } from '@opencrane/models';
import { applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable } from '@opencrane/projections';

export interface TurnToolReaderOptions {
  includeExpiredOAuth?: boolean;
  preparePersonalOAuth?: ReturnType<typeof personalOAuthRefresh>;
  silo: string;
  store: EventStore;
  binding: Binding;
  loadOAuthConfiguration?: (serverId: string) => Promise<unknown>;
}

/** Share the live turn's access and verified-account readers with connection notices. */
export function turnToolReaders(options: TurnToolReaderOptions) {
  async function readServer(serverId: string, requesterId?: string) {
    const rows = await modelHistory(options.store, `mcp-${serverId}`, options.silo,
      performance.now() + 10_000);
    let policy = emptyToolPolicy();
    for (const row of rows) {
      policy = applyToolPolicy(policy, row.event, row.sequence);
    }
    const discovered = policy.catalogue;
    if (!discovered || !isToolPolicyAvailable(policy)) {
      return undefined;
    }
    type Catalogue = NonNullable<typeof discovered>;
    function discoveryTool(tool: NonNullable<Catalogue['tools']>[number]) {
      return {
        name: tool.name,
        revision: tool.revision,
        ...(tool.definition ? { definition: tool.definition } : {}),
        ...(tool.review ? { review: tool.review } : {}),
      };
    }
    const discoveryTools = (discovered.tools ?? []).map(discoveryTool);
    const policyTools = [];
    for (const tool of policy.tools) {
      let mode = tool.mode;
      if (requesterId) {
        const choice = await readPersonalToolChoice(options.store, options.silo,
          requesterId, serverId, tool.name);
        mode = effectiveToolMode(mode, choice.mode);
      }
      const selected = { name: tool.name, revision: tool.revision,
        reviewed: tool.reviewed, mode,
        ...(tool.costCents === undefined ? {} : { costCents: tool.costCents }) };
      policyTools.push(selected);
    }
    return {
      serverId,
      connectionId: policy.connectionId,
      published: policy.published,
      accountMode: policy.accountMode,
      ...(discovered.serverInfo ? { serverInfo: discovered.serverInfo } : {}),
      discoveryTools,
      policyTools,
    };
  }
  async function canUseServer(serverId: string, subjectKind: 'person' | 'assistant',
    subjectId: string) {
    const auth = memberAuthorisation(options.binding);
    const permission = await auth.use(subjectKind, subjectId, 'mcp_server', serverId);
    return permission.allowed;
  }
  async function readSelection(requesterId: string, serverId: string, assistantId: string) {
    if (!options.binding) {
      return undefined;
    }
    if (!options.includeExpiredOAuth) {
      await options.preparePersonalOAuth?.(requesterId, serverId);
    }
    const readOptions = { loadConfiguration: options.loadOAuthConfiguration,
      includeExpiredOAuth: options.includeExpiredOAuth === true };
    // Load independent facts together so consent checks fit the turn's short time limit.
    const account = readConnectionSelection(options.store, options.binding,
      requesterId, serverId, readOptions);
    const deadline = performance.now() + 10_000;
    const assistant = readPersonalKeyAssistant(options.store, options.silo, assistantId, deadline);
    const [selection, rows] = await Promise.all([account, assistant]);
    if (selection.status === 'unavailable' || selection.status === 'saved_unverified') {
      return undefined;
    }
    if (selection.status === 'refresh_required' && !options.includeExpiredOAuth) {
      return undefined;
    }
    const consent = { ...selection, userId: requesterId };
    const assistantAllowed = assistantMayUsePersonalKey(consent, assistantId, rows);
    return { assistantAllowed, profileId: selection.profileId, profileRevision: selection.profileRevision,
      selectionRevision: selection.sequence, generation: selection.generation };
  }
  return { readServer, canUse: canUseServer, readSelection };
}
