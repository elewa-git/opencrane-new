/** @file Describe the member details required by a group participant check. */

/** Match membership by id even when a displayed name has changed. */
export interface ParticipantIdentity
{
  /** Identify the colleague or existing participant. */
  memberId: string;
}
