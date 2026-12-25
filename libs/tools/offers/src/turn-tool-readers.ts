/** @file Supply the grants, catalogue and account checks used by chat and connection notices. */
import type { OAuthConfigurationLoader } from '@opencrane/models/oauth-selection';
import type { PreparePersonalOAuth } from '@opencrane/models/personal-mcp-dispatch.types';
import { effectiveToolMode } from '@opencrane/events-tools-permissions';
import type { Binding } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readConnectionSelection } from '@opencrane/models/connection-selection';
import { assistantMayUsePersonalKey, readPersonalKeyAssistant }
  from '@opencrane/models/personal-key-consent';
import { readPersonalToolChoice } from '@opencrane/models/tool-permissions';
import { readToolPolicy } from '@opencrane/models/tool-policy';
import { isToolPolicyAvailable } from '@opencrane/projections/tool-policy';

/** Use the silo and binding of the signed-in member to check the current offer. */
export interface TurnToolReaderOptions {
  /** Let connection notices recognise renewable accounts without offering expired tokens. */
  includeExpiredOAuth?: boolean;
  /** Refresh a personal account before checking whether this turn can use it. */
  preparePersonalOAuth?: PreparePersonalOAuth;
  /** Scope the policy and assistant reads to one installation. */
  silo: string;
  /** Read the latest saved choices and grants. */
  store: EventStore;
  /** Check requester and assistant permissions in the same silo. */
  binding: Binding;
  /** Read the current sign-in settings when checking the selected account. */
  loadOAuthConfiguration?: OAuthConfigurationLoader;
}

/** Share the live turn's access and verified-account readers with connection notices. */
export function turnToolReaders(options: TurnToolReaderOptions)
{
  /** Apply the member’s choices within the published limits for each tool. */
  async function readServer(serverId: string, requesterId?: string)
  {
    const policy = await readToolPolicy(options.store, options.silo, serverId,
      performance.now() + 10_000);
    const discovered = policy.catalogue;
    if (!discovered || !isToolPolicyAvailable(policy)) {
      return undefined;
    }
    type Catalogue = NonNullable<typeof discovered>;
    /** Keep the reviewed definition with its revision so callers can compare both. */
    function discoveryTool(tool: NonNullable<Catalogue['tools']>[number])
    {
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
  /** Check the person and the assistant separately before offering the server. */
  async function canUseServer(serverId: string, subjectKind: 'person' | 'assistant',
    subjectId: string)
  {
    const auth = memberAuthorisation(options.binding);
    const permission = await auth.use(subjectKind, subjectId, 'mcp_server', serverId);
    return permission.allowed;
  }
  /** Check the chosen account and the member’s consent for this assistant. */
  async function readSelection(requesterId: string, serverId: string, assistantId: string)
  {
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
