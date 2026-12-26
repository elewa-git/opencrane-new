/** @file Match a Server reply to the pending grant for a Computer report. */

import type { reportJournal } from '../../reports/report-journal.ts';
import type { BridgeReport } from '../../reports/report-journal.types.ts';
import { readAcknowledgedGrant } from './grant.ts';
import type { Grant, TurnRunnerState } from './runner.types.ts';

/** Keep replay, refusal and grant expiry on the same set of pending sequences. */
export class GrantRequests
{
  private readonly journal: Pick<ReturnType<typeof reportJournal>, 'reports' | 'forgetText'>;
  private readonly send: (report: BridgeReport) => void;
  private readonly state: Pick<TurnRunnerState, 'waiting'>;

  /** Use the same pending grants when a socket is replaced or a turn is interrupted. */
  constructor(
    journal: Pick<ReturnType<typeof reportJournal>, 'reports' | 'forgetText'>,
    send: (report: BridgeReport) => void,
    state: Pick<TurnRunnerState, 'waiting'>,
  )
  {
    this.journal = journal;
    this.send = send;
    this.state = state;
  }

  /** Expire a renewal that received no answer. */
  expireRenewal(sequence: number)
  {
    const settle = this.state.waiting.get(sequence);
    this.state.waiting.delete(sequence);
    settle?.(new Error('No new turn pass'));
  }

  /** Wait for the grant that authorises execution. */
  waitForGrant(sequence: number, previousStart?: BridgeReport)
  {
    const registerWaiter = this.registerWaiter.bind(this, sequence, previousStart);
    return new Promise<Grant>(registerWaiter);
  }

  /** Associate a waiting caller with the report awaiting acknowledgement. */
  private registerWaiter(
    sequence: number,
    previousStart: BridgeReport | undefined,
    resolve: (grant: Grant) => void,
    reject: (reason: Error) => void,
  )
  {
    /** Complete the grant wait with either permission or an error. */
    function settle(grant: Grant | Error)
    {
      if (grant instanceof Error)
      {
        reject(grant);
      }
      else
      {
        resolve(grant);
      }
    }
    this.state.waiting.set(sequence, settle);
    if (previousStart)
    {
      this.send(previousStart);
    }
  }

  /** Apply a Server acknowledgement to the matching report or grant wait. */
  acknowledge<Sequence, Reply extends object>(sequence: Sequence, value?: Reply)
  {
    assertReportedSequence(sequence, this.journal.reports.length);
    if (value && 'retryable' in value && value.retryable === true)
      return;

    this.journal.forgetText(sequence);
    const resolve = this.state.waiting.get(sequence);
    if (!resolve || !value)
      return;

    if ('refused' in value && typeof value.refused === 'string')
    {
      this.state.waiting.delete(sequence);
      resolve(new Error(value.refused));
      return;
    }
    if (!('token' in value) || typeof value.token !== 'string')
      return;
    if (!('expiresAt' in value) || typeof value.expiresAt !== 'number')
      return;
    if (!(value.expiresAt > Date.now()))
      return;

    this.state.waiting.delete(sequence);
    const grant = readAcknowledgedGrant(value, value.token, value.expiresAt);
    resolve(grant);
  }
}

/** Refuse an acknowledgement that cannot refer to a saved report. */
function assertReportedSequence<Sequence>(
  sequence: Sequence,
  lastSequence: number,
): asserts sequence is Sequence & number
{
  if (typeof sequence !== 'number' || !Number.isSafeInteger(sequence)
    || sequence < 1 || sequence > lastSequence)
    throw new Error('Invalid ack');
}
