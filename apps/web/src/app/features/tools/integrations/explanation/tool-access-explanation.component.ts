/** @file Explain whether a person and assistant can use a tool together. */

import {
  ChangeDetectionStrategy, Component, input, type OnDestroy, type OnInit,
} from '@angular/core';
import { CheckedGrant, ProfileStatus, ToolAccessReason } from '@opencrane/protocol-people-inventory/review';
import type {
  MemberAccessSource, MemberGrantStatus,
} from '../../../../../../state/people/members/members.types';
import {
  AccessCheck, GrantSource, unnamedRequester,
} from '../../../../../../state/tools/access/tool-access.types';
import { ToolAccessExplanationStore } from '../../../../../../state/tools/access/tool-access-explanation.store';

const noSource = '—';
const unnamedGroup = 'a group';
const unfamiliarExplanation = "Another check didn't pass";

const reasonText: Record<string, string> = {
  [ToolAccessReason.NoRequesterGrant]: 'This person needs access to this integration.',
  [ToolAccessReason.NoAssistantGrant]: 'This assistant needs access to this integration.',
  [ToolAccessReason.CannotAct]: 'This assistant cannot act for this person.',
  [ToolAccessReason.PermissionsUnavailable]: "Access couldn't be checked.",
  [ToolAccessReason.PublicationUnavailable]: 'Publishing is not available yet.',
  [ToolAccessReason.ProfileNotSupported]: 'Personal accounts are not available on this version.',
  [ToolAccessReason.ProfileUnavailable]: "The personal account couldn't be checked.",
  [ToolAccessReason.ToolMissing]: "This tool couldn't be checked.",
  [ToolAccessReason.ReviewRequired]: 'This tool needs review.',
  [ToolAccessReason.Blocked]: 'This tool is blocked.',
  [ToolAccessReason.NotPublished]: 'This integration is not published.',
  [ToolAccessReason.CatalogueOutdated]: "The tool list couldn't be confirmed as current.",
  [ToolAccessReason.InventoryIncomplete]: "Some access details couldn't be checked.",
};

/** Present the checked permissions, account and reasons for the selected tool. */
@Component({
  selector: 'oc-tool-access-explanation',
  templateUrl: './tool-access-explanation.component.html',
  styleUrl: './tool-access-explanation.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolAccessExplanationComponent implements OnInit, OnDestroy
{
  protected readonly AccessCheck = AccessCheck;
  protected readonly CheckedGrant = CheckedGrant;

  /** Identify the integration whose access the administrator is checking. */
  readonly serverId = input.required<string>();
  protected readonly store = new ToolAccessExplanationStore(this.serverId, scheduleFocus);

  /** Pass this visit’s query parameters to the explanation check. */
  ngOnInit(): void
  {
    this.store.start(globalThis.location.search);
  }

  /** Stop pending explanation reads when this page closes. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Date the displayed explanation using the time supplied by the server. */
  protected checkedTime(): string
  {
    const checkedAt = this.store.explanation()?.checkedAt;
    if (!checkedAt)
      return '';
    const date = new Date(checkedAt);
    const day = date.getUTCDate();
    const month = date.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
    const year = date.getUTCFullYear();
    const time = date.toLocaleTimeString('en-GB', {
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
    });
    return `${day} ${month} ${year}, ${time} UTC`;
  }

  /** Use only the time of day for the shorter status label. */
  protected checkedClock(): string
  {
    const time = this.checkedTime();
    return time.slice(time.indexOf(', ') + 2);
  }

  /** Distinguish a grant from a missing permission or an unknown result. */
  protected grantStatus(grant: MemberGrantStatus): string
  {
    if (grant === CheckedGrant.Allowed)
      return 'Granted';
    if (grant === CheckedGrant.Denied)
      return 'Missing';
    return "Couldn't check";
  }

  /** Match the visible state to the checked permission. */
  protected grantClass(grant: MemberGrantStatus): string
  {
    if (grant === CheckedGrant.Allowed)
      return 'granted';
    if (grant === CheckedGrant.Denied)
      return 'missing';
    return 'unknown';
  }

  /** Identify how the person received access. */
  protected requesterSource(): string
  {
    const reply = this.store.explanation();
    if (!reply || !('sources' in reply))
      return noSource;
    const sources = reply.sources.filter(isRequesterSource);
    const labels = sources.map(sourceLabel);
    return labels.join(', ') || noSource;
  }

  /** Identify the permission granted to the assistant. */
  protected assistantSource(): string
  {
    const reply = this.store.explanation();
    if (!reply || !('sources' in reply))
      return noSource;
    const sources = reply.sources.filter(isAssistantSource);
    const labels = sources.map(sourceLabel);
    return labels.join(', ') || noSource;
  }

  /** Describe the account check only when the server returned it. */
  protected accountStatus(): string
  {
    const reply = this.store.explanation();
    if (!reply || !('profile' in reply))
      return 'Not checked';
    if (reply.profile === ProfileStatus.NotRequired)
      return 'No account needed';
    if (reply.profile === ProfileStatus.Absent)
      return 'Not connected';
    return "Couldn't check";
  }

  /** Explain which account applies to this access check. */
  protected accountSource(): string
  {
    const reply = this.store.explanation();
    if (!reply || !('profile' in reply))
      return noSource;
    if (reply.profile === ProfileStatus.Absent)
      return 'Settings → My tools';
    return noSource;
  }

  /** Explain the next step for an account that still needs attention. */
  protected accountHint(): string
  {
    const reply = this.store.explanation();
    if (reply && 'profile' in reply && reply.profile === ProfileStatus.Absent) {
      if (this.store.requesterName() === unnamedRequester)
        return 'Only this person can connect it';
      return `Only ${this.store.requesterName()} can connect it`;
    }
    return '';
  }

  /** Translate the saved reasons into explanations a person can use. */
  protected reasons(): string[]
  {
    const reply = this.store.explanation();
    if (!reply)
      return [];
    return reply.reasons.map(plainReason);
  }

  /** Show permission details only when the server supplied their sources. */
  protected hasDetail(): boolean
  {
    const reply = this.store.explanation();
    return !!reply && 'sources' in reply;
  }
}

/** Wait for the refusal to replace the explanation before moving focus. */
function scheduleFocus(): void
{
  requestAnimationFrame(focusRefusal);
}

/** Accept a direct or group permission as a source for the person. */
function isRequesterSource(source: MemberAccessSource): boolean
{
  return source.kind === GrantSource.direct || source.kind === GrantSource.group;
}

/** Keep the assistant’s permission separate from the requester’s. */
function isAssistantSource(source: MemberAccessSource): boolean
{
  return source.kind === GrantSource.assistant;
}

/** Use the group name when known and explain a direct grant otherwise. */
function sourceLabel(source: MemberAccessSource): string
{
  if (source.kind === GrantSource.group)
    return `Via ${source.groupName || unnamedGroup}`;
  return 'Direct grant';
}

/** Give an unfamiliar reason a safe explanation. */
function plainReason(reason: string): string
{
  return reasonText[reason] ?? unfamiliarExplanation;
}

/** Move keyboard focus to the refusal when the explanation disappears. */
function focusRefusal(): void
{
  const notice = globalThis.document.getElementById('tool-access-refusal');
  notice?.focus();
}
