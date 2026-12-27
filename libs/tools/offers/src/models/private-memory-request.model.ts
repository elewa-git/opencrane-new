/** @file Describe a private Memory turn and the caller allowed to use its tools. */
import type { TurnSummary } from '@opencrane/auth-computers/models/computer-summary';
import type { privateCallers } from '@opencrane/computers-private-callers';
import type { personalRecallQualified } from '../recall-qualification.ts';
import type { TurnToolAccess } from './turn-tool-request.model.ts';

/** Add the owner of the facts to the usual checks for a turn's tools. */
export type PersonalMemoryInput = TurnToolAccess & {
  /** Installation that holds the facts. */
  silo: string;
  /** Private Memory of the member. It must match the member who sent the message. */
  scopeId: string;
};

/** The list of private callers that one computer keeps in memory. */
type PrivateCallers = ReturnType<typeof privateCallers>;

/** Say exactly which private turn may use Memory and until when. */
export type PrivateMemoryGrant = Parameters<PrivateCallers['register']>[0] & {
  /** Installation in which the turn runs. */
  silo: string;
  /** Member whose facts the turn may use. */
  requesterId: string;
  /** Assistant that runs the turn. */
  assistantId: string;
  /** Computer that was given the turn. */
  computerId: string;
  /** Thread bound to the turn. A call from another thread is refused. */
  thread: string;
};

/** Bring together the saved turn, its grant and the caller that must all agree. */
export type PrivateMemoryInput = PersonalMemoryInput & {
  /** Turn as recorded by Server. It must have started and not have ended. */
  turn: TurnSummary | undefined;
  /** Permission given to this turn, if any. */
  grant: PrivateMemoryGrant | undefined;
  /** Secret that proves which private caller is asking. Never log it. */
  caller: string | undefined;
  /** Check that the caller is still registered for this turn and thread. */
  callers: Pick<PrivateCallers, 'identify' | 'permits' | 'check'>;
};

/** Add the test results that this installation needs before it offers private Memory. */
export type QualifiedPrivateMemoryInput = PrivateMemoryInput & {
  /** Source, image and environment that are running now. */
  runtime?: Parameters<typeof personalRecallQualified>[0];
  /** Saved test results. They must match what is running. */
  qualification?: Parameters<typeof personalRecallQualified>[1];
};

/** Identify who received a private tool list, so nobody else can use a copy. */
export interface PrivateToolIdentity {
  /** Secret of the private caller. Never log it. */
  caller: string;
  /** Turn that the list was prepared for. */
  grant: PrivateMemoryGrant;
}
