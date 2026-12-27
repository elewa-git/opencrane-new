/** @file Supply the grants, catalogue and account checks used by chat and connection notices. */
import { effectiveToolMode } from '@opencrane/events-tools-permissions';
import { AssistantGrantResource } from '@opencrane/events-agents/kinds';
import { memberAuthorisation } from '@opencrane/authz/members';
import { ConnectionSelectionStatus } from '@opencrane/tools-credentials-choice/status';
import { readConnectionSelection } from '@opencrane/tools-credentials-choice';
import { assistantMayUsePersonalKey, readPersonalKeyAssistant }
  from '@opencrane/tools-credentials-consent';
import { readPersonalToolChoice } from '@opencrane/tools-personal-permissions';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { isToolPolicyAvailable } from '@opencrane/projections-tools-policy';
import type { ReportedTool, ToolSubject, TurnToolReaderOptions, TurnToolServerState }
  from './turn-tools.types.ts';

/** Keep the reviewed definition with its revision so callers can compare both. */
function discoveryTool(tool: ReportedTool)
{
  return {
    name: tool.name,
    revision: tool.revision,
    ...(tool.definition ? { definition: tool.definition } : {}),
    ...(tool.review ? { review: tool.review } : {}),
  };
}

const accessReadMilliseconds = 10_000;

/** Share the live turn's access and verified-account readers with connection notices. */
export function turnToolReaders(options: TurnToolReaderOptions)
{
  /** Apply the member’s choices within the published limits for each tool. */
  async function readServer(serverId: string, requesterId?: string)
  {
    const policy = await readToolPolicy(options.store, options.silo, serverId,
      performance.now() + accessReadMilliseconds);
    const discovered = policy.catalogue;
    if (!discovered || !isToolPolicyAvailable(policy)) {
      return undefined;
    }
    const discoveryTools = (discovered.tools ?? []).map(discoveryTool);
    const policyTools: TurnToolServerState['policyTools'] = [];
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
  async function canUseServer(serverId: string, subjectKind: ToolSubject, subjectId: string)
  {
    const auth = memberAuthorisation(options.binding);
    const resource = AssistantGrantResource.ToolServer;
    const permission = await auth.use(subjectKind, subjectId, resource, serverId);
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
    const deadline = performance.now() + accessReadMilliseconds;
    const assistant = readPersonalKeyAssistant(options.store, options.silo, assistantId, deadline);
    const [selection, rows] = await Promise.all([account, assistant]);
    if (selection.status === ConnectionSelectionStatus.Unavailable ||
        selection.status === ConnectionSelectionStatus.SavedUnverified) {
      return undefined;
    }
    if (selection.status === ConnectionSelectionStatus.RefreshRequired &&
        !options.includeExpiredOAuth) {
      return undefined;
    }
    const consent = { ...selection, userId: requesterId };
    const assistantAllowed = assistantMayUsePersonalKey(consent, assistantId, rows);
    return { assistantAllowed, profileId: selection.profileId, profileRevision: selection.profileRevision,
      selectionRevision: selection.sequence, generation: selection.generation };
  }
  return { readServer, canUse: canUseServer, readSelection };
}
