/** @file Bind a single-use permit to the exact request, route, budget and access decision. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { DispatchQueueDeadline } from '@opencrane/budgets-writer';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { GatewayAcknowledgement } from '@opencrane/events-tools-gateway/types';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';
import type { RemoteNetwork } from '@opencrane/isolation-network-https/types';
import type { MemoryDispatch } from '@opencrane/memory-tools/tool-context.types';
import type { ApprovedTool, RemoteTarget } from '@opencrane/tools-remote/exchange.types';
import type { LocalRoute } from '@opencrane/tools-local/types';

import type { ModelCall } from '@opencrane/budgets-replay/types';
import type { mcpPolicy } from '@opencrane/tools-mcp-policy';
import type { PersonalCredentialDispatch }
  from '@opencrane/tools-credentials-personal-preparation/types';

/** Record delivery evidence against the decision in the same silo as the permitted call. */
export interface ToolEventLog
{
  /** Read the decision and append a matching observation to its event stream. */
  readonly store: EventStore;
  /** Refuse an observation from a different installation. */
  readonly silo: string;
}

/** Tool calls use a checked decision, without a model provider's reservation. */
type ToolAdmission = Pick<BudgetBinding, 'decisionId' | 'rootId' | 'modelCall'> & {
  /** Identify the same request in the decision and the spending record. */
  callId: Permit['requestId'];
  /** Prevent changes to the approved request body. */
  bodyDigest: Permit['bodyDigest'];
};

/** Let the Gateway ask for one dispatch without giving it control over spending limits. */
export interface ToolDispatchServices extends ToolEventLog
{
  /** Recheck the exact call and current access inside the writer queue before sending. */
  admitDispatch(
    dispatch: ToolAdmission,
    confirmSend: () => Promise<void>,
    admittedAt: BudgetBinding['admittedAt'],
    rootTurn: undefined,
    deadline: number | DispatchQueueDeadline,
  ): Promise<void>;
}

/** Bind an approved request to its tool server and connection. */
export type Route = LocalRoute & {
  /** Use the reviewed HTTPS destination for a remote call. Local routes use the upstream address. */
  locator?: string;
};

/** Recheck current access just before sending a permitted call. */
export interface McpAccessCheck {
  /** Refuse the call if the access decision is no longer valid. */
  (): Promise<void>;
  /** Prepare the access check within the remaining time before dispatch. */
  prepare?: (deadline: number) => Promise<void>;
}

/** Keep Memory pass signing separate from the tool request body. */
export interface MemorySend {
  /** Identify the Memory operation covered by the signed pass. */
  method: string;
  /** Sign the checked Memory details up to the supplied expiry time. */
  sign: (dispatch: MemoryDispatch, expiresAt: number) => Promise<string>;
}

/** Associate the tool call with the decision that allowed the spend. */
export interface BudgetBinding {
  /** Refuse the call if the recorded turn no longer has the same admission. */
  confirmTurnOrigin: () => Promise<void>;
  /** Identify the root call when several actions share a budget. */
  rootId?: string;
  /** Carry the model call responsible for the spend. */
  modelCall: ModelCall;
  /** Identify the recorded approval for this call. */
  decisionId: string;
  /** Compare budget stops with the original queued message or turn position. */
  admittedAt: number;
}

/** Keep the approved request and its live checks together until Gateway issues a permit. */
export interface McpPermitRequest
{
  /** Require the tool and account approved for this destination. */
  policy: Awaited<ReturnType<typeof mcpPolicy>> & {
    /** Refuse any change to the route or selected account during the decision. */
    dispatchBinding?: string;
  };
  /** Bind the permit to the exact bytes supplied for authorisation. */
  body: string;
  /** Identify the saved decision and subsequent delivery observations. */
  requestId: Permit['requestId'];
  /** Recheck permission before the tool receives the approved call. */
  confirmAccess: Permit['confirmAccess'];
  /** Preserve the original access deadline for calls without personal credentials. */
  accessDeadline: Permit['accessDeadline'];
  /** Tie the send to its spending checks and original turn. */
  budget: Permit['budget'];
  /** Supply the signer only for a prepared Memory request. */
  memory?: Permit['memory'];
  /** Bind a personal credential to the chosen account and approved request. */
  release?: Permit['release'];
}

/** Preserve each decision's outcome and reason when Gateway adds the selected route. */
type PolicyFields<Policy extends McpPermitRequest['policy']> = {
  [Field in keyof Policy]: Policy[Field];
};

/** Require the exact route and personal selection Gateway matched before the access check. */
type BoundPolicy = PolicyFields<McpPermitRequest['policy'] & {
  /** Refuse the call if the route or account has changed since the decision. */
  dispatchBinding: string;
}>;

/** Restrict Approver to checking a route and issuing a permit. Gateway alone sends the call. */
export interface McpPermitOperations
{
  /** Bind the selected route and personal account before the final permission check. */
  bindPolicy: (policy: McpPermitRequest['policy']) => BoundPolicy;
  /** Attach a single-use permit to an allowed response and leave other responses unchanged. */
  setPermit: (
    response: ServerResponse,
    outcome: McpPermitRequest['policy']['outcome'],
    approved: McpPermitRequest,
  ) => void;
  /** Read the latest publication confirmed by Gateway, or null before confirmation. */
  acknowledged: () => GatewayAcknowledgement | null;
}

/** Allow one attempt to send the approved bytes while access is still valid. */
export interface Permit extends ApprovedTool {
  /** Require the gateway to have acknowledged this published configuration. */
  gatewayBinding?: NonNullable<Awaited<ReturnType<typeof mcpPolicy>>['gatewayBinding']>;
  /** Identify the approved spend and the check that must precede it. */
  budget: BudgetBinding;
  /** Sign a short-lived pass only when the destination requires Memory access. */
  memory?: MemorySend;
  /** Carry the dispatch details checked before issuing a Memory pass. */
  memoryBinding: MemoryDispatch;
  /** Match the attempt to its saved decision and subsequent observation. */
  requestId: string;
  /** Limit use to the installation that issued the permit. */
  silo: string;
  /** Send only to the destination selected during approval. */
  route: Route;
  /** Pin the access policy used for the decision. */
  policyRevision: number;
  /** Identify the administrator review when one is required. */
  reviewRevision: number | undefined;
  /** Detect a new publication between approval and dispatch. */
  catalogueSequence: number;
  /** Require the receiving service to run the reviewed version. */
  toolRevision: string;
  /** Refuse a changed request body even when its identifier matches. */
  bodyDigest: string;
  /** Refuse the permit at or after this time in Unix milliseconds. */
  expiresAt: number;
  /** Finish the final access check before this monotonic time in milliseconds. */
  accessDeadline: number;
  /** Check access again immediately before the request leaves the gateway. */
  confirmAccess: McpAccessCheck;
  /** Limit credential release to the approved personal account. */
  release?: PersonalCredentialRelease;
  /** Prepare the selected credential only when the call needs one. */
  prepareCredential?: () => Promise<void>;
}

/** Supply the routes and checks installed by the gateway for this silo. */
export interface McpDispatchOptions {
  /** Choose a destination from the configured tool routes. */
  routes: Route[];
  /** Apply the configured network checks when contacting remote services. */
  remoteNetwork?: RemoteNetwork;
  /** Read the last publication acknowledged by this gateway, if available. */
  acknowledged?: () => GatewayAcknowledgement | null;
  /** Stop dispatch if this process has lost the right to write. */
  requireLeader: () => Promise<void>;
  /** Reject a call if its catalogue is no longer available. */
  requireCatalogue?: (serverId: string) => void;
  /** Release personal credentials through the configured account handler. */
  credentialDispatch?: PersonalCredentialDispatch;
}

/** Remove one issued permit synchronously, before the receiver reads the body. */
export type PermitConsumer = (token: string) => Permit | undefined;

/** Bind admission and any refusal to the request that consumed the permit. */
export interface McpDispatchAttempt
{
  /** Check whether the caller is still connected before sending anything. */
  readonly request: IncomingMessage;
  /** Stop dispatch if the reply can no longer reach this caller. */
  readonly response: ServerResponse;
  /** Use the single permit consumed for this request, including its budget decision. */
  readonly permit: Permit;
  /** Measure elapsed time from the start of dispatch in monotonic milliseconds. */
  readonly startedAt: number;
  /** Stop sending at the earlier of the permit and access deadlines in monotonic milliseconds. */
  readonly deadline: number;
}

/** Carry the approved request through the final personal credential check. */
export interface PersonalDispatchRequest {
  /** Identify the single call whose permit has already been consumed. */
  permit: Permit;
  /** Use the checked remote address if the tool runs outside this silo. */
  target: RemoteTarget | undefined;
  /** Send the same bytes that the permit covered. */
  body: string;
  /** Return the result to the waiting gateway. */
  res: ServerResponse;
  /** Stop work at this monotonic deadline in milliseconds. */
  deadline: number;
  /** Release a credential only if the silo has configured personal accounts. */
  dispatch: PersonalCredentialDispatch | undefined;
  /** Apply the installed network checks when contacting the server. */
  network: RemoteNetwork;
}
