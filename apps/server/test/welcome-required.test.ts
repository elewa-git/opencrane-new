import { expect, expectTypeOf, it } from 'vitest';
import {
  WelcomeRequired,
  type WelcomeRefusalReason,
} from '@opencrane/agents-personal-onboarding/welcome/welcome-required';

function carriesNamedReason() {
  const refusal = new WelcomeRequired();
  expectTypeOf(refusal.reason).toEqualTypeOf<WelcomeRefusalReason>();
  expectTypeOf<WelcomeRefusalReason>().toEqualTypeOf<'welcome_required'>();
  expect(refusal.reason).toBe('welcome_required');
}

it('carries the named welcome refusal reason', carriesNamedReason);
