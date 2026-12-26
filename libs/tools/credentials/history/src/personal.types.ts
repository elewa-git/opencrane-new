/** @file Describe the recorded changes used to reconstruct a member's tool profile. */
import type { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type {
  connectionOAuthExchangeClaimedDataSchema, connectionOAuthStartedDataSchema,
} from '@opencrane/events-connections/oauth';
import type { connectionSelectedDataSchema } from '@opencrane/events-connections/profiles';
import type { personalProfileMetadataSchema } from '@opencrane/protocol/personal-connections';
import type { RefreshHistory } from '@opencrane/tools-credentials-oauth/refresh/types';

type ProfileStatus = typeof personalProfileMetadataSchema.shape.status.enum;

/** Track saved references and closed operations without granting access to a credential. */
export interface ProfileHistory extends RefreshHistory {
  /** Leave OAuth profiles unavailable until the caller has checked the saved account. */
  status: ProfileStatus['unavailable'] | ProfileStatus['saved_unverified'];
  /** Count each accepted generation, including an expired operation that was closed. */
  lastGeneration: number;
  /** Prevent a delayed result from reusing a closed operation. */
  closedOperations: string[];
}

/** Match the consent request to the single exchange allowed to save its result. */
export interface ConsentEvidence {
  /** Supply the recorded request and its stream position. */
  start: StoredEvent;
  /** Identify the exchange recorded immediately before the saved result. */
  claim: StoredEvent;
  /** Compare the original attempt ID and consent deadline. */
  attempt: z.infer<typeof connectionOAuthStartedDataSchema>;
  /** Check which request and stream position the exchange claimed. */
  exchange: z.infer<typeof connectionOAuthExchangeClaimedDataSchema>;
}

/** Identify the same personal profile across sign-in and renewal records. */
export type ProfileFields = Pick<
  ConsentEvidence['attempt'], 'userId' | 'serverId' | 'profile' | 'connectionId'
>;

/** Describe a member choosing a personal or company profile, or clearing that choice. */
export type Selection = z.infer<typeof connectionSelectedDataSchema>;
