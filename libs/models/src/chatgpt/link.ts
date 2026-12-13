import { sha256HexOfJson } from '@opencrane/events/digest';
import { chatGptCommandSchema, type ChatGptCommand, type ChatGptResult } from '@opencrane/protocol';
import { reportFailure, requireFresh } from './diagnostics.ts';
import { MemberAccessRefused } from '../member-authority.ts';
import { credentialStore } from './credentials.ts';
import { authorize, exchange, loadClient, verifyDiscovery, type Client, type Credential } from './provider.ts';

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

/** Give the browser connection status and any verified email while keeping tokens private. */
function status(value?: Credential): Exclude<ChatGptResult, { status: 'redirect' }> {
  if (!value) return { status: 'ready' };
  if (value.expiresAt <= Date.now()) return { status: 'expired' };
  return value.email ? { status: 'connected', email: value.email } : { status: 'connected' };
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

/** Each models process owns its in-flight attempts. Only completed grants survive a restart. */
export async function createChatGptLinkFromFile(filename: string, requiredDirectory?: string): Promise<ChatGptLink> {
  const { config, origin, key } = await loadClient(filename);
  if (requiredDirectory && requiredDirectory !== config.directory) {
    throw new Error('ChatGPT link requires its dedicated grant directory');
  }
  const store = credentialStore(config, key);
  const attempts = new Map<string, Attempt>();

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
      const owner = sha256HexOfJson(['chatgpt', config.clientId, config.redirectUri, silo, memberId]);
      await requireFresh(fresh);
      switch (command.action) {
        case 'status':
          return status(await store.read(owner));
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
  return link;
}
