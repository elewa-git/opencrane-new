import { signal } from '@angular/core';
import { progressSchema, type Progress } from '@opencrane/protocol';

type ProgressRead =
  | { kind: 'ready'; progress: Progress }
  | { kind: 'refused'; status: number }
  | { kind: 'cancelled' };

export class OnboardingProgressStore {
  private readonly saved = signal<Progress | null>(null);
  readonly progress = this.saved.asReadonly();

  /** Publish checked progress only while the requesting screen still has access. */
  async refresh(signal: AbortSignal): Promise<ProgressRead> {
    const response = await fetch('/api/onboarding', { cache: 'no-store', signal });
    if (signal.aborted) return { kind: 'cancelled' };
    if (!response.ok) return { kind: 'refused', status: response.status };
    const progress = progressSchema.parse(await response.json());
    if (signal.aborted) return { kind: 'cancelled' };
    this.saved.set(progress);
    return { kind: 'ready', progress };
  }

  /** Remove confirmed answers when the screen loses access. */
  clear(): void {
    this.saved.set(null);
  }
}
