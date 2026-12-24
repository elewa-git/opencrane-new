/** @file Keep name and pronoun edits safe from a late account suggestion. */
import { signal } from '@angular/core';
import { savedName } from '@opencrane/protocol-agents-survey';
import type { NameAnswers } from '@opencrane/protocol-agents-survey/types';
import { SurveyStep } from '@opencrane/protocol-agents-survey/choices';
import type { Progress } from '@opencrane/protocol-agents-onboarding/progress';

import { emptyDraft } from '../../onboarding.types';

const maximumNameLength = 200;
const maximumPronounLength = 100;

/** Reject ASCII control characters in either single-line answer. */
function hasForbiddenControl(value: string): boolean
{
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 32 || code === 127)
      return true;
  }
  return false;
}

/** Track the first survey answer and check it before submission. */
export class SurveyNameStore
{
  private readonly nameValue = signal('');
  private readonly pronounsValue = signal('');
  private readonly nameErrorValue = signal('');
  private readonly pronounsErrorValue = signal('');

  /** Use the typed name in preference to the account suggestion. */
  readonly name = this.nameValue.asReadonly();
  /** Hold optional pronouns until the answer is submitted. */
  readonly pronouns = this.pronounsValue.asReadonly();
  /** Explain why the preferred name cannot be saved. */
  readonly nameError = this.nameErrorValue.asReadonly();
  /** Explain why the optional pronouns need changing. */
  readonly pronounsError = this.pronounsErrorValue.asReadonly();

  private edited = false;

  /** Fill both name fields only from a valid first answer. */
  restore(answer: Progress['survey']['steps'][number]['answers'] | undefined): void
  {
    const saved = savedName.safeParse(answer);
    if (!saved.success)
      return;
    this.nameValue.set(saved.data.preferredName);
    this.pronounsValue.set(saved.data.pronouns ?? emptyDraft);
  }

  /** Keep typed edits when the account name arrives late. */
  prefill(value: string): void
  {
    if (!this.edited)
      this.nameValue.set(value.trim());
  }

  /** Forget the name, pronouns and edits when access changes. */
  clear(): void
  {
    this.nameValue.set('');
    this.pronounsValue.set('');
    this.nameErrorValue.set('');
    this.pronounsErrorValue.set('');
    this.edited = false;
  }

  /** Clear validation messages while retaining the draft. */
  resetErrors(): void
  {
    this.nameErrorValue.set('');
    this.pronounsErrorValue.set('');
  }

  /** Remember a manual edit so a delayed account lookup cannot overwrite it. */
  changeName(value: string): void
  {
    this.edited = true;
    this.nameValue.set(value);
    this.nameErrorValue.set('');
  }

  /** Keep the edited pronouns and clear their previous error. */
  changePronouns(value: string): void
  {
    this.pronounsValue.set(value);
    this.pronounsErrorValue.set('');
  }

  /** Remove the optional answer and its validation message. */
  skipPronouns(): void
  {
    this.pronounsValue.set('');
    this.pronounsErrorValue.set('');
  }

  /** Validate both fields and represent omitted pronouns as a missing value. */
  checkedAnswers(): NameAnswers | null
  {
    const typedName = this.name();
    const typedPronouns = this.pronouns();
    const preferredName = typedName.trim();
    const pronouns = typedPronouns.trim();
    this.resetErrors();
    if (!preferredName || preferredName.length > maximumNameLength || hasForbiddenControl(preferredName)) {
      this.nameErrorValue.set('Enter a name of up to 200 characters without control characters.');
    }
    if (pronouns.length > maximumPronounLength || hasForbiddenControl(pronouns)) {
      this.pronounsErrorValue.set('Use up to 100 characters without control characters.');
    }
    if (this.nameError() || this.pronounsError())
      return null;
    return { step: SurveyStep.Name, preferredName, pronouns: pronouns || null };
  }
}
