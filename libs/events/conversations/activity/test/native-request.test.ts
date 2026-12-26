/** @file Pin the native request refusals that a Computer may save for replay. */

import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { it } from 'vitest';
import { NativeRequestKind, NativeRequestOutcome } from '@opencrane/events-conversations-reports/native';
import { agentNativeRequestRefusedDataSchema } from '../src/native-request.ts';

const kinds = ['shell', 'file_change', 'permissions', 'user_input', 'other'];
const outcomes = ['declined', 'unsupported'];
const InvalidRefusal = {
  Allowed: 'allowed',
  Unrecognised: 'new_kind',
} as const;
const refusal = {
  conversationId: 'chat', turnId: 'turn', nativeRequestId: 'request',
  requestKind: kinds[0], outcome: outcomes[0],
};

function allStoredChoices()
{
  deepStrictEqual(Object.values(NativeRequestKind), kinds);
  deepStrictEqual(Object.values(NativeRequestOutcome), outcomes);
  for (const requestKind of kinds) {
    for (const outcome of outcomes) {
      const stored = { ...refusal, requestKind, outcome };
      const checked = agentNativeRequestRefusedDataSchema.parse(stored);
      deepStrictEqual(checked, stored);
    }
  }
}

function refusesInvalidFields()
{
  const invalid = [
    { ...refusal, outcome: InvalidRefusal.Allowed },
    { ...refusal, requestKind: InvalidRefusal.Unrecognised },
    { ...refusal, requestKind: [kinds[0]] },
    { ...refusal, text: 'private request content' },
  ];
  for (const example of invalid) {
    const result = agentNativeRequestRefusedDataSchema.safeParse(example);
    strictEqual(result.success, false);
  }
}

it('keeps the kind and outcome of each native refusal on replay', allStoredChoices);
it('rejects unsupported fields and cannot record a refusal as permission', refusesInvalidFields);
