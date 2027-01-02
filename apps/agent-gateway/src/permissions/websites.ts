/** @file Forward one website permission request from this silo and verify the matching answer. */
import {
  checkedWebsiteReply, checkedWebsiteRequest,
} from '@opencrane/protocol-computers-destinations/approval';
import type {
  CheckWebsitePermission, WebsitePermissionRequest,
} from '@opencrane/protocol-computers-destinations/approval.types';

/** Accept only the installed operation. The caller cannot select an Approver or a destination. */
export function websitePermission(silo: string, approve: CheckWebsitePermission): CheckWebsitePermission
{
  /** Stop on a different installation, a changed reply or a cancelled request. */
  async function check(input: WebsitePermissionRequest, signal: AbortSignal)
  {
    signal.throwIfAborted();
    const request = checkedWebsiteRequest(input);
    if (request.silo !== silo)
      throw new Error('Wrong silo');

    const reference = { ...request };
    const answer = await approve(reference, signal);
    signal.throwIfAborted();
    return checkedWebsiteReply(request, answer);
  }

  return check;
}
