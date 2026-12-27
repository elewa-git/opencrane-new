/** @file Explain which unfinished or failed checks keep private memory disabled. */
// Explain which unfinished or failed checks keep private memory disabled.
import type { MemoryAdmission } from '@opencrane/protocol-chat-context/types';

/** Tell the browser that private memory is off in chat and why. */
export const memoryAdmission: MemoryAdmission = {
  state: 'disabled',
  failing: ['Private memory checks are still pending for this chat.'],
};
