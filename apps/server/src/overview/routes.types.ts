/** @file Identify the saved columns used to build a task from each overview source. */

import type { z } from 'zod';

import type { Query } from '@opencrane/projections/db';
import type { OverviewSourceName } from '@opencrane/protocol-organisation-overview/values';
import type { GroupOptions } from '@opencrane/tools-accounts/options';

/** Read general views and optionally the spending view under one deadline. */
export type ReadOptions = GroupOptions & {
  /** Leave spending unavailable when the application has no model database. */
  modelDb: Query | undefined;
};

/** Publication has no saved overview table and cannot supply a checkpoint. */
export type AvailableName = Exclude<OverviewSourceName, typeof OverviewSourceName.Publication>;

/** Distinguish an outstanding invitation from a member who has joined. */
export type MemberRecord = {
  /** Identify the member in the invitation review. */
  member_id: string;
  /** Only an invited member needs a follow-up task. */
  status: string;
};

/** Keep the check result tied to the provider settings it verified. */
type ProviderCheck = {
  /** Recorded result of the check. */
  outcome: string;
  /** Time the check was saved. */
  time: string;
  /** Record to use when the same change appears twice. */
  changeId: string;
  /** Version of the settings that were checked. */
  revision: number;
};

/** Require both saved checks to match the current revision before reporting success. */
export type SavedProvider = {
  /** Identify the provider whose settings can be reviewed. */
  providerId: string;
  /** Current settings version. */
  revision: number;
  /** Position of the saved provider state. */
  position: number;
  /** Last recorded connection check, if available. */
  reachable?: ProviderCheck;
  /** Last recorded response check, if available. */
  modelAnswer?: ProviderCheck;
};

/** Read the provider projection without exposing private credentials. */
export type ProviderRecord = {
  /** Saved connection checks and settings revision. */
  state: SavedProvider;
};

/** Treat the stored policy as JSON until the tool policy check succeeds. */
export type IntegrationRecord = {
  /** Identify the integration to open for a review. */
  server_id: string;
  /** Registration outcome, including a rejected registration. */
  lifecycle: string;
  /** Time of the last recorded change. */
  changed_at: string;
  /** Position of the saved change before checking the policy revision. */
  position: string;
  /** Raw policy JSON, including incomplete values from older entries. */
  policy: z.core.util.JSONType;
};

/** Read only the reservation and current outcome needed to report an unresolved charge. */
export type SpendingRecord = {
  /** Identify the permit to inspect. */
  permit_id: string;
  /** Position of the recorded effect. */
  position: string;
  /** Keep provider request details out of the result. */
  data: {
    /** Time of the reservation. */
    reservedAt: string;
    /** Whether the money is still reserved, settled or released. */
    state: string;
  };
};

/** Identify the public evidence for a memory check or routine. */
export type AuditRecord = {
  /** Only an existing public reference may become a link. */
  public_id: string | null;
  /** Position of the saved evidence. */
  position: string;
  /** Time the evidence was recorded. */
  recorded_at: string | Date;
  /** Validate these JSON fields for the specific type of task before using them. */
  metadata: z.core.util.JSONType;
};

/** Keep a routine's latest evidence separate from a recorded finish. */
export type RoutineRecord = AuditRecord & {
  /** Time of the latest related evidence when present. */
  latest_at?: string | Date | null;
  /** Saved outcome of this occurrence, if available. */
  outcome: string | null;
  /** Require a valid finish time before reporting completion. */
  finished_at: string | Date | null;
};
