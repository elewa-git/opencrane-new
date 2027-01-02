/** @file Map each background handler to the event names that can schedule its work. */

import { AssistantEventType } from '@opencrane/events-agents';
import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import { computerLost } from '@opencrane/events-computers/lifecycle';
import { AccountEventType } from '@opencrane/events-connections/accounts';
import { ProfileEventType } from '@opencrane/events-connections/profiles';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { EffectEventType } from '@opencrane/events-effects';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { ProviderEventType } from '@opencrane/events-models-providers/choices';
import { TeamMembershipEvent, teamCreated } from '@opencrane/events-people-membership';
import { MemberEvent } from '@opencrane/events-people-membership/records';
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { HostedImageEventType } from '@opencrane/events-tools-images';
import { McpInstanceEventType } from '@opencrane/events-tools-instances';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';

import { MaintenanceEventType } from '@opencrane/events-memory-records';
import { RoutineEventType } from '@opencrane/events-routines-records';

/** Name the saved job queues shared by registration, dispatch and recovery. */
export const HandlerQueue = {
  /** Check a hosted tool image after registration or a request for another inspection. */
  CheckHostedImage: 'check-hosted-image',
  /** Prepare the published tool settings for the agent gateway. */
  PrepareGatewayConfiguration: 'prepare-gateway-configuration',
  /** Stop the tool instance named by a saved stop request. */
  StopMcpInstance: 'stop-mcp-instance',
  /** Remove access and resources that belonged to a departed member. */
  CleanupDeparture: 'cleanup-departure',
  /** Clean up credentials after a connection changes or is revoked. */
  CleanupConnection: 'cleanup-connection',
  /** Clean up obsolete Memory data after a correction or removal. */
  CleanupMemory: 'cleanup-memory',
  /** Process the work recorded for Memory maintenance. */
  PrepareMemory: 'dream-memory',
  /** Check active turns when a spending limit changes or is reached. */
  StopBudgetTurns: 'stop-budget-turns',
  /** Settle a reservation after learning what happened to a call or its Computer. */
  SettleBudget: 'settle-budget',
  /** Refresh membership and ownership information after a change. */
  UpdateMembers: 'update-members',
  /** Update access relationships in OpenFGA after a change to membership or grants. */
  UpdateOpenFga: 'update-openfga',
  /** Confirm the new owner after a transfer. */
  ConfirmOwnership: 'confirm-ownership',
  /** Record the initial owner when the silo is set up. */
  SeedOwnership: 'seed-ownership',
  /** Choose the first verified provider default without replacing a saved choice. */
  SeedProviderDefault: 'seed-provider-default',
  /** Set up initial access for a member or assistant without overriding later revocations. */
  SeedModelGrants: 'seed-model-grants',
  /** Prepare the member’s private onboarding key. */
  PreparePersonalKey: 'prepare-personal-key',
  /** Check the saved welcome answer before recording completion. */
  CompleteWelcome: 'complete-welcome',
  /** Set up a personal assistant when the member’s admission calls for one. */
  CreateAssistant: 'create-assistant',
  /** Claim a Computer for a new assistant or replace a lost Computer. */
  ClaimComputer: 'claim-computer',
} as const;

/** List the triggers for each handler. A worker must register the handler before it can run. */
export const handlerSubscriptions = {
  /** Check a hosted tool image after registration or a request for another inspection. */
  [HandlerQueue.CheckHostedImage]: [
    ToolRegistrationEventType.Registered,
    HostedImageEventType.CheckRequested,
  ],
  /** Prepare the published tool settings for the agent gateway. */
  [HandlerQueue.PrepareGatewayConfiguration]: [ToolReviewEventType.Published],
  /** Stop the tool instance named by a saved stop request. */
  [HandlerQueue.StopMcpInstance]: [McpInstanceEventType.StopRequested],
  /** Remove access and resources that belonged to a departed member. */
  [HandlerQueue.CleanupDeparture]: [MemberEvent.Removed],
  /** Clean up credentials after a connection changes or is revoked. */
  [HandlerQueue.CleanupConnection]: [ProfileEventType.Revoked, AccountEventType.Refreshed],
  /** Clean up obsolete Memory data after a correction or removal. */
  [HandlerQueue.CleanupMemory]: [MemoryChangeEventType.Forgotten, MemoryChangeEventType.Corrected],
  /** Process the work recorded for Memory maintenance. */
  [HandlerQueue.PrepareMemory]: [MaintenanceEventType.Recorded],
  /** Check active turns when a spending limit changes or is reached. */
  [HandlerQueue.StopBudgetTurns]: [BudgetEventType.CeilingSet, BudgetEventType.Exhausted],
  /** Settle a reservation after learning what happened to a call or its Computer. */
  [HandlerQueue.SettleBudget]: [EffectEventType.Observed, EffectEventType.Resolved, computerLost],
  /** Refresh membership and ownership information after a change. */
  [HandlerQueue.UpdateMembers]: [
    MemberEvent.Invited,
    MemberEvent.Joined, MemberEvent.OwnerBootstrapped,
    MemberEvent.RoleChanged,
    MemberEvent.Removed, OwnershipEventType.Confirmed,
    OwnershipEventType.Seeded,
    OwnershipEventType.Transferred,
    OwnershipEventType.SteppedDown,
  ],
  /** Update access relationships in OpenFGA after a change to membership or grants. */
  [HandlerQueue.UpdateOpenFga]: [
    RoutineEventType.Created, RoutineEventType.Reassigned, RoutineEventType.Retired,
    ProviderEventType.Created,
    MemberEvent.Joined, MemberEvent.OwnerBootstrapped,
    MemberEvent.RoleChanged,
    MemberEvent.Removed, OwnershipEventType.Confirmed,
    OwnershipEventType.Seeded,
    OwnershipEventType.Transferred,
    OwnershipEventType.SteppedDown,
    teamCreated,
    TeamMembershipEvent.Added,
    TeamMembershipEvent.Removed,
    AssistantEventType.Created,
    ConversationEventType.Created,
    ConversationEventType.ParticipantAdded,
    ConversationEventType.ParticipantRemoved,
    GrantEventType.Given,
    GrantEventType.Revoked,
  ],
  /** Confirm the new owner after a transfer. */
  [HandlerQueue.ConfirmOwnership]: [OwnershipEventType.Transferred],
  /** Record the initial owner when the silo is set up. */
  [HandlerQueue.SeedOwnership]: [MemberEvent.OwnerBootstrapped],
  /** Choose the first verified provider default without replacing a saved choice. */
  [HandlerQueue.SeedProviderDefault]: [
    ProviderEventType.VerificationRecorded,
    ProviderEventType.ModelsSelected,
  ],
  /** Set up initial access for a member or assistant without overriding later revocations. */
  [HandlerQueue.SeedModelGrants]: [
    MemberEvent.Joined,
    MemberEvent.OwnerBootstrapped,
    AssistantEventType.Created,
    OnboardingEventType.Completed,
  ],
  /** Prepare a key for both the first owner and members who join later. */
  [HandlerQueue.PreparePersonalKey]: [MemberEvent.Joined, MemberEvent.OwnerBootstrapped],
  /** Check the saved welcome answer before recording completion. */
  [HandlerQueue.CompleteWelcome]: [OnboardingEventType.WelcomeAnswerRecorded],
  /** Set up a personal assistant when the member’s admission calls for one. */
  [HandlerQueue.CreateAssistant]: [MemberEvent.Joined, MemberEvent.OwnerBootstrapped],
  /** Claim a Computer for a new assistant or replace a lost Computer. */
  [HandlerQueue.ClaimComputer]: [AssistantEventType.Created, computerLost],
} as const;
/** Use these names when registering a worker or finding a saved job. */
export type HandlerName = keyof typeof handlerSubscriptions;
