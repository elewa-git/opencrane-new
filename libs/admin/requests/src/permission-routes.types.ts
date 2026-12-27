/** @file Describe the permission checks and actions supplied by the host application. */

import type { FastifyReply, FastifyRequest } from 'fastify';
import type { GroupOptions } from '@opencrane/people-groups/options';

/** Check the identified member's privileges for this operation before sending a reply. */
export type PermissionOperation = (
  request: FastifyRequest,
  reply: FastifyReply,
  options: GroupOptions,
  memberId: string,
) => Promise<void>;

/** Supply all the actions needed to review and change access in an organisation. */
export interface PermissionOperations
{
  /** Show the grants for one model. */
  readAccess: PermissionOperation;

  /** List the people, groups and assistants that may receive a model grant. */
  readCandidates: PermissionOperation;

  /** Apply the requested model grant change after checking current authority. */
  writeAccess: PermissionOperation;

  /** Check whether the model grant change was saved. */
  readChange: PermissionOperation;

  /** Show the grants for one tool server. */
  readToolAccess: PermissionOperation;

  /** List possible recipients of a tool grant. */
  readToolCandidates: PermissionOperation;

  /** Apply the requested tool grant change after checking current authority. */
  writeToolAccess: PermissionOperation;

  /** Check whether the tool grant change was saved. */
  readToolAccessChange: PermissionOperation;

  /** List the web domains assistants may visit. */
  getDomains: PermissionOperation;

  /** Save the web domains assistants may visit. */
  saveDomains: PermissionOperation;
}
