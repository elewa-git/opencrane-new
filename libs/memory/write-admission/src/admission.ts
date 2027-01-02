/** @file Reserve a place for one Memory write without letting one member fill the queue. */
// Hold a place for another writer even when a member submits work across several scopes.
const processLimit = 4;
const queueLimit = 8;
const waitMs = 100;

/** Use the same reply for a full queue and a place that expired before it was available. */
const queueBusyMessage = 'Memory writes are busy';
/** Keep a duplicate request distinct from a second request for another scope. */
const duplicateWriteMessage = 'This member already has a write in this scope';
/** A waiting member must leave the remaining places free for others. */
const waitingWriteMessage = 'This member already has a waiting write';

/** Signal a duplicate, full queue or expired wait so Server can refuse this attempt. */
export class MemoryBusy extends Error
{
}

type Write = {
  member: string;
  pair: string;
};
type WaitingWrite = {
  write: Write;
  result: ReturnType<typeof Promise.withResolvers<() => void>>;
  timer: ReturnType<typeof setTimeout>;
  deadline: number;
};

const activeMembers = new Set<string>();
const waitingMembers = new Set<string>();
const reservedPairs = new Set<string>();
const waitingWrites: WaitingWrite[] = [];

/** Keep a place for other members while this member has a write in progress. */
function canStart(write: Write)
{
  return activeMembers.size < processLimit && !activeMembers.has(write.member);
}

/** Hold one place until the caller releases it, including when a write fails. */
function startWrite(write: Write)
{
  activeMembers.add(write.member);
  /** Free the scope before looking for the next eligible write. */
  function release()
  {
    activeMembers.delete(write.member);
    reservedPairs.delete(write.pair);
    startWaitingWrites();
  }
  return release;
}

/** Release both reservations when a queued write runs out of time. */
function refuseWaitingWrite(waiting: WaitingWrite)
{
  clearTimeout(waiting.timer);
  waitingMembers.delete(waiting.write.member);
  reservedPairs.delete(waiting.write.pair);
  waiting.result.reject(new MemoryBusy(queueBusyMessage));
}

/** Skip members already writing so another member can use a free place. */
function startWaitingWrites()
{
  for (let index = 0; index < waitingWrites.length; index++) {
    const waiting = waitingWrites[index]!;
    if (performance.now() >= waiting.deadline) {
      waitingWrites.splice(index, 1);
      index--;
      refuseWaitingWrite(waiting);
      continue;
    }
    // Leave room for another member rather than waiting behind a member already at their limit.
    if (!canStart(waiting.write)) {
      continue;
    }
    waitingWrites.splice(index, 1);
    index--;
    clearTimeout(waiting.timer);
    waitingMembers.delete(waiting.write.member);
    const release = startWrite(waiting.write);
    waiting.result.resolve(release);
  }
}

/** Reserve this member’s only waiting place while another write finishes. */
function waitForWrite(write: Write)
{
  waitingMembers.add(write.member);
  const result = Promise.withResolvers<() => void>();
  /** Refuse only a write that still has a place in the queue. */
  function expire()
  {
    const index = waitingWrites.indexOf(waiting);
    if (index !== -1) {
      waitingWrites.splice(index, 1);
      refuseWaitingWrite(waiting);
    }
  }
  const timer = setTimeout(expire, waitMs);
  const waiting = { write, result, timer, deadline: performance.now() + waitMs };
  waitingWrites.push(waiting);
  return result.promise;
}

/** Limit concurrent writes and prevent two changes to the same member and scope. */
export async function acquireMemoryWrite(
  silo: string,
  memberId: string,
  scopeId: string,
): Promise<() => void>
{
  const member = JSON.stringify([silo, memberId]);
  const pair = JSON.stringify([silo, memberId, scopeId]);
  const write = { member, pair };
  if (reservedPairs.has(pair)) {
    throw new MemoryBusy(duplicateWriteMessage);
  }
  if (waitingMembers.has(member)) {
    throw new MemoryBusy(waitingWriteMessage);
  }
  if (canStart(write)) {
    reservedPairs.add(pair);
    return startWrite(write);
  }
  if (waitingWrites.length >= queueLimit) {
    throw new MemoryBusy(queueBusyMessage);
  }
  // Keep both limits across scopes so one member cannot fill the shared queue.
  reservedPairs.add(pair);
  return waitForWrite(write);
}
