/** @file Describe the discovery and policy fields used to choose the tools in one chat. */
import type { z } from 'zod';

import type { ResourceSubject } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/oauth';
import type { PreparePersonalOAuth } from '@opencrane/tools-credentials-selection/types';
import type { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import type { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';

type Catalogue = z.output<typeof mcpServerDiscoveredDataSchema>;
/** Preserve the checked fields of a single definition reported during discovery. */
export type ReportedTool = NonNullable<Catalogue['tools']>[number];

/** Check the person and the assistant independently against the same resource. */
export type ToolSubject = typeof ResourceSubject[keyof typeof ResourceSubject];

/** Compare the discovered definitions with the reviewed policy before offering a service. */
export interface TurnToolServerState {
  /** Identify the registered service whose current grants must be checked. */
  serverId: string;
  /** Require an active connection before offering any tool. */
  connectionId: string | null;
  /** Confirm the reviewed catalogue is available for use. */
  published: boolean;
  /** Determine whether the caller also needs consent to use a personal account. */
  accountMode: typeof ToolAccountMode[keyof typeof ToolAccountMode] | null;
  /** Retain the name and version reported by discovery when available. */
  serverInfo?: {
    /** Name the service that offered this list. */
    name: string;
    /** Identify the service release that supplied it. */
    version: string;
  };
  /** Supply definitions from the most recent checked catalogue. */
  discoveryTools: {
    /** Find the tool named in the policy. */
    name: string;
    /** Compare this definition with the reviewed revision. */
    revision: string;
    /** Pass the checked JSON definition to the assistant when available. */
    definition?: string;
    /** Keep the action from a checked review when asking for approval. */
    review?: Pick<NonNullable<ReportedTool['review']>, 'action'>;
  }[];
  /** Keep the reviewed revisions and effective access choices for this member. */
  policyTools: {
    /** Identify the action the administrator reviewed. */
    name: string;
    /** Match the discovery revision approved for this action. */
    revision: string;
    /** Exclude tools the administrator has yet to review. */
    reviewed: boolean;
    /** Require a known zero price before offering this action. */
    costCents?: number;
    /** Apply the member’s choice within the limits set by the administrator. */
    mode: typeof ToolMode[keyof typeof ToolMode];
  }[];
}

/** Use the silo and binding of the signed-in member to check the current offer. */
export interface TurnToolReaderOptions {
  /** Let connection notices recognise renewable accounts without offering expired tokens. */
  includeExpiredOAuth?: boolean;
  /** Refresh a personal account before checking whether this turn can use it. */
  preparePersonalOAuth?: PreparePersonalOAuth;
  /** Scope the policy and assistant reads to one installation. */
  silo: string;
  /** Read the latest saved choices and grants. */
  store: EventStore;
  /** Check requester and assistant permissions in the same silo. */
  binding: Binding;
  /** Read the current sign-in settings when checking the selected account. */
  loadOAuthConfiguration?: OAuthConfigurationLoader;
}
