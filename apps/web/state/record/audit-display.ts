/** @file Derive the history screen’s display choices from the replies checked by Protocol. */

import {
  auditFilterSchema, auditRecordSchema, auditRowSchema,
} from '@opencrane/protocol-record-history';

const evidence = auditRecordSchema.shape;

/** Select a title for each kind of recorded event. */
export const families = auditFilterSchema.shape.type.unwrap().enum;

/** Identify the action that changed access or membership. */
export const operations = evidence.operation.unwrap().enum;

/** Name the stage saved with a routine event, even after the next run. */
export const routineStages = evidence.routineState.unwrap().enum;

/** Distinguish published results from other recorded updates. */
export const publication = evidence.publicationKind.unwrap().enum;

/** Describe the role a person received when their membership changed. */
export const roles = evidence.newRole.unwrap().enum;

const checkProgress = evidence.progress.unwrap().shape;

/** Check whether the website has received the updated organisation records. */
export const readProgress = checkProgress.readModel.enum;

/** Check whether access rights have caught up with an ownership change. */
export const accessProgress = checkProgress.iam.enum;

/** Distinguish a verified actor from a name supplied by the caller. */
export const sources = evidence.source.enum;

/** Offer only the groups of changes the history endpoint can filter. */
export const groups = auditFilterSchema.shape.family.unwrap().enum;

/** Distinguish permission to act from what happened afterwards. */
export const decisions = auditRowSchema.shape.decision.enum;

/** Show when the member can check an uncertain result. */
export const outcomes = auditRowSchema.shape.outcome.enum;

/** Explain when the related record for a change is unavailable. */
export const joins = evidence.joinStatus.unwrap().enum;

/** Label the recorded status of one observation. */
export const observations = evidence.status.enum;
