import {
  personaRevisionReceiptSchema, surveyRestartReceiptSchema,
} from '@opencrane/protocol-agents-persona';
import { unknownSurveyStatusSchema } from '@opencrane/protocol-agents-survey';
import { expect, it } from 'vitest';
import { readOnboardingReply } from './onboarding-reply';

const revision = {
  status: 'confirmed',
  operation: 'onboarding.persona_revised',
  commandId: 'edit',
  revision: 4,
  revisionId: 'reviewed',
};

it('returns the checked persona revision without unrelated fields', readsRevision);
it('refuses a revision receipt as proof of restarting the survey', checksOperation);
it('recognises the explicit reply for a command whose result is uncertain', readsStatus);
it('leaves unreadable JSON to the caller’s recovery rule', rejectsBrokenReply);

/** Use the validator output so unrelated private fields do not escape the reader. */
async function readsRevision(): Promise<void>
{
  const body = { ...revision, replacement: 'Private draft' };
  const response = Response.json(body);
  const receipt = await readOnboardingReply(response, personaRevisionReceiptSchema);
  expect(receipt).toEqual(revision);
  expect(receipt?.revisionId).toBe(revision.revisionId);
}

/** A confirmed status alone cannot identify the operation that succeeded. */
async function checksOperation(): Promise<void>
{
  const response = Response.json(revision);
  const receipt = await readOnboardingReply(response, surveyRestartReceiptSchema);
  expect(receipt).toBeNull();
}

/** An explicit uncertain result must keep the original command available. */
async function readsStatus(): Promise<void>
{
  const status = { status: 'unknown' };
  const response = Response.json(status, { status: 503 });
  const receipt = await readOnboardingReply(response, unknownSurveyStatusSchema);
  expect(receipt).toEqual(status);
}

/** Avoid showing raw error pages as part of a private onboarding conversation. */
async function rejectsBrokenReply(): Promise<void>
{
  const response = new Response('<html>', { status: 503 });
  const receipt = await readOnboardingReply(response, unknownSurveyStatusSchema);
  expect(receipt).toBeNull();
}
