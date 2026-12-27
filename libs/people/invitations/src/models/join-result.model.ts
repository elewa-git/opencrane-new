/** @file Describe the outcome of accepting an invitation. */

/** Report whether the person joined, was refused or should try again. */
export type JoinResult =
  | {
    /** Tell a new membership from a repeat of the same request. */
    status: 'joined' | 'already_joined';
    /** Identify the member who joined. */
    memberId: string;
    /** Give the position of the saved join. */
    sequence: number;
  }
  | {
    /** Show that the person was not admitted. */
    status: 'refused';
    /** Show whether the refusal was saved for administrators. */
    recorded?: boolean;
    /** Explain the refusal to the person joining. */
    reason: 'no_session' | 'wrong_silo' | 'wrong_identity'
      | 'unknown_invitation' | 'expired_invitation' | 'unbound_invitation'
      | 'invitation_not_pending' | 'command_id_reused' | 'concurrent_change'
      | 'inviter_authority_ended' | 'invalid_request' | 'wrong_origin'
      | 'invalid_history' | 'ownership_stream_required' | 'sign_in_again'
      | 'unsupported_email' | 'access_removed' | 'already_member';
  }
  | {
    /** Show that the check could not finish. The person can try again. */
    status: 'unavailable';
  };
