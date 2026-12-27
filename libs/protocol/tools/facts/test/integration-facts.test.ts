/** @file Keep recipient, grant and membership fields consistent across access settings. */
import { assert, it } from 'vitest';
import {
  modelAccessCandidatesQuerySchema,
  modelAccessCommandSchema,
  modelAccessGrantSchema,
  modelAccessReceiptSchema,
} from '@opencrane/protocol-models-access';
import { integrationFactsSchema } from '../src/integration-facts.ts';

/** Preserve the recipient names used by the model editor and the saved tool audience. */
function checkRecipientChoices()
{
  const recipients = ['member', 'team', 'assistant'];
  const names = { member: 'member', team: 'team', assistant: 'assistant' };
  const allowedFor = integrationFactsSchema.shape.allowedFor;
  const grant = allowedFor.shape.grants.element;
  assert.deepEqual(grant.shape.granteeKind.options, recipients);
  assert.deepEqual(modelAccessCandidatesQuerySchema.shape.kind.options, recipients);
  assert.deepEqual(modelAccessCommandSchema.shape.granteeKind.options, recipients);
  assert.deepEqual(modelAccessGrantSchema.shape.granteeKind.enum, names);
}

it('keeps the recipient choices stable for models and tools', checkRecipientChoices);

/** Preserve the recorded grant operations and the resulting states shown in Web. */
function checkGrantChanges()
{
  const operations = ['grant.given', 'grant.revoked'];
  const states = ['granted', 'revoked'];
  const names = { granted: 'granted', revoked: 'revoked' };
  const allowedFor = integrationFactsSchema.shape.allowedFor;
  const grant = allowedFor.shape.grants.element;
  assert.deepEqual(modelAccessReceiptSchema.shape.operation.options, operations);
  assert.deepEqual(grant.shape.state.options, states);
  assert.deepEqual(modelAccessGrantSchema.shape.state.enum, names);
}

it('distinguishes recorded operations from displayed grant states', checkGrantChanges);

function checkSavedMemberships()
{
  const grants = integrationFactsSchema.shape.allowedFor;
  const row = grants.shape.grants.element;
  const membership = row.shape.membershipStatus;
  const choices = membership.unwrap();
  const known = ['joined', 'invited', 'departed', 'unknown'] as const;
  assert.deepEqual(choices.options, [...known]);
  assert.isNull(membership.parse(null));
  assert.isFalse(membership.safeParse('unconfirmed').success);
  assert.deepEqual(grants.shape.iam.options, ['current', 'applying']);
}

it('reports membership and permission progress in saved grant facts', checkSavedMemberships);
