/** @file Tell a refused chat request apart from a service that could not answer. */
import { PayingGroupRefused } from '@opencrane/people-access/paying-group';
import { GroupRefused } from '@opencrane/people-access/member-authority';

import { ParticipationRefused } from './participation-refusals.logic.ts';

/** Refuse a chat request that the member is not allowed to make. */
export class ChatRefused extends Error {}

/** Recognise membership and payer refusals without hiding service failures. */
export function isChatRefused(error: Error): boolean
{
  return error instanceof ChatRefused || error instanceof ParticipationRefused ||
    error instanceof GroupRefused ||
    error instanceof PayingGroupRefused;
}
