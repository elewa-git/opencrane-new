/** @file Describe the checks that must accompany a hosted image before a tool can run. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { hostedImageInstallationSchema } from '@opencrane/events-tools-registration/installation';

/** Identify saved changes to the check of one registered tool image. */
export const HostedImageEventType = {
  /** Ask for a new attempt after the original registration. */
  CheckRequested: 'mcp.image_check_requested',
  /** Reserve one attempt for a single scanner. */
  ScanClaimed: 'mcp.image_scan_claimed',
  /** Record the receipts for the claimed image and platform. */
  Checked: 'mcp.image_checked',
} as const;

/** Distinguish a refused image from an incomplete check or a skipped step. */
export const HostedImageVerdict = {
  /** The check completed and accepted the image. */
  Pass: 'pass',
  /** The check completed and found a reason to refuse the image. */
  Fail: 'fail',
  /** The checker could not reach a reliable decision. */
  Unavailable: 'unavailable',
  /** Another check failed, so this one did not run. */
  NotRun: 'not_run',
} as const;

const text = z.string();
const digest = text.regex(/^[a-f0-9]{64}$/u);
const maximumVersionLength = 200;
const nonEmpty = text.min(1);
const dated = z.strictObject({
  checkedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  engineVersion: nonEmpty.max(maximumVersionLength),
});
const database = { databaseDigest: digest, databaseUpdatedAt: z.iso.datetime() };
const maximumReasons = 32;
const reason = text.regex(/^[a-z][a-z0-9_]{0,79}$/u);
const reasons = z.array(reason);
const requiredReasons = reasons.min(1);
const reasonCodes = requiredReasons.max(maximumReasons);

/** Require the database details only for checks that use a scanner database. */
function verdicts<Fields extends z.ZodRawShape>(fields: Fields)
{
  const receipt = dated.extend(fields);
  return z.discriminatedUnion('verdict', [
    receipt.extend({ verdict: z.literal(HostedImageVerdict.Pass), reportDigest: digest }),
    receipt.extend({
      verdict: z.literal(HostedImageVerdict.Fail),
      reportDigest: digest,
      reasonCodes,
    }),
    receipt.extend({
      verdict: z.literal(HostedImageVerdict.Unavailable),
      reportDigest: digest.optional(),
    }),
    z.strictObject({ verdict: z.literal(HostedImageVerdict.NotRun) }),
  ]);
}

const integer = z.int();
const imageCheck = z.strictObject({
  serverId: recordIdSchema,
  attemptId: integer.positive(),
  imageDigest: digest,
  platform: hostedImageInstallationSchema.shape.platform,
  checks: z.strictObject({
    signature: verdicts({}),
    licence: verdicts({}),
    vulnerability: verdicts(database),
    malware: verdicts(database),
  }),
});

/** Accept skipped checks only when the same result includes a failed check. */
function permitsUnrunChecks(result: z.output<typeof imageCheck>)
{
  let failed = false;
  let skipped = false;
  for (const check of Object.values(result.checks))
  {
    if (check.verdict === HostedImageVerdict.Fail)
      failed = true;
    if (check.verdict === HostedImageVerdict.NotRun)
      skipped = true;
  }
  return !skipped || failed;
}

/** Check all four receipts against the image and attempt they describe. */
export const hostedImageCheckedSchema = imageCheck.refine(permitsUnrunChecks);

const firstRetry = 2;

/** Check the registration revision and sequence supplied with a request to try again. */
export const hostedImageCheckRequestedSchema = z.strictObject({
  serverId: hostedImageCheckedSchema.shape.serverId,
  attemptId: integer.min(firstRetry),
  imageDigest: digest,
  platform: hostedImageInstallationSchema.shape.platform,
  registrationRevision: integer.positive(),
  expectedSequence: integer.nonnegative(),
});

/** Bind the worker's unique claim to a saved attempt before opening image files. */
export const hostedImageScanClaimedSchema = z.strictObject({
  serverId: hostedImageCheckedSchema.shape.serverId,
  attemptId: hostedImageCheckedSchema.shape.attemptId,
  imageDigest: hostedImageCheckedSchema.shape.imageDigest,
  platform: hostedImageCheckedSchema.shape.platform,
  claimantId: z.uuid(),
});
