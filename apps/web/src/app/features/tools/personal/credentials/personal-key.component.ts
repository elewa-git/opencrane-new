/** @file Connect a tool with a personal key without keeping the key in browser state. */

import { ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild,
  type OnChanges, type OnDestroy, type OnInit, type SimpleChanges } from '@angular/core';
import type { PersonalProfileMetadata } from '@opencrane/protocol/personal-connections';
import {
  ProfileAuthentication, ProfileStatus,
} from '../../../../../../state/tools/personal/my-tools.types';
import { PersonalKeyStore } from '../../../../../../state/tools/personal/credentials/personal-key.store';
import { PersonalOAuthComponent } from '../oauth/personal-oauth.component';

/** Provide the password field and focus controls used during account verification. */
@Component({
  selector: 'oc-personal-key',
  imports: [PersonalOAuthComponent],
  templateUrl: './personal-key.component.html',
  styles: `:host { display: block; margin-block: 1.5rem; }
    form { display: grid; gap: .75rem; max-width: 36rem; }
    input { min-width: 0; width: 100%; box-sizing: border-box; padding: .75rem; }
    button { padding: .65rem 1rem; justify-self: start; }
    a { display: inline-flex; align-items: center; min-height: 44px; margin-bottom: 12px;
      color: var(--oc-accent-dark); font-weight: 600; }
    p { overflow-wrap: anywhere; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalKeyComponent implements OnInit, OnDestroy, OnChanges
{
  protected readonly ProfileAuthentication = ProfileAuthentication;
  protected readonly ProfileStatus = ProfileStatus;

  /** Identify the integration that will check the key. */
  readonly serverId = input.required<string>();
  /** Supply the existing profile when changing a saved key. */
  readonly profile = input<PersonalProfileMetadata | null>(null);
  /** Report the verified profile so the member can choose it explicitly. */
  readonly profileSaved = output<PersonalProfileMetadata>();
  /** Tell the surrounding list when account selection succeeds. */
  readonly changed = output();
  private readonly keyInput = viewChild<ElementRef<HTMLInputElement>>('keyInput');
  private readonly status = viewChild<ElementRef<HTMLParagraphElement>>('status');
  private readonly controls = {
    readInput: this.readInput.bind(this),
    clearInput: this.clearInput.bind(this),
    focusInput: this.focusInput.bind(this),
    focusStatus: this.focusStatus.bind(this),
    profileSaved: this.profileSaved.emit.bind(this.profileSaved),
    changed: this.changed.emit.bind(this.changed),
  };
  protected readonly store = new PersonalKeyStore(this.serverId, this.profile, this.controls);

  /** Read the saved change once the server input is available. */
  ngOnInit(): void
  {
    this.store.start();
  }

  /** Keep the initial request separate from later switches between servers. */
  ngOnChanges(changes: SimpleChanges<PersonalKeyComponent>): void
  {
    const serverChange = changes['serverId'];
    if (!serverChange || serverChange.firstChange) {
      return;
    }
    this.store.serverChanged();
  }

  /** Clear the input and cancel requests when the form closes. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Submit the key without letting the browser navigate away from the form. */
  protected async save(event: Event): Promise<void>
  {
    event.preventDefault();
    await this.store.save();
  }

  /** Leave the key out of signals and browser storage. */
  private readInput(): string
  {
    const field = this.keyInput();
    if (!field)
      return '';
    return field.nativeElement.value;
  }

  /** Keep the key out of the page after submission or loss of access. */
  private clearInput(): void
  {
    const input = this.keyInput();
    if (input)
      input.nativeElement.value = '';
  }

  /** Wait for the password field to appear before moving focus. */
  private focusInput(): void
  {
    requestAnimationFrame(this.focusKey.bind(this));
  }

  /** Ignore a field that disappeared while waiting for the next frame. */
  private focusKey(): void
  {
    const field = this.keyInput()?.nativeElement;
    field?.focus();
  }

  /** Read out the verification result before the person chooses the account. */
  private focusStatus(): void
  {
    const status = this.status()?.nativeElement;
    status?.focus();
  }
}
