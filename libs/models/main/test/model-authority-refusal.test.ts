import { expect, it } from 'vitest';
import { requirePermissions } from '@opencrane/authz/checks/authority';
import { decisionRefusalBody, privateDecisionReason } from '../src/admission/decision-refusal.ts';

interface PermissionCase {
  label: string;
  resourceType: string;
  deniedIndex?: number;
  unavailableIndex?: number;
  reason: string;
}
const permissionCases: PermissionCase[] = [
  { label: 'member model grant removed', resourceType: 'model', deniedIndex: 3,
    reason: 'model_access_refused' },
  { label: 'assistant model grant removed', resourceType: 'model', deniedIndex: 4,
    reason: 'model_access_refused' },
  { label: 'membership removed', resourceType: 'model', deniedIndex: 0,
    reason: 'current_authority_refused' },
  { label: 'assistant access removed', resourceType: 'model', deniedIndex: 1,
    reason: 'current_authority_refused' },
  { label: 'conversation access removed', resourceType: 'model', deniedIndex: 2,
    reason: 'current_authority_refused' },
  { label: 'tool grant removed', resourceType: 'mcp_server', deniedIndex: 3,
    reason: 'current_authority_refused' },
  { label: 'model permission unavailable', resourceType: 'model', unavailableIndex: 3,
    reason: 'iam_unavailable' },
  { label: 'confirmed refusal beside unavailable check', resourceType: 'model',
    deniedIndex: 3, unavailableIndex: 4, reason: 'model_access_refused' },
];

/** Return the actual denial so callers can check its public reply and private reason. */
function permissionRefusal(permissions: Parameters<typeof requirePermissions>[0], resourceType: string)
{
  try
  {
    requirePermissions(permissions, resourceType);
  }
  catch (error)
  {
    if (error instanceof Error)
      return error;
    throw error;
  }
  throw new Error('Expected a permission refusal');
}

function distinguishesModelAccess(testCase: PermissionCase)
{
  const permissions: { status: 'ok' | 'unavailable'; allowed: boolean }[] = [];
  for (let index = 0; index < 5; index++) {
    const unavailable = index === testCase.unavailableIndex;
    const denied = index === testCase.deniedIndex;
    permissions.push({ status: unavailable ? 'unavailable' : 'ok', allowed: !denied });
  }
  const refusal = permissionRefusal(permissions, testCase.resourceType);
  expect(refusal).toBeInstanceOf(Error);
  expect(privateDecisionReason(refusal)).toBe(testCase.reason);
}
it.each(permissionCases)('distinguishes $label without changing refusal precedence',
  distinguishesModelAccess);

interface CombinedDenialCase {
  label: string;
  generalIndex: number;
  generalStatus: 'denied' | 'unavailable';
  modelIndex: number;
}

const combinedDenialCases: CombinedDenialCase[] = [];
const generalLabels = ['membership', 'assistant access', 'conversation access'];
const generalStatuses = ['denied', 'unavailable'] as const;
for (const [generalIndex, label] of generalLabels.entries()) {
  for (const generalStatus of generalStatuses) {
    for (const modelIndex of [3, 4]) {
      combinedDenialCases.push({
        label: `${label} ${generalStatus} beside model denial at ${modelIndex}`,
        generalIndex,
        generalStatus,
        modelIndex,
      });
    }
  }
}

function keepsModelDenialPrivate(testCase: CombinedDenialCase)
{
  const permissions: { status: 'ok' | 'unavailable'; allowed: boolean }[] = [];
  for (let index = 0; index < 5; index++) {
    const permission = { status: 'ok' as const, allowed: true };
    permissions.push(permission);
  }
  permissions[testCase.generalIndex] = {
    status: testCase.generalStatus === 'unavailable' ? 'unavailable' : 'ok',
    allowed: false,
  };
  permissions[testCase.modelIndex] = { status: 'ok', allowed: false };
  const refusal = permissionRefusal(permissions, 'model');
  expect(refusal).toBeInstanceOf(Error);
  const body = decisionRefusalBody(refusal, 'request');
  expect.soft(body).toEqual({
    requestId: 'request',
    error: 'Request refused or decision service unavailable',
  });
  expect.soft(privateDecisionReason(refusal)).toBe('current_authority_refused');
}

it.each(combinedDenialCases)('keeps model access private when $label', keepsModelDenialPrivate);
