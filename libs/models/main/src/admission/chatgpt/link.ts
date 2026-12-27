import { sha256HexOfJson } from '@opencrane/events-digest';
import { chatGptCommandSchema, type ChatGptCommand,
  type ChatGptResult, type ChatGptUsage } from '@opencrane/protocol/chatgpt';
import type { ChatGptPlanRefusal } from '@opencrane/protocol/chat';
import { reportFailure, requireFresh } from './diagnostics.ts';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { credentialStore } from '@opencrane/secrets/chatgpt';
import { authorize, exchange, loadClient, verifyDiscovery } from './provider.ts';
import type { Client } from './provider.types.ts';
import type { Credential } from '@opencrane/secrets/chatgpt-schema';
import { accountUsage, type UsageReader } from './usage.ts';
import type { ChatGptPlanConfirmation, ChatGptPlanSelection } from './plan.ts';
import { createRenewal, type ChatGptRenewal } from './renewal.ts';
import { createReply } from './responses.ts';
import type {
  AdmitReply, ChatGptReply, ChatGptResponses, PersonalReplyInput,
} from './responses.types.ts';

type Fresh = () => Promise<void>;
export type ChatGptLink = (
  silo: string, memberId: string, command: ChatGptCommand, fresh: Fresh,
) => Promise<ChatGptResult>;
type Start = Extract<ChatGptCommand, { action: 'start' }>;
type Callback = Extract<ChatGptCommand, { action: 'callback' }>;
interface Attempt {
  state: string;
  nonce: string;
  verifier: string;
  expiresAt: number;
  sessionDigest: string;
  returnTo: 'account' | 'spending';
  claimed: boolean;
  timer: NodeJS.Timeout;
}

/** Renews the signed-in member's grant inside the models process. Returns no tokens. */
export type ChatGptRenew = (silo: string, memberId: string, fresh: Fresh) => Promise<ChatGptRenewal>;

/** Keep sign-in, renewal and the offline reply on one encrypted store. */
export interface ChatGptGrants {
  link: ChatGptLink;
  renew: ChatGptRenew;
  planAvailability: (silo: string, memberId: string, model: string) =>
    Promise<{ offerId: string; tested: boolean; email?: string; refusal?: ChatGptPlanRefusal;
      usage?: ChatGptUsage } | null>;
  confirmPlan: (plan: ChatGptPlanSelection, fresh: Fresh) => Promise<string>;
  confirmSavedPlan: (plan: ChatGptPlanConfirmation, fresh: Fresh) => Promise<string>;
  reply: (silo: string, memberId: string, request: PersonalReplyInput, fresh: Fresh,
    admit?: AdmitReply) => Promise<ChatGptReply>;
}

/** Give the browser connection status and any verified email while keeping tokens private. */
function status(value?: Credential): Exclude<ChatGptResult, { status: 'redirect' }> {
  if (!value) return { status: 'ready' };
  if (value.revoked || value.expiresAt <= Date.now()) return { status: 'expired' };
  return value.email ? { status: 'connected', email: value.email } : { status: 'connected' };
}

/** Read optional usage only after confirming an unexpired connection for this member. */
function statusWithUsage(credential: Credential | undefined, silo: string, memberId: string,
  read?: UsageReader) {
  const result = status(credential);
  if (!credential || result.status !== 'connected' || !read) return result;
  const account = { silo, memberId, subject: credential.subject };
  const usage = accountUsage(account, read);
  return usage ? { ...result, usage } : result;
}

/** Cancel the old expiry timer so it cannot clear a newer attempt for the same member. */
function forget(attempts: Map<string, Attempt>, owner: string) {
  clearTimeout(attempts.get(owner)?.timer);
  attempts.delete(owner);
}

/** Reserve this attempt before discovery so only the latest sign-in can redirect. */
async function begin(attempts: Map<string, Attempt>, config: Client, owner: string,
  command: Start, fresh: Fresh): Promise<ChatGptResult> {
  forget(attempts, owner);
  const { url, state, nonce, verifier } = authorize(config);
  const lifetime = 600_000;
  const timer = setTimeout(() => forget(attempts, owner), lifetime).unref();
  const attempt = { state, nonce, verifier, expiresAt: Date.now() + lifetime, timer,
    sessionDigest: command.sessionDigest, returnTo: command.returnTo, claimed: false };
  attempts.set(owner, attempt);
  try {
    await verifyDiscovery();
    await requireFresh(fresh);
    if (attempts.get(owner) !== attempt) return { status: 'failed' };
    return { status: 'redirect', url };
  } catch (error) {
    reportFailure('authorization', error);
    if (attempts.get(owner) === attempt) forget(attempts, owner);
    return { status: 'failed' };
  }
}

/** Name a grant file after its registration, callback, silo and member, never the member id. */
function ownerOf(config: Client, silo: string, memberId: string) {
  return sha256HexOfJson(['chatgpt', config.clientId, config.redirectUri, silo, memberId]);
}

/** Confirm the selection or check a saved reference for the original grant owner. */
async function confirmSelection(config: Client, replies: ReturnType<typeof createReply>,
  plan: ChatGptPlanConfirmation | ChatGptPlanSelection, fresh: Fresh) {
  const { silo, memberId } = plan;
  if (!silo || !memberId) throw new MemberAccessRefused('Personal plan unavailable');
  return replies.confirmPlan(ownerOf(config, silo, memberId), plan, fresh);
}

/** Check the signed-in member's plan without exposing the consent id. */
function planReader(config: Client, replies: ReturnType<typeof createReply>, readUsage?: UsageReader) {
  /** Match the reading and offer to the same stored grant. */
  return function planAvailability(silo: string, memberId: string, model: string) {
    return replies.planAvailability(ownerOf(config, silo, memberId), model, { silo, memberId }, readUsage);
  };
}

/**
 * Create the sign-in link and the renewal from one configuration file. They share one store so
 * a disconnect and a renewal for the same member queue behind each other. Each models process
 * owns its in-flight attempts. Only supply a Responses provider for offline tests inside models.
 */
export async function createChatGptGrantsFromFile(filename: string,
  requiredDirectory?: string, responses?: ChatGptResponses,
  readUsage?: UsageReader): Promise<ChatGptGrants> {
  const { config, origin, key } = await loadClient(filename);
  if (requiredDirectory && requiredDirectory !== config.directory) {
    throw new Error('ChatGPT link requires its dedicated grant directory');
  }
  const store = credentialStore(config, key);
  const attempts = new Map<string, Attempt>();
  const renewOwner = createRenewal(config, store);
  const replies = createReply(renewOwner, store, responses);

  const planAvailability = planReader(config, replies, readUsage);
  const confirmPlan = confirmSelection.bind(undefined, config, replies);

  /** Return only the renewal status and expiry. Keep the checked grant inside models. */
  async function renew(silo: string, memberId: string, fresh: Fresh) {
    if (!silo || !memberId) return { status: 'missing' } as const;
    const result = await renewOwner(ownerOf(config, silo, memberId), fresh);
    if (!('grant' in result)) return result;
    return { status: result.status, expiresAt: result.grant.expiresAt };
  }

  /** Use the same member and registration as the original sign-in. */
  async function reply(silo: string, memberId: string, request: PersonalReplyInput, fresh: Fresh,
    admit?: AdmitReply) {
    if (!silo || !memberId) return { status: 'missing' } as const;
    return replies.reply(ownerOf(config, silo, memberId), request, fresh, admit);
  }

  /** Claim the callback once for the session that started it and honour its return page. */
  async function finish(owner: string, command: Callback, fresh: Fresh): Promise<ChatGptResult> {
    const attempt = attempts.get(owner);
    if (!attempt || attempt.claimed || attempt.state !== command.state ||
        attempt.sessionDigest !== command.sessionDigest) return { status: 'failed' };
    attempt.claimed = true;
    const { returnTo } = attempt;
    let operation: 'exchange' | 'persist' = 'exchange';
    try {
      if (attempt.expiresAt <= Date.now()) return { status: 'expired', returnTo };
      if (command.denied) return { status: 'cancelled', returnTo };
      if (!command.code) return { status: 'failed', returnTo };
      const result = await exchange(config, command.code, attempt);
      if (!result) return { status: 'needs_consent', returnTo };
      const expiresAt = Math.min(attempt.expiresAt, result.expiresAt);
      /** Prevent a late exchange from undoing a disconnect, expiry or revocation. */
      async function confirm() {
        await requireFresh(fresh);
        if (attempts.get(owner) !== attempt || expiresAt <= Date.now()) {
          throw new MemberAccessRefused('ChatGPT attempt no longer valid');
        }
      }
      operation = 'persist';
      await store.save(owner, result, confirm);
      return { ...status(result), returnTo };
    } catch (error) {
      reportFailure(operation, error);
      return { status: 'failed', returnTo };
    } finally {
      if (attempts.get(owner) === attempt) forget(attempts, owner);
    }
  }

  /** Scope attempts and grants to one registration, callback, silo and member. */
  async function link(silo: string, memberId: string, raw: ChatGptCommand, fresh: Fresh): Promise<ChatGptResult> {
    try {
      const command = chatGptCommandSchema.parse(raw);
      if (command.origin !== origin || !silo || !memberId) return { status: 'unavailable' };
      const owner = ownerOf(config, silo, memberId);
      await requireFresh(fresh);
      switch (command.action) {
        case 'status':
          return statusWithUsage(await store.read(owner), silo, memberId, readUsage);
        case 'start':
          return await begin(attempts, config, owner, command, fresh);
        case 'callback':
          return await finish(owner, command, fresh);
        case 'disconnect':
          forget(attempts, owner);
          await store.remove(owner, () => requireFresh(fresh));
          return { status: 'ready' };
      }
    } catch (error) {
      reportFailure(raw?.action === 'disconnect' ? 'remove' : 'read', error);
      return { status: 'failed' };
    }
  }
  return { link, renew, reply, confirmPlan, confirmSavedPlan: confirmPlan, planAvailability };
}

/** Keep the sign-in entry point for callers that do not renew grants yet. */
export async function createChatGptLinkFromFile(filename: string,
  requiredDirectory?: string): Promise<ChatGptLink> {
  const grants = await createChatGptGrantsFromFile(filename, requiredDirectory);
  return grants.link;
}
