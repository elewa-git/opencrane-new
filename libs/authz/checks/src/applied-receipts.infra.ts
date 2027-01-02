/** @file Require the permission service to have applied the events an access check relies on. */
import type { memberAuthorisation } from '@opencrane/authz/members';
import { AuthorityFailure, PermissionStatus } from '@opencrane/authz/models/permission-status';

import { AuthorityRefused } from './permission-refusals.logic.ts';

/** Check each batch and give a confirmed missing receipt priority over a service error. */
export async function requireReceipts(receipts: string[], checkApplied: (id: string) => Promise<boolean>)
{
  /** Keep a failed check with the answers, so that every receipt in the batch is still read. */
  async function check(id: string)
  {
    try {
      return await checkApplied(id);
    } catch (cause) {
      return new Error(AuthorityFailure.Unavailable, { cause });
    }
  }
  const results: Array<boolean | Error> = [];
  for (let offset = 0; offset < receipts.length; offset += 16) {
    const batch = receipts.slice(offset, offset + 16);
    const reads = batch.map(check);
    results.push(...await Promise.all(reads));
  }
  // Keep a missing receipt decisive even if another batch could not be checked.
  for (const result of results) {
    if (!result) {
      throw new AuthorityRefused('IAM projection behind');
    }
  }
  for (const result of results) {
    if (result instanceof Error) {
      throw result;
    }
  }
}

/** Reuse the supplied receipt check when one is available. */
export function receiptReader(auth: ReturnType<typeof memberAuthorisation>,
  applied: ((eventId: string) => Promise<boolean>) | undefined)
{
  if (applied)
    return applied;
  /** Keep the cause when the permission service cannot check a receipt. */
  async function readReceipt(eventId: string)
  {
    const result = await auth.checkApplied(eventId);
    // Keep a failed service check separate from a confirmed missing receipt.
    if (result.status === PermissionStatus.Unavailable) {
      throw new Error(AuthorityFailure.Unavailable, { cause: result.error });
    }
    return result.allowed;
  }
  return readReceipt;
}
