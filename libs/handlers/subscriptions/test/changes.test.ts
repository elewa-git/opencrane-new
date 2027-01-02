import { deepStrictEqual, throws } from 'node:assert/strict';
import { it } from 'vitest';

import { subscriptionChanges } from '../src/changes.ts';

const saved = '[{"name":"update-members","eventTypes":["member.joined","member.removed"]}]';

function eventOrder()
{
  const reordered = '[{"eventTypes":["member.removed","member.joined"],"name":"update-members"}]';
  deepStrictEqual(subscriptionChanges(saved, reordered), []);
}

function changingJobs()
{
  const current = [
    { name: 'new-job', eventTypes: ['member.joined'] },
    { name: 'update-members', eventTypes: ['member.removed', 'member.invited'] },
  ];
  const expected = [
    {
      handler: 'update-members',
      addedTypes: ['member.invited'],
      removedTypes: ['member.joined'],
      eventCount: 0,
    },
    {
      handler: 'new-job',
      addedTypes: ['member.joined'],
      removedTypes: [],
      eventCount: 0,
    },
  ];
  deepStrictEqual(subscriptionChanges(saved, JSON.stringify(current)), expected);
}

function retiredJob()
{
  const previous = [
    { name: 'retired', eventTypes: ['old.event'] },
    { name: 'retired', eventTypes: ['later.event'], previousVersion: 1 },
  ];
  const expected = {
    handler: 'retired',
    addedTypes: [],
    removedTypes: ['later.event'],
    eventCount: 0,
  };
  deepStrictEqual(subscriptionChanges(JSON.stringify(previous), '[]'), [expected]);
}

function invalidManifest()
{
  const malformed = '[{"name":"update-members","eventTypes":["member.joined",false]}]';
  function invalidSavedList()
  {
    subscriptionChanges(malformed, saved);
  }
  function invalidCurrentList()
  {
    subscriptionChanges(saved, malformed);
  }
  function brokenJson()
  {
    subscriptionChanges('[', saved);
  }

  const refusal = { message: 'Invalid dispatcher manifest' };
  throws(invalidSavedList, refusal);
  throws(invalidCurrentList, refusal);
  throws(brokenJson, SyntaxError);
}

it('ignores changes to field and event order', eventOrder);
it('reports changed jobs before new ones and starts each scan count at zero', changingJobs);
it('uses the last saved list for a retired job and ignores extra fields', retiredJob);
it('rejects malformed input on either side before planning the upgrade', invalidManifest);
