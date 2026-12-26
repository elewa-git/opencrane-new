/** @file Supply independent examples of who can read a fact and who pays for maintenance. */

/** Use a direct conversation to exercise the rules for sharing a private source. */
export const directChatExample = 'direct';

/** Check access for a member who has no administrative role. */
export const ordinaryMemberExample = 'member';

/** Give a personal assistant a paying group and an agreed spending limit in cents. */
export const bindingInput = { commandId: 'bind-own', expectedRevision: 0,
  assistantId: 'dream-personal', payingGroupId: 'dream-sales', enabled: true, acceptedCapCents: 100 };
