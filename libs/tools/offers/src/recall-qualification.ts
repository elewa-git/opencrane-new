/** @file Check the installed source and image against the saved private Memory test results. */
import { z } from 'zod';

const text = z.string();
const successfulCheck = 'PASS';
const runtimeSchema = z.strictObject({
  sourceSha: text.regex(/^[a-f0-9]{40}$/u),
  imageDigest: text.regex(/^sha256:[a-f0-9]{64}$/u),
  environmentId: text.regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/u),
});

const passed = z.literal(successfulCheck);
const qualificationSchema = runtimeSchema.extend({
  result: passed,
  checks: z.strictObject({
    privateTurns: passed,
    nativeRecall: passed,
    requesterIsolation: passed,
    sessionIsolation: passed,
    invalidation: passed,
    unrelatedActivity: passed,
    stopReconnect: passed,
    replacementReload: passed,
    persistence: passed,
  }),
});

type Runtime = z.output<typeof runtimeSchema>;

/** Include unsuccessful checks so the strict reader can refuse partial evidence. */
type RecordedChecks = Runtime & {
  result: string;
  checks: Record<string, string>;
};

/** A collector can explain why a run failed or could not start. It cannot qualify Recall. */
interface IncompleteRun {
  result: string;
  reason: string;
}

// Accept only deployment-owned evidence; never use a browser or computer claim here.
/** Require all live checks to match the exact source, image and installation. */
export function personalRecallQualified(runtime: Runtime | undefined,
  qualification: RecordedChecks | IncompleteRun | undefined): boolean
{
  const current = runtimeSchema.safeParse(runtime);
  const checked = qualificationSchema.safeParse(qualification);
  if (!current.success || !checked.success) {
    return false;
  }
  return current.data.sourceSha === checked.data.sourceSha
    && current.data.imageDigest === checked.data.imageDigest
    && current.data.environmentId === checked.data.environmentId;
}
