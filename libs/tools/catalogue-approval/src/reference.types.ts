/** @file Give Gateway and Approver the same request and reply for a single catalogue page. */
import type { z } from 'zod';

import type { catalogueJob, catalogueReference, catalogueReply } from './reference.ts';

/** Preserve the registration and policy used when the private worker started. */
export type CatalogueJob = z.infer<typeof catalogueJob>;

/** Identify the catalogue job, current saved registration, policy revision and MCP read. */
export type CatalogueReference = z.infer<typeof catalogueReference>;

/** Return a decision that applies only to the request echoed with it. */
export type CatalogueReply = z.infer<typeof catalogueReply>;

/** Ask the trusted Approver to check the current permission for one page. */
export type ApproveCatalogue = (reference: CatalogueReference) => Promise<CatalogueReply>;

/** Keep a Gateway page request open only while its local lease and deadline still hold. */
export type CheckCataloguePage = (
  reference: CatalogueReference,
  signal: AbortSignal,
) => Promise<CatalogueReply>;
