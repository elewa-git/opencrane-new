import { assert, expect, it } from 'vitest';
import {
  personaProgressSchema, personaDetailSchema, personaRevisionListSchema,
  personaApprovalReceiptSchema, personaRevisionReceiptSchema, surveyRestartReceiptSchema,
  welcomeAvailabilitySchema,
} from '@opencrane/protocol-agents-persona';
import { matchesCurrentRevision } from '@opencrane/protocol-agents-persona/review';

const survey = { generation: 2, position: 7, steps: [
    { answers: { step: 1 } }, { answers: { step: 2 } },
    { answers: { step: 3 } }, { answers: { step: 4 } },
  ] };
const revision = { revision: 2, revisionId: 'revision-two' };
const detail = { ...revision, generation: 2, current: true, replacement: 'Private draft' };
const reply = { currentRevision: 2, survey };
const approval = { ...revision, time: '2026-10-26T16:12:00Z' };

function progressForReview() {
  expect(personaProgressSchema.parse(reply)).toEqual(reply);
  const withApproval = { ...reply, approval };
  expect(personaProgressSchema.parse(withApproval)).toEqual(withApproval);
  const missingTime = { ...reply, approval: revision };
  expect(personaProgressSchema.safeParse(missingTime).success).toBe(false);
  expect(personaProgressSchema.safeParse({ survey }).success).toBe(false);
}

function revisionAddresses() {
  const list = { currentRevision: 2, revisions: [revision] };
  expect(personaRevisionListSchema.parse(list)).toEqual(list);
  const other = { revision: 2, revisionId: '../another' };
  const invalidList = { ...list, revisions: [other] };
  expect(personaRevisionListSchema.safeParse(invalidList).success).toBe(false);
  expect(personaDetailSchema.safeParse({ ...detail, ...other }).success).toBe(false);
}

function currentRevision() {
  const checked = personaDetailSchema.parse(detail);
  const progress = personaProgressSchema.parse(reply);
  expect(matchesCurrentRevision(checked, revision.revisionId, progress)).toBe(true);
  expect(matchesCurrentRevision(checked, 'another-id', progress)).toBe(false);
  const old = { ...checked, generation: 1 };
  expect(matchesCurrentRevision(old, revision.revisionId, progress)).toBe(false);
  const replaced = { ...checked, current: false };
  expect(matchesCurrentRevision(replaced, revision.revisionId, progress)).toBe(false);
  const newer = { ...progress, currentRevision: 3 };
  expect(matchesCurrentRevision(checked, revision.revisionId, newer)).toBe(false);
}

function distinctReceipts() {
  const confirmed = { status: 'confirmed', commandId: 'command-one' };
  const saved = { ...confirmed, ...revision, operation: 'onboarding.persona_revised' };
  const approved = { ...confirmed, ...approval, operation: 'onboarding.persona_approved' };
  const restarted = { ...confirmed, operation: 'onboarding.survey_restarted' };
  expect(personaRevisionReceiptSchema.parse(saved)).toEqual(saved);
  expect(personaApprovalReceiptSchema.parse(approved)).toEqual(approved);
  expect(surveyRestartReceiptSchema.parse(restarted)).toEqual(restarted);
  expect(personaApprovalReceiptSchema.safeParse(saved).success).toBe(false);
  expect(personaRevisionReceiptSchema.safeParse(approved).success).toBe(false);
  expect(surveyRestartReceiptSchema.safeParse(saved).success).toBe(false);
}

function checkAssignment() {
  const availability = { status: 'not_started', assistantAssigned: false };
  expect(welcomeAvailabilitySchema.parse(availability)).toEqual(availability);
  const active = { status: 'welcome_active', question: 'Private question' };
  expect(welcomeAvailabilitySchema.parse(active)).toEqual({ status: 'welcome_active' });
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
  const progress = personaProgressSchema.parse({ ...reply, survey: partial });
  expect(progress.survey.steps).toEqual([{ answers: { step: 1 } }]);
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
