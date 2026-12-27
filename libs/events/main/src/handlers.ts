/** @file Map each background handler to the event names that can schedule its work. */

import { TeamMembershipEvent, teamCreated } from '@opencrane/events-people-membership';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { ProviderEventType } from '@opencrane/events-models-providers/choices';
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { HostedImageEventType } from '@opencrane/events-tools-images';
import { ConversationEventType } from '@opencrane/events-conversations/names';

/** Keep the same queue name when Ops registers, verifies or restores a saved welcome answer. */
export const welcomeCompletionQueue = 'complete-welcome';

/** Send corrections and deletions to the queue that confirms Memory cleanup. */
export const memoryCleanupQueue = 'cleanup-memory';

/** List the triggers for each handler. A worker must register the handler before it can run. */
export const handlerSubscriptions = {
  /** Check a hosted tool image after registration or a request for another inspection. */
  "check-hosted-image": [ToolRegistrationEventType.Registered, HostedImageEventType.CheckRequested],
  /** Prepare the published tool settings for the agent gateway. */
  "prepare-gateway-configuration": [ToolReviewEventType.Published],
  /** Stop the tool instance named by a saved stop request. */
  "stop-mcp-instance": ["mcp.instance_stop_requested"],
  /** Remove access and resources that belonged to a departed member. */
  "cleanup-departure": ["member.removed"],
  /** Clean up credentials after a connection changes or is revoked. */
  "cleanup-connection": ["connection.revoked", "connection.refreshed"],
  /** Clean up obsolete Memory data after a correction or removal. */
  [memoryCleanupQueue]: [MemoryChangeEventType.Forgotten, MemoryChangeEventType.Corrected],
  /** Process the work recorded for Memory maintenance. */
  "dream-memory": ["memory.maintenance_recorded"],
  /** Check active turns when a spending limit changes or is reached. */
  "stop-budget-turns": ["budget.ceiling_set", "budget.exhausted"],
  /** Settle a reservation after learning what happened to a call or its Computer. */
  "settle-budget": ["effect.observed", "effect.resolved", "computer.lost"],
  /** Refresh membership and ownership information after a change. */
  "update-members": [
    "member.invited",
    "member.joined", "silo.owner_bootstrapped",
    "member.role_changed",
    "member.removed", OwnershipEventType.Confirmed,
    OwnershipEventType.Seeded,
    OwnershipEventType.Transferred,
    OwnershipEventType.SteppedDown,
  ],
  /** Update access relationships in OpenFGA after a change to membership or grants. */
  "update-openfga": [
    "routine.created", "routine.reassigned", "routine.retired",
    "provider.created",
    "member.joined", "silo.owner_bootstrapped",
    "member.role_changed",
    "member.removed", OwnershipEventType.Confirmed,
    OwnershipEventType.Seeded,
    OwnershipEventType.Transferred,
    OwnershipEventType.SteppedDown,
    teamCreated,
    TeamMembershipEvent.Added,
    TeamMembershipEvent.Removed,
    "assistant.created",
    ConversationEventType.Created,
    ConversationEventType.ParticipantAdded,
    ConversationEventType.ParticipantRemoved,
    "grant.given",
    "grant.revoked",
  ],
  /** Confirm the new owner after a transfer. */
  "confirm-ownership": [OwnershipEventType.Transferred],
  /** Record the initial owner when the silo is set up. */
  "seed-ownership": ["silo.owner_bootstrapped"],
  /** Choose the first verified provider default without replacing a saved choice. */
  "seed-provider-default": [
    ProviderEventType.VerificationRecorded,
    ProviderEventType.ModelsSelected,
  ],
  /** Set up initial access for a member or assistant without overriding later revocations. */
  "seed-model-grants": ["member.joined", "silo.owner_bootstrapped", "assistant.created",
    OnboardingEventType.Completed],
  /** Prepare the new member’s private key. */
  "prepare-personal-key": ["member.joined", "silo.owner_bootstrapped"],
  /** Check the saved welcome answer before recording completion. */
  [welcomeCompletionQueue]: [OnboardingEventType.WelcomeAnswerRecorded],
  /** Set up a personal assistant when the member’s admission calls for one. */
  "create-assistant": ["member.joined", "silo.owner_bootstrapped"],
  /** Claim a Computer for a new assistant or replace a lost Computer. */
  "claim-computer": ["assistant.created", "computer.lost"],
} as const;
/** Use these names when registering a worker or finding a saved job. */
export type HandlerName = keyof typeof handlerSubscriptions;
