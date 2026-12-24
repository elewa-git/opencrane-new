/** @file Share the checked search options and visible evidence between history readers. */
import type { z } from 'zod';
import type {
  auditDetailFilterSchema,
  auditFilterSchema,
  auditRecordSchema,
  auditRowSchema,
} from './audit.ts';

/** Describe a history entry and the initial evidence shown in the list. */
export type AuditRow = z.infer<typeof auditRowSchema>;
/** Describe a public record with only the fields its source can supply. */
export type AuditRecord = z.infer<typeof auditRecordSchema>;
/** Let a caller omit the page size and use the default history limit. */
export type AuditFilter = Omit<z.infer<typeof auditFilterSchema>, 'limit'> & {
  /** Request up to fifty entries on a page. */
  limit?: number
};
/** Carry the checked page size when loading evidence for one entry. */
export type AuditDetailFilter = z.infer<typeof auditDetailFilterSchema>;
