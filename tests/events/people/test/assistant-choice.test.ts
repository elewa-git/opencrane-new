/** @file Keep invitation choices distinct from the automatic setup for the first owner. */

import { assert, it } from 'vitest';

import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';

const humanPrincipal = 'human';

const membershipTypes = ['member.invited', 'member.joined'];
const choices = ['provision', 'none', undefined] as const;
const invalidChoices = ['owner', '', true, null] as const;
type AssistantChoiceExample = (typeof choices)[number] | (typeof invalidChoices)[number];

function membershipEvent(type: string, personalAssistant: AssistantChoiceExample)
{
  const definition = getEventDefinition(type);
  const example = definition?.example;
  if (!example || typeof example !== 'object')
    throw new Error('Membership example missing');

  const data = { ...example, personalAssistant };
  return {
    id: 'membership-choice', commandId: 'membership-choice', type, data,
    subject: 'member-alice', silo: 'acme', source: 'test',
    time: '2026-10-01T12:00:00Z', principal: { kind: humanPrincipal, id: 'alice' },
  };
}

function acceptsAssistantChoices(type: string)
{
  for (const choice of choices)
  {
    const input = membershipEvent(type, choice);
    const result = parseEventByType(input);
    assert.isTrue(result.success, `${type}: ${String(choice)}`);
  }
}

const checkChoice = it.each(membershipTypes);
checkChoice('%s accepts an assistant choice and older events without it', acceptsAssistantChoices);

function refusesInvalidChoices(type: string)
{
  for (const choice of invalidChoices)
  {
    const input = membershipEvent(type, choice);
    const result = parseEventByType(input);
    assert.isFalse(result.success);
  }
}

checkChoice('%s refuses an invalid assistant choice', refusesInvalidChoices);

function keepsBootstrapChoiceUnavailable()
{
  const input = membershipEvent('silo.owner_bootstrapped', 'none');
  assert.isFalse(parseEventByType(input).success);
}

it('keeps the first owner bootstrap separate from invitation assistant choices',
  keepsBootstrapChoiceUnavailable);
