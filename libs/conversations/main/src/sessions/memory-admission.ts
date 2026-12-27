// Explain which unfinished or failed checks keep private memory disabled.
import type { MemoryAdmission } from '@opencrane/protocol-chat-context';

export const memoryAdmission: MemoryAdmission = {
  state: 'disabled',
  failing: ['Private memory checks are still pending for this chat.'],
};
