/** @file Read the saved setup progress required by one welcome screen. */
import { signal } from '@angular/core';
import type { ZodType } from 'zod';
import { OnboardingRoute } from '@opencrane/protocol-agents-onboarding/routes';
import { ProgressKind, type ProgressRead } from './onboarding-progress.types';

/** Validate progress for the current visit before making it visible to the form. */
export class OnboardingProgressStore<Progress>
{
  private readonly schema: ZodType<Progress>;
  private readonly saved = signal<Progress | null>(null);
  /** Expose the last checked result until the visit clears it. */
  readonly progress = this.saved.asReadonly();

  /** Each screen checks only the progress fields it needs for its next decision. */
  constructor(schema: ZodType<Progress>)
  {
    this.schema = schema;
  }

  /** Publish checked progress only while the requesting screen still has access. */
  async refresh(signal: AbortSignal): Promise<ProgressRead<Progress>>
  {
    const response = await fetch(OnboardingRoute.Progress, { cache: 'no-store', signal });
    // Persona review must still clear private words on a late access refusal.
    if (!response.ok)
      return { kind: ProgressKind.Refused, status: response.status };
    if (signal.aborted)
      return { kind: ProgressKind.Cancelled };
    const progress = this.schema.parse(await response.json());
    if (signal.aborted)
      return { kind: ProgressKind.Cancelled };
    this.saved.set(progress);
    return { kind: ProgressKind.Ready, progress };
  }

  /** Remove confirmed answers when the screen loses access. */
  clear(): void
  {
    this.saved.set(null);
  }
}
