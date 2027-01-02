/** @file Identify desktop control refusals that Server can report to the requesting member. */
import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';

/** Explain that only the member who requested the work may control the desktop. */
export const requesterOnlyMessage = 'Requester only';

/** Refuse control when a member tries to take over work requested by somebody else. */
export class RequesterOnly extends ChatRefused
{
}

/** Require a fresh request when the saved control state or original command has changed. */
export class ControlConflict extends Error
{
}

/** Report that a control check or its result could not be confirmed, so nothing is decided. */
export class ControlUnavailable extends Error
{
}

/** Refuse a command that is already tied to an earlier outcome or a different saved request. */
export class ControlBindingConflict extends ControlConflict
{
}
