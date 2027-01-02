/** @file Confirm saved membership before checking and caching access for one private load. */

import type { AuthorityPermissions } from '@opencrane/authz-checks/models/authority-permissions';
import { confirmCatalogueRenewal } from '@opencrane/authz-grants/catalogue-renewal';
import { memberAuthorisation } from '@opencrane/authz/members';
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { permissionUnavailable } from '@opencrane/memory/permissions';
import { MemoryOperation } from '@opencrane/memory-operations/measurements.types';
import { measureMemoryOperation } from '@opencrane/memory-operations/operations';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { currentMembership } from '@opencrane/people-ownership/state';

import { memoryCatalogue } from './delivery-policy.ts';
import type { PermissionArguments } from './initial.types.ts';

const membershipRelation = 'member';

/** Confirm saved membership before making any request to the permission service. */
async function savedMember(options: MemoryOptions, requester: string, deadline: number)
{
  const membership = await currentMembership(options.store, options.silo, requester,
    undefined, deadline);
  if (!membership.role)
    throw new MemberAccessRefused('Active silo membership required');
  return membership;
}

/** Share repeated permission checks only within the same initial load. */
function cached<Arguments extends PermissionArguments, Result>(
  read: (...args: Arguments) => Promise<Result>,
)
{
  const results = new Map<string, Promise<Result>>();
  /** Keep the in-flight check so simultaneous callers receive the same result. */
  function once(...args: Arguments)
  {
    const key = JSON.stringify(args);
    let result = results.get(key);
    if (!result) {
      result = read(...args);
      results.set(key, result);
    }
    return result;
  }
  return once;
}

/** Measure the first access check using the caller’s existing deadline. */
export async function initialMemoryAccess(options: MemoryOptions, requester: string,
  deadline: number): Promise<AuthorityPermissions>
{
  /** Use one membership check for the initial load and its later confirmations. */
  function read()
  {
    return readInitialMemoryAccess(options, requester, deadline);
  }
  return measureMemoryOperation(MemoryOperation.InitialPermissions, read);
}

/** Check that saved membership and the permission service agree before loading facts. */
async function readInitialMemoryAccess(options: MemoryOptions, requester: string,
  deadline: number): Promise<AuthorityPermissions>
{
  // Establish saved membership before any catalogue, permission or qualification read.
  const membership = await savedMember(options, requester, deadline);
  const head = await options.store.head(undefined, deadline);
  const subjects = new Set<string>(membership.positions.keys());
  const auth = memberAuthorisation(options.binding);
  const check = cached(auth.check.bind(auth));
  const permission = await check(requester, membershipRelation);
  if (permission.status === permissionUnavailable)
    throw new Error('Permissions unavailable');
  if (!permission.allowed)
    throw new MemberAccessRefused('Membership unavailable');
  for (const row of membership.facts) {
    if (!await auth.applied(row.event.id))
      throw new Error('Membership still being applied');
  }

  /** Remember the additional streams that can affect this decision. */
  function include(...added: string[])
  {
    for (const subject of added)
      subjects.add(subject);
  }

  /** Recheck membership first so a removal takes priority over a failed service call. */
  async function confirm()
  {
    if (performance.now() >= deadline)
      throw new LoadedMemoryRefused();
    const positions = new Map<string, Promise<number>>();
    for (const subject of subjects) {
      positions.set(subject, options.store.head(subject, deadline));
    }
    // Keep removal priority even when another position read fails.
    await Promise.allSettled(positions.values());
    for (const [subject, position] of membership.positions) {
      const current = await positions.get(subject);
      if (current !== position) {
        await savedMember(options, requester, deadline);
        throw new LoadedMemoryRefused();
      }
    }
    for (const subject of subjects) {
      if (membership.positions.has(subject))
        continue;
      let positionRead = positions.get(subject);
      if (positionRead === undefined) {
        positionRead = options.store.head(subject, deadline);
      }
      const position = await positionRead;
      if (position <= head) {
        continue;
      }
      if (subject !== memoryCatalogue) {
        throw new LoadedMemoryRefused();
      }
      const cataloguePosition = { silo: options.silo, subject, before: head,
        through: position, deadline };
      await confirmCatalogueRenewal(options.store, cataloguePosition);
    }
    if (performance.now() >= deadline)
      throw new LoadedMemoryRefused();
  }
  const actsFor = cached(auth.actsFor.bind(auth));
  const conversation = cached(auth.conversation.bind(auth));
  const use = cached(auth.use.bind(auth));
  await confirm();
  return { check, actsFor, conversation, use, include, confirm };
}

/** Give a confirmed removal priority while preserving the original cause of other failures. */
export async function refuseInitialMemory<Cause>(
  options: MemoryOptions,
  requester: string,
  deadline: number,
  cause: Cause,
): Promise<never>
{
  if (cause instanceof MemberAccessRefused)
    throw cause;

  try
  {
    await savedMember(options, requester, deadline);
  }
  catch (membershipError)
  {
    // A failed recheck cannot establish removal. Keep the first failure in that case.
    if (membershipError instanceof MemberAccessRefused)
      throw membershipError;
  }
  throw new LoadedMemoryRefused({ cause });
}
