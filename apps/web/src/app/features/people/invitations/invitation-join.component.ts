/** @file Show the invitation identified by the current link and let the member respond. */

import { ChangeDetectionStrategy, Component, inject, input, type OnDestroy, type OnInit }
  from '@angular/core';
import { isRecordId } from '@opencrane/protocol-record-ids';
import { SignOutComponent } from '../../identity/elements/sign-out.component';
import { NAVIGATE } from '../../../core/navigate';
import { InvitationJoinStore } from '../../../../../state/people/invitations/accept/invitation-join.store';
import { invitationRoute, InvitationState, type InvitationLink }
  from '../../../../../state/people/invitations/accept/invitation-join.types';

/** Open only a complete invitation URL containing two valid record IDs. */
export function invitationLink(pathname: string): InvitationLink | undefined
{
  const [, route, memberId, invitationId, extra] = pathname.split('/');
  if (route !== invitationRoute || extra !== undefined || !memberId || !invitationId)
    return undefined;
  if (!isRecordId(memberId) || !isRecordId(invitationId))
    return undefined;
  return { memberId, invitationId };
}

/** Collect a display name and report the result of accepting an invitation. */
@Component({
  selector: 'oc-invitation-join',
  imports: [SignOutComponent],
  templateUrl: './invitation-join.component.html',
  styleUrl: './invitation-join.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvitationJoinComponent implements OnInit, OnDestroy
{
  /** Use the same choices in the form as in the store. */
  protected readonly viewState = InvitationState;
  /** Identify the member and invitation selected by the checked link. */
  readonly invitation = input.required<InvitationLink>();
  protected readonly store = new InvitationJoinStore(this.invitation, inject(NAVIGATE));

  /** Check whether the signed-in person can start accepting the invitation. */
  ngOnInit(): void
  {
    void this.store.start();
  }

  /** Stop waiting for the next page when the invitation closes. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Keep the form open while the server checks this invitation. */
  protected async accept(event: Event, name: string): Promise<void>
  {
    event.preventDefault();
    await this.store.accept(name);
  }
}
