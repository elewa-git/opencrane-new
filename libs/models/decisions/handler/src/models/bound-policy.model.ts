/** @file Describe a tool policy that belongs to one approved call. */
import type { ToolPermitIssuer } from '@opencrane/models-decisions-contracts';

/** Hold the reviewed tool policy that this gateway's permit will enforce. */
export type BoundPolicy = ReturnType<ToolPermitIssuer['bindPolicy']>;
