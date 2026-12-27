/** @file Give Gateway and Approver the same request and reply for a single catalogue page. */
import type { z } from 'zod';

import type { catalogueReference, catalogueReply } from './reference.ts';

/** Identify the catalogue job, current saved registration, policy revision and MCP read. */
export type CatalogueReference = z.infer<typeof catalogueReference>;

/** Return a decision that applies only to the request echoed with it. */
export type CatalogueReply = z.infer<typeof catalogueReply>;

/** Ask the trusted Approver to check the current permission for one page. */
export type ApproveCatalogue = (reference: CatalogueReference) => Promise<CatalogueReply>;
