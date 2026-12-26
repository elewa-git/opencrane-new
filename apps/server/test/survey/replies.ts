/** @file Read onboarding replies with the same contracts used by Web, keeping every saved field. */

import assert from 'node:assert/strict';

import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';

import { onboardingEntrySchema } from '@opencrane/protocol-agents-onboarding/entry';
import { progressSchema } from '@opencrane/protocol-agents-onboarding/progress';
import {
  personaApprovalReceiptSchema,
  personaDetailSchema,
  personaProgressSchema,
  personaRevisionListSchema,
  personaRevisionReceiptSchema,
} from '@opencrane/protocol-agents-persona';
import { surveyReceiptSchema } from '@opencrane/protocol-agents-survey';
import {
  savedWelcomeSchema,
  welcomeArchiveReceiptSchema,
  welcomeReceiptSchema,
} from '@opencrane/protocol-agents-welcome';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { chatListWithWelcomeSchema } from '@opencrane/protocol/chat';

// Web reads a subset of each reply. Keep the original fields for exact retry and privacy checks.
const position = z.int();
const committed = position.positive();
const positioned = z.object({ position: committed });
const surveyReply = progressSchema.and(messageObjectSchema);
const command = surveyReceiptSchema.and(messageObjectSchema);
const change = z.union([personaRevisionReceiptSchema, personaApprovalReceiptSchema]);
const savedChange = change.and(positioned);
const revision = savedChange.and(messageObjectSchema);
const detail = personaDetailSchema.extend({ position: committed });
const savedDetail = detail.and(messageObjectSchema);
const revisions = personaRevisionListSchema.and(messageObjectSchema);
const review = personaProgressSchema.and(messageObjectSchema);
const welcome = savedWelcomeSchema.and(messageObjectSchema);
const welcomeStart = welcomeReceiptSchema.extend({ welcomeId: z.string(), position: committed });
const welcomeChange = welcomeReceiptSchema.and(messageObjectSchema);
const archive = welcomeArchiveReceiptSchema.and(messageObjectSchema);
const entry = onboardingEntrySchema.and(messageObjectSchema);
const conversations = chatListWithWelcomeSchema.and(messageObjectSchema);

/** Keep the saved answers and command ids so the test can recognise a resumed survey. */
export function surveyProgress(response: LightMyRequestResponse)
{
  return surveyReply.parse(response.json());
}

/** Check a status returned by a survey command or the saved-command lookup. */
export function commandReply(response: LightMyRequestResponse)
{
  return command.parse(response.json());
}

/** Require a saved position before issuing the next conditional write. */
export function changeReceipt(response: LightMyRequestResponse)
{
  return positioned.parse(response.json());
}

/** Read all fields of a refusal when checking for private data. */
export function responseFields(response: LightMyRequestResponse)
{
  return messageObjectSchema.parse(response.json());
}

/** Keep both the saved position and the exact revision an approval refers to. */
export function revisionReceipt(response: LightMyRequestResponse)
{
  return revision.parse(response.json());
}

/** Check the saved text and revision before another edit makes it stale. */
export function revisionDetail(response: LightMyRequestResponse)
{
  return savedDetail.parse(response.json());
}

/** Preserve the page cursor when comparing revisions before and after replay. */
export function revisionList(response: LightMyRequestResponse)
{
  return revisions.parse(response.json());
}

/** Read the latest revision separately from the member’s approved revision. */
export function personaProgress(response: LightMyRequestResponse)
{
  return review.parse(response.json());
}

/** Require a saved approval before comparing its timestamp across a survey restart. */
export function approvalTime(response: LightMyRequestResponse)
{
  const result = personaProgress(response);
  assert.ok(result.approval);
  return result.approval.time;
}

/** Read the exact welcome question or completion saved for this member. */
export function welcomeProgress(response: LightMyRequestResponse)
{
  return welcome.parse(response.json());
}

/** Require the id and position of the specific welcome that the member can answer. */
export function welcomeStartReceipt(response: LightMyRequestResponse)
{
  return welcomeStart.parse(response.json());
}

/** Preserve the original start or pending answer when comparing retries. */
export function welcomeReceipt(response: LightMyRequestResponse)
{
  return welcomeChange.parse(response.json());
}

/** Require the timestamp saved by the completion worker. */
export function completedWelcome(response: LightMyRequestResponse)
{
  const result = welcomeProgress(response);
  assert.ok('completedAt' in result);
  assert.ok(result.completedAt);
  return result;
}

/** Check the result of an archive choice before reading the updated list. */
export function archiveReceipt(response: LightMyRequestResponse)
{
  return archive.parse(response.json());
}

/** Validate ordinary rows and the welcome row together before comparing their order. */
export function conversationList(response: LightMyRequestResponse)
{
  return conversations.parse(response.json());
}

/** Require a cursor when the test expects another page of conversations. */
export function listCursor(response: LightMyRequestResponse)
{
  const result = conversationList(response);
  assert.ok(result.nextCursor);
  return result.nextCursor;
}

/** Require a valid next page before the workspace can redirect a member. */
export function entryReply(response: LightMyRequestResponse)
{
  return entry.parse(response.json());
}
