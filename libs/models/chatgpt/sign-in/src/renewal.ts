/**
 * @file Renew a member's ChatGPT sign-in before it runs out.
 *
 * Several requests can need the same sign-in at once. They share one renewal, because a refresh
 * token works only once.
 */
import { reportFailure, requireFresh } from '@opencrane/models-chatgpt-plan/diagnostics';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import type { credentialStore } from '@opencrane/secrets-chatgpt';
import { renewGrant } from './provider.ts';
import type { Client, Renewal } from './provider.types.ts';
import type { Credential } from '@opencrane/secrets-chatgpt/schema';

type Fresh = () => Promise<void>;
type ConsentCheck = (consentId: string) => boolean;
type Store = ReturnType<typeof credentialStore>;
type FailedRenewal = { status: 'missing' | 'revoked' | 'stale' | 'refused' | 'unavailable' };
type GrantCheck = { status: 'renewed' | 'current'; grant: Credential } | FailedRenewal;

/** Renew a grant once it has five minutes or less left, so a call never starts on a dying token. */
const renewalMarginMs = 5 * 60 * 1000;

/**
 * What a renewal did. None of these carries a token, so the result is safe to log or return.
 * - `renewed`: a new grant was saved. `current`: the grant has enough time left.
 * - `missing`: nothing is linked. `revoked`: the member must sign in again.
 * - `stale`: the member disconnected or linked again during renewal; nothing was saved.
 * - `refused`: current membership no longer allows it. `unavailable`: try again later.
 */
export type ChatGptRenewal =
  | {
    /** Say whether a new sign-in was saved or the existing one still has time left. */
    status: 'renewed' | 'current';
    /** Give the time when the sign-in runs out. */
    expiresAt: number;
  }
  | FailedRenewal;

/** Decide what a stored grant needs before anything is sent to OpenAI. */
function readiness(current: Credential | undefined): GrantCheck | undefined {
  if (!current) return { status: 'missing' };
  if (current.revoked) return { status: 'revoked' };
  if (current.expiresAt - Date.now() > renewalMarginMs) {
    return { status: 'current', grant: current };
  }
  return undefined;
}

/** Pick the grant to save: the renewed one, or the old one marked revoked so retries stop. */
function nextGrant(current: Credential, renewal: Renewal): Credential {
  if (renewal.outcome === 'renewed') return renewal.credential;
  return { ...current, revoked: true };
}

/** Report the saved result, logging a revocation by its category only. */
function savedResult(renewal: Renewal, saved: Credential): GrantCheck {
  if (renewal.outcome === 'renewed') return { status: 'renewed', grant: saved };
  reportFailure('renew', undefined, 'revoked');
  return { status: 'revoked' };
}

/**
 * Create the models-process renewal for personal ChatGPT grants. Only one renewal runs per
 * member at a time so the same refresh token is never spent twice. Check each caller's
 * access before sharing work. A verified replacement can use a new membership check before saving.
 * Keep the checked grant inside models so a reply can detect a replacement before sending.
 */
export function createRenewal(config: Client, store: Store) {
  const running = new Map<string, Promise<GrantCheck>>();

  /** Save the renewal outcome unless the grant changed or access ended meanwhile. */
  async function save(owner: string, current: Credential, renewal: Renewal, fresh: Fresh) {
    const next = nextGrant(current, renewal);
    /** Recheck membership inside the write queue, just before the new grant is published. */
    function confirm() {
      return requireFresh(fresh);
    }
    try {
      const published = await store.rotate(owner, current, next, confirm);
      if (!published) return { status: 'stale' } as const;
      return savedResult(renewal, next);
    } catch (error) {
      if (error instanceof MemberAccessRefused) return { status: 'refused' } as const;
      reportFailure('renew', error);
      return { status: 'unavailable' } as const;
    }
  }

  /** Read the grant and renew it if it is close to expiry. */
  async function renewOnce(owner: string, fresh: Fresh, matches: ConsentCheck | undefined,
    confirmRotation: Fresh): Promise<GrantCheck> {
    let current: Credential | undefined;
    try {
      current = await store.read(owner);
    } catch (error) {
      reportFailure('renew', error);
      return { status: 'unavailable' };
    }
    // A queued request must never rotate the grant from a later sign-in.
    if (current && matches && !matches(current.consentId)) {
      return { status: 'stale' };
    }
    const early = readiness(current);
    if (early || !current) return early ?? { status: 'missing' };
    const renewal = await renewGrant(config, current);
    if (renewal.outcome === 'unavailable') {
      reportFailure('renew', undefined);
      return { status: 'unavailable' };
    }
    const confirm = renewal.outcome === 'renewed' ? confirmRotation : fresh;
    return save(owner, current, renewal, confirm);
  }

  /** Check access before joining a renewal so one caller cannot decide another's access. */
  async function renew(owner: string, fresh: Fresh, matches?: ConsentCheck,
    confirmRotation = fresh): Promise<GrantCheck> {
    try {
      await requireFresh(fresh);
    } catch {
      return { status: 'refused' };
    }
    const existing = running.get(owner);
    if (existing) {
      const result = await existing;
      if ('grant' in result && matches && !matches(result.grant.consentId)) {
        return { status: 'stale' };
      }
      return result;
    }
    const attempt = renewOnce(owner, fresh, matches, confirmRotation);
    running.set(owner, attempt);
    try {
      return await attempt;
    } finally {
      if (running.get(owner) === attempt) running.delete(owner);
    }
  }
  return renew;
}
