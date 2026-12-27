/** @file Check the read and event writer shared by the three parts of member departure. */
import { existsSync, readFileSync } from 'node:fs';

import { readAtBase } from './ci/baseline.mjs';
import { hasStatement, sameDeclarations } from './whole-stream-moves.mjs';

const handler = 'apps/ops/src/departure-cleanup.ts';
const people = 'libs/people/main/src/membership/departure/cleanup.ts';
const computers = 'libs/computers/lifecycle/src/departure.ts';
const writer = '#appendChanges unresolved change.type';
const shared = '  actor, type Change, readHistory, savedDeparture, cleanupInputs, personalAssistants,\n' +
  '  grantChanges, appendChanges, cleanupId,\n';
const peopleNames = new Set([
  'categories', 'actor', 'Change', 'readHistory', 'savedDeparture', 'cleanupInputs',
  'personalAssistants', 'grantChanges', 'appendChanges', 'cleanupId',
]);

const payloadImport = "import type { EventPayload } from '@opencrane/events-definitions/types';";
const oldChange = 'type Change = { type: string; resource: string; data: Record<string, unknown> };';
const savedChange = 'type Change = { type: string; resource: string; data: EventPayload };';

/** Match the one reviewed type substitution without changing either operation under comparison. */
function departureDeclarations(previous, cleanup)
{
  if (!hasStatement(people, savedChange))
    return previous;
  cleanup.wiring.push(payloadImport);
  return previous.replace(oldChange, savedChange);
}

/** Transfer one departure read or its existing dynamic writer only after checking all three files. */
export function movedDeparture(key, before, after) {
  if (key !== people && key !== people + writer) return false;
  const old = key === people ? handler : handler + writer;
  if (before[old] !== 1 || after[key] !== 1 || Object.hasOwn(after, old)) return false;
  if (readAtBase(people) !== undefined || readAtBase(computers) !== undefined) return false;
  const previous = readAtBase(handler);
  if (previous === undefined || !existsSync(handler)) return false;
  if (!existsSync(people) || !existsSync(computers)) return false;
  const cleanup = {
    content: readFileSync(people, 'utf8'), names: peopleNames,
    wiring: ['export {\n' + shared + '};'],
  };
  const suspension = {
    content: readFileSync(computers, 'utf8'), names: new Set(['suspendPersonalComputers']),
    wiring: [
      "import { readHistory, appendChanges, cleanupId } from '@opencrane/people/departure';",
      'export { suspendPersonalComputers };',
    ],
  };
  const dispatcher = {
    content: readFileSync(handler, 'utf8'),
    wiring: [
      "import { suspendPersonalComputers } from '@opencrane/computers-lifecycle/departure';",
      "import {\n" + shared + "} from '@opencrane/people/departure';",
    ],
  };
  const original = departureDeclarations(previous, cleanup);
  return sameDeclarations(original, [cleanup, suspension, dispatcher]);
}
