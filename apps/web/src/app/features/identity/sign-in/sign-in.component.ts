/** @file Show the current sign-in result without echoing untrusted account details. */

import {
  ChangeDetectionStrategy, Component, ElementRef, inject, viewChild,
  type AfterViewInit, type OnDestroy,
} from '@angular/core';
import { NAVIGATE } from '../../../core/navigate';
import { organisationName } from '../../../core/organisation-name';
import { SignOutComponent } from '../elements/sign-out.component';
import { SignInPath } from '../../../../../state/identity/sign-in/sign-in.types';
import { SignInStore } from '../../../../../state/identity/sign-in/sign-in.store';
import { DogEar, PaperSurface } from '../../../elements/appearance/paper';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';

/** The browser receives a reason code. Only show wording supplied by the application. */
const SignInRejection = {
  /** The account belongs to another organisation. */
  Organisation: 'organisation',
  /** The company identity provider could not confirm sign-in. */
  Unavailable: 'unavailable',
} as const;

const REJECTION_COPY = {
  unavailable: {
    message: 'We could not reach your identity provider',
    detail: 'No workspace session was created. Please try again. Nothing was created.',
  },
  rejected: {
    message: 'Your sign-in could not be completed',
    detail: 'The attempt may have expired or been refused. Please start again. Nothing was created.',
  },
} as const;

/** Offer sign-in or retry after the browser checks the current session. */
@Component({
  selector: 'oc-sign-in',
  imports: [SharedStateComponent, PaperSurface, DogEar, SignOutComponent],
  templateUrl: './sign-in.component.html',
  styleUrl: './sign-in.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignInComponent implements AfterViewInit, OnDestroy
{
  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');
  private readonly ssoButton = viewChild<ElementRef<HTMLButtonElement>>('ssoButton');
  private readonly heading = viewChild<ElementRef<HTMLHeadingElement>>('heading');

  protected readonly organisation = organisationName() || 'this organisation';
  protected readonly invited = Boolean(
    new URLSearchParams(globalThis.location.search).get('invitation'),
  );
  protected readonly handoff = globalThis.location.pathname === SignInPath.Handoff;
  protected readonly rejected = globalThis.location.pathname === SignInPath.Rejected;
  protected readonly rejection = this.rejectionCopy();
  protected readonly store = new SignInStore(inject(NAVIGATE), this.focusSignIn.bind(this));

  /** Focus the right control before waiting for sign-in or checking the session. */
  ngAfterViewInit(): void
  {
    if (this.handoff) {
      this.cancelButton()?.nativeElement.focus();
      this.store.startHandoff();
      return;
    }
    if (this.rejected) {
      this.heading()?.nativeElement.focus();
      return;
    }
    void this.store.checkSession();
  }

  /** Prevent a late reply or timer from navigating after the card closes. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Return keyboard focus to the sign-in button after a signed-out reply. */
  private focusSignIn(): void
  {
    this.ssoButton()?.nativeElement.focus();
  }

  /** Choose fixed wording so the card never echoes an untrusted rejection reason. */
  private rejectionCopy(): { message: string; detail: string }
  {
    const reason = new URLSearchParams(globalThis.location.search).get('reason');
    const copy = {
      organisation: {
        message: `Your account isn't part of ${this.organisation}`,
        detail: 'This account has no access here. Ask an admin for help. Nothing was created.',
      },
      unavailable: REJECTION_COPY.unavailable,
      rejected: REJECTION_COPY.rejected,
    };
    if (reason === SignInRejection.Organisation || reason === SignInRejection.Unavailable)
      return copy[reason];
    return copy.rejected;
  }
}
