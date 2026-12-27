/** @file Check the read and event writer shared by the three parts of member departure. */
import { baseCommit, contentAtMove, readAtRevision } from './ci/baseline.mjs';
import { sameImplementation } from './ci/module-moves.mjs';
import { revisions } from './whole-stream-history.mjs';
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
function departureDeclarations(previous, cleanup, revision)
{
  if (!hasStatement(people, savedChange, revision))
    return previous;
  cleanup.wiring.push(payloadImport);
  return previous.replace(oldChange, savedChange);
}

const names = "import { TeamMembershipEvent } from '@opencrane/events-people-membership';";
const originalLink = "import { suspendPersonalComputers } from '@opencrane/computers';";
const directLink = "import { suspendPersonalComputers } from '@opencrane/computers-lifecycle/departure';";

/** Compare the exact team checks in Ops only after the original three files passed together. */
function teamChecks(dispatcher, revision)
{
  if (!hasStatement(handler, names, revision))
    return;
  dispatcher.wiring.push(names);
  const added = 'if (membership?.type !== TeamMembershipEvent.Added) {\n    return [];\n  }';
  const original = "if (membership?.type !== 'team.member_added') return [];";
  const condition = dispatcher.content.replace(added, original);
  const eventRead = condition.replaceAll('=== TeamMembershipEvent.Removed)',
    "=== 'team.member_removed')");
  dispatcher.content = eventRead.replace('type: TeamMembershipEvent.Removed, resource: teamId',
    "type: 'team.member_removed', resource: teamId");
}

/** Verify one version of all three operations, including the former Computers import in Git. */
function sameDeparture(previous, revision, afterMove)
{
  const operations = contentAtMove(people, revision);
  const lifecycle = contentAtMove(computers, revision);
  const source = contentAtMove(handler, revision);
  if (!operations || !lifecycle || !source)
    return false;
  const cleanup = {
    content: operations, names: peopleNames,
    wiring: ['export {\n' + shared + '};'],
  };
  const suspension = {
    content: lifecycle, names: new Set(['suspendPersonalComputers']),
    wiring: [
      "import { readHistory, appendChanges, cleanupId } from '@opencrane/people/departure';",
      'export { suspendPersonalComputers };',
    ],
  };
  const earlier = revision && hasStatement(handler, originalLink, revision);
  const dispatcher = {
    content: source,
    wiring: [
      earlier ? originalLink : directLink,
      "import {\n" + shared + "} from '@opencrane/people/departure';",
    ],
  };
  if (afterMove)
    teamChecks(dispatcher, revision);
  const original = departureDeclarations(previous, cleanup, revision);
  return sameDeclarations(original, [cleanup, suspension, dispatcher]);
}

/** Require the allowance to move with the operation and stay with its only owner. */
function sameOwner(base, move, key, old)
{
  const reading = key === people;
  const ledger = reading ? 'scripts/whole-stream-reads.json' : 'scripts/event-writer-exceptions.json';
  let owner = old;
  for (const revision of revisions(base, ledger))
  {
    if (revision === move)
      owner = key;
    const content = readAtRevision(ledger, revision);
    if (!content)
      return false;
    const counts = JSON.parse(content);
    const recorded = reading ? counts.known : counts;
    const other = owner === old ? key : old;
    if (recorded?.[owner] !== 1 || Object.hasOwn(recorded, other))
      return false;
  }
  return owner === key;
}

/** Reject a change to any operation even when a later commit restores the original text. */
function checkedHistory(base, move, previous)
{
  for (const revision of revisions(base, handler, move + '^'))
  {
    const source = readAtRevision(handler, revision);
    if (!source || !sameImplementation(previous, source))
      return false;
  }
  if (!sameDeparture(previous, move, false))
    return false;
  for (const revision of revisions(move, [handler, people, computers]))
  {
    if (!sameDeparture(previous, revision, true))
      return false;
  }
  return true;
}

/** Transfer the departure read or dynamic writer only once, after verifying the whole split. */
export function movedDeparture(key, before, after)
{
  if (key !== people && key !== people + writer)
    return false;
  const old = key === people ? handler : handler + writer;
  if (before[old] !== 1 || after[key] !== 1 || Object.hasOwn(after, old))
    return false;
  const base = baseCommit();
  if (!base || readAtRevision(people, base) !== undefined)
    return false;
  if (readAtRevision(computers, base) !== undefined)
    return false;
  const previous = readAtRevision(handler, base);
  if (!previous)
    return false;
  const [move] = revisions(base, [people, computers]);
  if (!move)
    return sameDeparture(previous, undefined, false);
  if (!sameOwner(base, move, key, old) || !checkedHistory(base, move, previous))
    return false;
  return sameDeparture(previous, undefined, true);
}
