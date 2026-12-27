/** @file Prepare the review that a member reads before allowing a tool call. */
import { sha256Hex } from '@opencrane/events-digest';
import { approvalReviewSchema } from '@opencrane/protocol-tools-approvals';
import { JsonKind, type JsonValue } from '@opencrane/events-json/types';
import type { Binding, Policy } from './models/approval-request.model.ts';

/** Record that the tool runs without a member's own account. */
const noProfile = 'none';

/** Check every argument and bind the approval id before a retry can create another card. */
export function prepareApproval(silo: string, bound: Binding,
  policy: Policy)
{
  const args = policy.args.value;
  const review = policy.review;
  if (!review || !(args instanceof Map) || !policy.revision) {
    throw new Error('Review unavailable');
  }
  const reviewedFields = new Set(review.fields);
  if (reviewedFields.size !== review.fields.length || !reviewedFields.has(review.targetArgument)) {
    throw new Error('Unreviewed arguments');
  }
  for (const field of args.keys()) {
    if (!reviewedFields.has(field))
      throw new Error('Unreviewed arguments');
  }
  const missingFields: string[] = [];
  for (const field of review.fields) {
    const argument = args.get(field);
    if (!argument) {
      missingFields.push(field);
      continue;
    }
    if (argument.kind === JsonKind.Object || argument.kind === JsonKind.Array) {
      throw new Error('Unreviewed arguments');
    }
  }
  const targetText = reviewTarget(args, review.targetArgument, missingFields);
  const reviewDetails = {
    action: review.action,
    tool: policy.name,
    target: targetText,
    data: policy.args.canonical,
    destination: policy.destination,
    account: approvalAccount(policy),
    consequence: review.consequence,
  };
  const details = approvalReviewSchema.parse(reviewDetails);
  const binding = {
    ...bound,
    tool: policy.name,
    toolRevision: policy.revision,
    schemaDigest: policy.schemaDigest,
    connectionId: bound.connectionId,
    profile: policy.personal?.profileId ?? noProfile,
    policySequence: policy.policy.policyRevision,
    ...(policy.dispatchBinding ? { dispatchBinding: policy.dispatchBinding } : {}),
    digestVersion: 'lossless-json-v1' as const,
    argumentsDigest: sha256Hex(policy.args.canonical),
  };
  const text = JSON.stringify(details);
  const reviewDigest = sha256Hex(text);
  const approvalId = sha256Hex(JSON.stringify([silo, binding, reviewDigest]));
  return { binding, text, reviewDigest, approvalId, stepUp: review.stepUp, missingFields };
}

/** Identify the account the tool will use before the member consents. */
function approvalAccount(policy: Policy) {
  if (policy.personal) {
    return `Personal account · ${policy.personal.accountLabel} (profile: ${policy.personal.profileId})`;
  }
  return 'No account · profile: none (credential-free connection)';
}

/** Show the argument as the caller supplied it and flag a missing or empty target for review. */
function reviewTarget(args: Map<string, JsonValue>, targetArgument: string,
  missingFields: string[]): string
{
  const target = args.get(targetArgument);
  let targetText = target?.canonical ?? '';
  if (target?.kind === JsonKind.String)
    targetText = target.value;
  if (targetText === '' && !missingFields.includes(targetArgument)) {
    missingFields.push(targetArgument);
  }
  return targetText;
}

/** Check saved review fields and retain the cause if a damaged review cannot be shown. */
export function readStoredApprovalReview(text: string) {
  try {
    return approvalReviewSchema.parse(JSON.parse(text));
  } catch (cause) {
    // Treat malformed saved content as an unavailable review, not invalid browser input.
    throw new Error('Review unavailable', { cause });
  }
}
