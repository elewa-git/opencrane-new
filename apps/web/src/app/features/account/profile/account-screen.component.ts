/** @file Show the signed-in member their profile, membership and spending. */

import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, inject, viewChild,
  type OnDestroy,
} from '@angular/core';
import type { AccountResponse } from '@opencrane/protocol-people-members/types';
import {
  AccountNotice, AccountStage, Assignment, MembershipSource, NextStep,
} from '../../../../../state/account/account.types';
import { AccountStore } from '../../../../../state/account/account.store';
import { organisationName } from '../../../core/organisation-name';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { AccountBudgetComponent } from '../elements/budget/account-budget.component';
import { ChatGptConnectionComponent } from '../elements/connection/chatgpt-connection.component';
import { workspaceLink } from '../../../../../state/navigation/personal-pages';

const roleLabels = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
} satisfies Record<AccountResponse['role'], string>;

/** Use a neutral label when a sign-in claim or the configured organisation name is absent. */
function displayValue(value: string | null): string
{
  const supplied = value?.trim();
  if (supplied)
    return supplied;
  return 'Not provided';
}

/** Ask for a fresh account check when this page returns to view. */
@Component({
  selector: 'oc-account-screen',
  imports: [SharedStateComponent, AccountBudgetComponent, ChatGptConnectionComponent],
  templateUrl: './account-screen.component.html',
  styleUrl: './account-screen.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:visibilitychange)': 'store.updatePageVisibility()',
    '(window:pagehide)': 'store.updatePageVisibility($event)',
    '(window:pageshow)': 'store.updatePageVisibility($event)',
  },
})
export class AccountScreenComponent implements OnDestroy
{
  private readonly heading = viewChild<ElementRef<HTMLHeadingElement>>('accountHeading');
  private readonly changeDetector = inject(ChangeDetectorRef);
  protected readonly store = new AccountStore(
    this.changeDetector.detectChanges.bind(this.changeDetector),
  );
  /** Use the notices shared with the member’s budget card. */
  protected readonly notices = AccountNotice;
  protected readonly stages = AccountStage;
  protected readonly assignment = Assignment;
  protected readonly membershipSource = MembershipSource;
  protected readonly nextStep = NextStep;
  protected readonly orgName = displayValue(organisationName());
  protected readonly roleLabels = roleLabels;
  protected readonly displayValue = displayValue;
  protected readonly workspace = workspaceLink();

  /** Cancel account work when the page leaves the browser. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Return focus to the page title after the retry button leaves the view. */
  protected readonly returnFocus = this.focusHeading.bind(this);

  /** Focus the heading the browser can reach even when the details are hidden. */
  private focusHeading(): void
  {
    const heading = this.heading();
    heading?.nativeElement.focus();
  }
}
