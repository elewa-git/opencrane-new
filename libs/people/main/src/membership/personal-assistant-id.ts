/**
 * @file Give each member a fixed id for their personal assistant.
 *
 * Services can work out the same id without asking each other. Changing the calculation would
 * disconnect existing assistants.
 */
import { sha256Hex } from '@opencrane/events-digest';

/** Identify the same personal assistant for a member across welcome, grants and provisioning. */
export function personalAssistantId(silo: string, memberId: string) {
  const identity = [silo, memberId].join('\0');
  const digest = sha256Hex(identity);
  const suffix = digest.slice(0, 32);
  return `personal-${suffix}`;
}
