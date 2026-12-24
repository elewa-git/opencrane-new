/** @file Check focus for the member actions that can appear together in the directory. */

import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, it, vi } from 'vitest';

import type { Access, Detail } from '../../../../../state/people/members/members.types';
import { dialogFixture } from '../../../../../test/support/dialog-fixture';
import { renderedFixture } from '../../../../../test/support/fixture-element';
import { InvitePanelComponent } from '../elements/invite/invite-panel.component';
import { MemberDetailScreenComponent } from '../members/member-detail-screen.component';
import { checkDialogFocus } from '../../../../../test/people/dialog-focus';

const dialog = dialogFixture();
// Keep these example replies independent of the values used in the UI.
const ordinaryMember = 'member';
const joinedAccount = 'joined';
const unavailableHistory = 'unavailable';
const changeRoleLabel = 'Change role';

const member: Detail = {
  memberId: 'kim',
  displayName: 'Kim Hill',
  email: 'kim@example.test',
  role: ordinaryMember,
  status: joinedAccount,
  joinedAt: '2026-03-12T10:00:00Z',
  groups: [],
  memberSequence: 2,
  ownershipSequence: 1,
  permissions: { changeRole: true, remove: true, manageOwnership: true },
  personalAssistant: { status: unavailableHistory },
  rejoinedAt: { status: unavailableHistory },
};
const access: Access = {
  checkedAt: '2026-10-15T10:00:00Z',
  complete: true,
  unavailableSections: [],
  rows: [],
};

function readMember(input: RequestInfo | URL): Promise<Response>
{
  const url = input instanceof Request ? input.url : String(input);
  if (url.endsWith('/access'))
    return Promise.resolve(Response.json(access));
  if (url.endsWith('/departure'))
    return Promise.resolve(new Response(null, { status: 503 }));
  return Promise.resolve(Response.json(member));
}

function restoreDialog()
{
  vi.unstubAllGlobals();
  dialog.restore();
}

beforeEach(dialog.install);
afterEach(restoreDialog);

async function returnToMemberButton()
{
  vi.stubGlobal('fetch', readMember);
  const fixture = TestBed.createComponent(MemberDetailScreenComponent);
  fixture.componentRef.setInput('memberId', member.memberId);
  fixture.detectChanges();

  function roleButton(): HTMLButtonElement
  {
    const root = renderedFixture(fixture);
    const buttons = root.querySelectorAll('.member-actions button');
    for (const button of buttons)
    {
      const label = button.textContent?.trim();
      if (button instanceof HTMLButtonElement && label === changeRoleLabel)
        return button;
    }
    throw new Error('Expected a role change button');
  }

  const role = await vi.waitFor(roleButton);
  checkDialogFocus(fixture, role);
  const root = renderedFixture(fixture);
  const removal = root.querySelector('.member-actions .destructive');
  if (!(removal instanceof HTMLButtonElement))
    throw new Error('Expected a member removal button');
  checkDialogFocus(fixture, removal);
}

function returnToInvitationButton()
{
  const fixture = TestBed.createComponent(InvitePanelComponent);
  fixture.componentRef.setInput('allowed', true);
  fixture.componentRef.setInput('selectedTab', 'invitations');
  const root = renderedFixture(fixture);
  const invitation = root.querySelector('.invite-entry');
  if (!(invitation instanceof HTMLButtonElement))
    throw new Error('Expected an invitation button');
  checkDialogFocus(fixture, invitation);
}

it('returns to the right button when switching from a role change to removal', returnToMemberButton);
it('returns to Invite people after Escape', returnToInvitationButton);
