/** @file Identify desktop control refusals that Server can report to the requesting member. */
import { ChatRefused } from '@opencrane/conversations/access';

/** Refuse control when a member tries to take over work requested by somebody else. */
export class RequesterOnly extends ChatRefused
{
}

/** Require a fresh request when the saved control state or original command has changed. */
export class ControlConflict extends Error
{
}
