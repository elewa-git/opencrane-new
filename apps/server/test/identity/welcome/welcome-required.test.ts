import { expect, expectTypeOf, it } from 'vitest';
import {
  WelcomeRequired,
} from '@opencrane/agents-personal-onboarding-welcome/welcome-required';
import type { WelcomeRefusalReason } from '@opencrane/protocol-agents-welcome/types';

function carriesNamedReason()
{
  const refusal = new WelcomeRequired();
  const receivedType = expectTypeOf(refusal.reason);
  receivedType.toEqualTypeOf<WelcomeRefusalReason>();
  const contractType = expectTypeOf<WelcomeRefusalReason>();
  contractType.toEqualTypeOf<'welcome_required'>();
  const receivedReason = expect(refusal.reason);
  receivedReason.toBe('welcome_required');
}

it('carries the named welcome refusal reason', carriesNamedReason);
