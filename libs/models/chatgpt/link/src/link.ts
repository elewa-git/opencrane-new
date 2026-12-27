/** @file Link a member's ChatGPT plan and keep callbacks tied to the initiating session. */

import { sha256HexOfJson } from '@opencrane/events-digest';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import {
  chatGptCommandSchema, type ChatGptCommand, type ChatGptResult,
} from '@opencrane/protocol-models-chatgpt';
import { credentialStore } from '@opencrane/secrets-chatgpt';
import type { Credential } from '@opencrane/secrets-chatgpt/schema';

import { reportFailure, requireFresh } from '@opencrane/models-chatgpt-plan/diagnostics';
import type { ChatGptLink, ChatGptGrants } from './link.types.ts';
import type { ChatGptPlanConfirmation, ChatGptPlanSelection } from '@opencrane/models-chatgpt-plan';
import { authorize, exchange, loadClient, verifyDiscovery } from '@opencrane/models-chatgpt-sign-in/provider';
import { GrantStatus, type Client } from '@opencrane/models-chatgpt-sign-in/types';
import { createRenewal } from '@opencrane/models-chatgpt-sign-in/renewal';
import { createReply } from './responses.ts';
import type { AdmitReply, ChatGptResponses, PersonalReplyInput } from './responses.types.ts';
import { accountUsage, type UsageReader } from '@opencrane/models-chatgpt-plan/usage';

/** Handle only the operations validated by the personal sign-in protocol. */
const LinkCommand = {
  ReadAccount: 'status',
  Start: 'start',
  Callback: 'callback',
  Disconnect: 'disconnect',
} as const satisfies Record<string, ChatGptCommand['action']>;

/** Keep private credentials out of each result sent to the member's browser. */
const LinkResult = {
  Ready: 'ready',
  Connected: 'connected',
  Expired: 'expired',
  Cancelled: 'cancelled',
  Failed: 'failed',
  NeedsConsent: 'needs_consent',
  Redirect: 'redirect',
} as const satisfies Record<string, ChatGptResult['status']>;

/** Report which step failed without exposing the registration, session or token. */
const LinkStep = {
  Authorization: 'authorization',
  Exchange: 'exchange',
  Persist: 'persist',
  Remove: 'remove',
  Read: 'read',
} as const;

const signInLifetimeMs = 600_000;
const grantProvider = 'chatgpt';

type Fresh = () => Promise<void>;
type Start = Extract<ChatGptCommand, { action: typeof LinkCommand.Start }>;
type Callback = Extract<ChatGptCommand, { action: typeof LinkCommand.Callback }>;
interface Attempt
{
  state: string;
  nonce: string;
  verifier: string;
  expiresAt: number;
  sessionDigest: string;
  returnTo: Start['returnTo'];
  claimed: boolean;
  timer: NodeJS.Timeout;
}

/** Give the browser connection status and any verified email while keeping tokens private. */
function status(value?: Credential): Exclude<ChatGptResult, { status: typeof LinkResult.Redirect }>
{
  if (!value)
    return { status: LinkResult.Ready };
  if (value.revoked || value.expiresAt <= Date.now())
    return { status: LinkResult.Expired };
  if (value.email)
    return { status: LinkResult.Connected, email: value.email };
  return { status: LinkResult.Connected };
}

/** Read optional usage only after confirming an unexpired connection for this member. */
function statusWithUsage(credential: Credential | undefined, silo: string, memberId: string,
  read?: UsageReader)
{
  const result = status(credential);
  if (!credential || result.status !== LinkResult.Connected || !read)
    return result;
  const account = { silo, memberId, subject: credential.subject };
  const usage = accountUsage(account, read);
  return usage ? { ...result, usage } : result;
}

/** Cancel the old expiry timer so it cannot clear a newer attempt for the same member. */
function forget(attempts: Map<string, Attempt>, owner: string)
{
  clearTimeout(attempts.get(owner)?.timer);
  attempts.delete(owner);
}

/** Reserve this attempt before discovery so only the latest sign-in can redirect. */
async function begin(attempts: Map<string, Attempt>, config: Client, owner: string,
  command: Start, fresh: Fresh): Promise<ChatGptResult>
{
  forget(attempts, owner);
  const { url, state, nonce, verifier } = authorize(config);
  /** Remove the pending sign-in even if the browser never returns. */
  function expire()
  {
    forget(attempts, owner);
  }
  const timer = setTimeout(expire, signInLifetimeMs);
  timer.unref();
  const attempt = { state, nonce, verifier, expiresAt: Date.now() + signInLifetimeMs, timer,
    sessionDigest: command.sessionDigest, returnTo: command.returnTo, claimed: false };
  attempts.set(owner, attempt);
  try {
    await verifyDiscovery();
    await requireFresh(fresh);
    if (attempts.get(owner) !== attempt)
      return { status: LinkResult.Failed };
    return { status: LinkResult.Redirect, url };
  } catch (error) {
    reportFailure(LinkStep.Authorization, error);
    if (attempts.get(owner) === attempt)
      forget(attempts, owner);
    return { status: LinkResult.Failed };
  }
}

/** Name a grant file after its registration, callback, silo and member, never the member id. */
function ownerOf(config: Client, silo: string, memberId: string)
{
  return sha256HexOfJson([grantProvider, config.clientId, config.redirectUri, silo, memberId]);
}

/** Confirm the selection or check a saved reference for the original grant owner. */
async function confirmSelection(config: Client, replies: ReturnType<typeof createReply>,
  plan: ChatGptPlanConfirmation | ChatGptPlanSelection, fresh: Fresh)
{
  const { silo, memberId } = plan;
  if (!silo || !memberId)
    throw new MemberAccessRefused('Personal plan unavailable');
  return replies.confirmPlan(ownerOf(config, silo, memberId), plan, fresh);
}

/** Check the signed-in member's plan without exposing the consent id. */
function planReader(config: Client, replies: ReturnType<typeof createReply>,
  readUsage?: UsageReader)
{
  /** Match the reading and offer to the same stored grant. */
  return function planAvailability(silo: string, memberId: string, model: string)
  {
    const owner = ownerOf(config, silo, memberId);
    const account = { silo, memberId };
    return replies.planAvailability(owner, model, account, readUsage);
  };
}

/** Use the pending attempts and encrypted store belonging to this registration only. */
function registrationCallback(config: Client, attempts: Map<string, Attempt>,
  store: ReturnType<typeof credentialStore>)
{
  /** Claim the callback once for the session that started it and honour its return page. */
  async function finish(owner: string, command: Callback, fresh: Fresh): Promise<ChatGptResult>
  {
    const attempt = attempts.get(owner);
    if (!attempt || attempt.claimed || attempt.state !== command.state ||
        attempt.sessionDigest !== command.sessionDigest)
      return { status: LinkResult.Failed };
    attempt.claimed = true;
    const { returnTo } = attempt;
    let operation: typeof LinkStep.Exchange | typeof LinkStep.Persist = LinkStep.Exchange;
    try {
      if (attempt.expiresAt <= Date.now())
        return { status: LinkResult.Expired, returnTo };
      if (command.denied)
        return { status: LinkResult.Cancelled, returnTo };
      if (!command.code)
        return { status: LinkResult.Failed, returnTo };
      const result = await exchange(config, command.code, attempt);
      if (!result)
        return { status: LinkResult.NeedsConsent, returnTo };
      const expiresAt = Math.min(attempt.expiresAt, result.expiresAt);
      /** Prevent a late exchange from undoing a disconnect, expiry or revocation. */
      async function confirm()
      {
        await requireFresh(fresh);
        if (attempts.get(owner) !== attempt || expiresAt <= Date.now()) {
          throw new MemberAccessRefused('ChatGPT attempt no longer valid');
        }
      }
      operation = LinkStep.Persist;
      await store.save(owner, result, confirm);
      return { ...status(result), returnTo };
    } catch (error) {
      reportFailure(operation, error);
      return { status: LinkResult.Failed, returnTo };
    } finally {
      if (attempts.get(owner) === attempt)
        forget(attempts, owner);
    }
  }

  return finish;
}

/**
 * Create the sign-in link and the renewal from one configuration file. They share one store so
 * a disconnect and a renewal for the same member queue behind each other. Each models process
 * owns its in-flight attempts. Only supply a Responses provider for offline tests inside models.
 */
export async function createChatGptGrantsFromFile(filename: string,
  requiredDirectory?: string, responses?: ChatGptResponses,
  readUsage?: UsageReader): Promise<ChatGptGrants>
{
  const { config, origin, key } = await loadClient(filename);
  if (requiredDirectory && requiredDirectory !== config.directory) {
    throw new Error('ChatGPT link requires its dedicated grant directory');
  }
  const store = credentialStore(config, key);
  const attempts = new Map<string, Attempt>();
  const finish = registrationCallback(config, attempts, store);
  const renewOwner = createRenewal(config, store);
  const replies = createReply(renewOwner, store, responses);

  const planAvailability = planReader(config, replies, readUsage);
  const confirmPlan = confirmSelection.bind(undefined, config, replies);

  /** Return only the renewal status and expiry. Keep the checked grant inside models. */
  async function renew(silo: string, memberId: string, fresh: Fresh)
  {
    if (!silo || !memberId)
      return { status: GrantStatus.Missing } as const;
    const result = await renewOwner(ownerOf(config, silo, memberId), fresh);
    if (!('grant' in result))
      return result;
    return { status: result.status, expiresAt: result.grant.expiresAt };
  }

  /** Use the same member and registration as the original sign-in. */
  async function reply(silo: string, memberId: string, request: PersonalReplyInput, fresh: Fresh,
    admit?: AdmitReply)
  {
    if (!silo || !memberId)
      return { status: GrantStatus.Missing } as const;
    return replies.reply(ownerOf(config, silo, memberId), request, fresh, admit);
  }

  /** Scope attempts and grants to one registration, callback, silo and member. */
  async function link(silo: string, memberId: string, raw: ChatGptCommand,
    fresh: Fresh): Promise<ChatGptResult>
  {
    /** Check the caller again when the queued disconnect reaches the store. */
    function confirmRemoval()
    {
      return requireFresh(fresh);
    }
    try {
      const command = chatGptCommandSchema.parse(raw);
      if (command.origin !== origin || !silo || !memberId)
        return { status: GrantStatus.Unavailable };
      const owner = ownerOf(config, silo, memberId);
      await requireFresh(fresh);
      switch (command.action) {
        case LinkCommand.ReadAccount:
          return statusWithUsage(await store.read(owner), silo, memberId, readUsage);
        case LinkCommand.Start:
          return await begin(attempts, config, owner, command, fresh);
        case LinkCommand.Callback:
          return await finish(owner, command, fresh);
        case LinkCommand.Disconnect:
          forget(attempts, owner);
          await store.remove(owner, confirmRemoval);
          return { status: LinkResult.Ready };
      }
    } catch (error) {
      const step = raw?.action === LinkCommand.Disconnect ? LinkStep.Remove : LinkStep.Read;
      reportFailure(step, error);
      return { status: LinkResult.Failed };
    }
  }
  return { link, renew, reply, confirmPlan, confirmSavedPlan: confirmPlan, planAvailability };
}

/** Keep the sign-in entry point for callers that do not renew grants yet. */
export async function createChatGptLinkFromFile(filename: string,
  requiredDirectory?: string): Promise<ChatGptLink>
{
  const grants = await createChatGptGrantsFromFile(filename, requiredDirectory);
  return grants.link;
}
