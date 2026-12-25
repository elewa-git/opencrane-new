/** @file Check when a saved draft matches the reviewed generation and can be approved. */

import { assert, it } from 'vitest';
import {
  personaProgressSchema, personaDetailSchema, personaRevisionListSchema,
  personaApprovalReceiptSchema, personaRevisionReceiptSchema, surveyRestartReceiptSchema,
  welcomeAvailabilitySchema,
} from '@opencrane/protocol-agents-persona';
import { matchesCurrentRevision } from '@opencrane/protocol-agents-persona/review';

// Keep the examples independent of the production validators.
const wire = {
  Saved: 'confirmed',
  Edited: 'onboarding.persona_revised',
  Approved: 'onboarding.persona_approved',
  Restarted: 'onboarding.survey_restarted',
  NotStarted: 'not_started',
  Active: 'welcome_active',
} as const;

const survey = { generation: 2, position: 7, steps: [
    { answers: { step: 1 } }, { answers: { step: 2 } },
    { answers: { step: 3 } }, { answers: { step: 4 } },
  ] };
const revision = { revision: 2, revisionId: 'revision-two' };
const detail = { ...revision, generation: 2, current: true, replacement: 'Private draft' };
const reply = { currentRevision: 2, survey };
const approval = { ...revision, time: '2026-10-26T16:12:00Z' };

function progressForReview(): void
{
  assert.deepEqual(personaProgressSchema.parse(reply), reply);
  const withApproval = { ...reply, approval };
  assert.deepEqual(personaProgressSchema.parse(withApproval), withApproval);
  const missingTime = { ...reply, approval: revision };
  assert.isFalse(personaProgressSchema.safeParse(missingTime).success);
  const missingRevision = { survey };
  assert.isFalse(personaProgressSchema.safeParse(missingRevision).success);
}

function revisionAddresses(): void
{
  const list = { currentRevision: 2, revisions: [revision] };
  assert.deepEqual(personaRevisionListSchema.parse(list), list);
  const other = { revision: 2, revisionId: '../another' };
  const invalidList = { ...list, revisions: [other] };
  assert.isFalse(personaRevisionListSchema.safeParse(invalidList).success);
  const invalidDetail = { ...detail, ...other };
  assert.isFalse(personaDetailSchema.safeParse(invalidDetail).success);
}

function currentRevision(): void
{
  const checked = personaDetailSchema.parse(detail);
  const progress = personaProgressSchema.parse(reply);
  assert.isTrue(matchesCurrentRevision(checked, revision.revisionId, progress));
  assert.isFalse(matchesCurrentRevision(checked, 'another-id', progress));
  const old = { ...checked, generation: 1 };
  assert.isFalse(matchesCurrentRevision(old, revision.revisionId, progress));
  const replaced = { ...checked, current: false };
  assert.isFalse(matchesCurrentRevision(replaced, revision.revisionId, progress));
  const newer = { ...progress, currentRevision: 3 };
  assert.isFalse(matchesCurrentRevision(checked, revision.revisionId, newer));
}

function distinctReceipts(): void
{
  const confirmed = { status: wire.Saved, commandId: 'command-one' };
  const saved = { ...confirmed, ...revision, operation: wire.Edited };
  const approved = { ...confirmed, ...approval, operation: wire.Approved };
  const restarted = { ...confirmed, operation: wire.Restarted };
  assert.deepEqual(personaRevisionReceiptSchema.parse(saved), saved);
  assert.deepEqual(personaApprovalReceiptSchema.parse(approved), approved);
  assert.deepEqual(surveyRestartReceiptSchema.parse(restarted), restarted);
  assert.isFalse(personaApprovalReceiptSchema.safeParse(saved).success);
  assert.isFalse(personaRevisionReceiptSchema.safeParse(approved).success);
  assert.isFalse(surveyRestartReceiptSchema.safeParse(saved).success);
}

function checkAssignment(): void
{
  const availability = { status: wire.NotStarted, assistantAssigned: false };
  assert.deepEqual(welcomeAvailabilitySchema.parse(availability), availability);
  const active = { status: wire.Active, question: 'Private question' };
  const expected = { status: wire.Active };
  assert.deepEqual(welcomeAvailabilitySchema.parse(active), expected);
}

it('checks the progress fields required to review a persona', progressForReview);
it('rejects revision IDs that could change the detail address', revisionAddresses);
it('requires the current revision, correct ID and survey generation', currentRevision);
it('distinguishes an edit from approval or a survey restart', distinctReceipts);
it('reads assignment without keeping a private question', checkAssignment);

/** Review needs the saved step numbers but must not retain private answer text. */
function removesAnswersFromReview(): void
{
  const answers = { step: 1, preferredName: 'Private name', pronouns: null };
  const partial = { ...survey, steps: [{ answers }] };
  const response = { ...reply, survey: partial };
  const progress = personaProgressSchema.parse(response);
  const expected = [{ answers: { step: 1 } }];
  assert.deepEqual(progress.survey.steps, expected);
}

it('keeps private answers out of the persona progress summary', removesAnswersFromReview);

/** Keep the allowed character set and both ends of the revision ID range. */
function checkRevisionIds(): void
{
  const longest = 'x'.repeat(200);
  for (const revisionId of ['a', 'A_1-review', longest])
  {
    const draft = { ...detail, revisionId };
    const checked = personaDetailSchema.parse(draft);
    assert.equal(checked.revisionId, revisionId);
  }
  for (const revisionId of ['', longest + 'x', 'a.b', 'a/b', 'a b', 'é'])
  {
    const draft = { ...detail, revisionId };
    const result = personaDetailSchema.safeParse(draft);
    assert.isFalse(result.success);
  }
}

it('checks revision ID spelling and length before loading a draft', checkRevisionIds);
