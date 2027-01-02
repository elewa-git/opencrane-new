/** @file Describe a participant change, the access it was checked against and saved requests. */
import type { z } from 'zod';

import type { conversationParticipation } from '@opencrane/conversations-participation/access';
import type { chatParticipantCommandSchema } from '@opencrane/protocol-chat-participants';

/** Hold a checked request to add someone, remove someone or leave. */
export type Input = z.infer<typeof chatParticipantCommandSchema>;

/** Hold the member's current access and the people already in the conversation. */
export type Access = Awaited<ReturnType<typeof conversationParticipation>>;

/** Find the saved position of each earlier request by its ID. */
export type Commands = Map<string, number>;
