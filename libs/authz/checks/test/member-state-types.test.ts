import { expect, test } from 'vitest';
import { isAuthorityChanged, outputReportTypes } from '../src/access-changes.logic.ts';
import { authorityDeadline } from '../src/authority-deadline.logic.ts';
import { memberStateTypes } from '../src/member-state-types.ts';

function preservesMembershipChanges() {
  expect(memberStateTypes).toEqual([
    'member.joined',
    'silo.owner_bootstrapped',
    'member.role_changed',
    'member.removed',
    'member.ownership_confirmed',
  ]);
}

test('includes ownership confirmation when checking a member’s access', preservesMembershipChanges);

function distinguishesAccessFailures()
{
  const changed = new Error('Authority changed');
  const expired = new Error('Authority snapshot expired');
  const changedAccess = isAuthorityChanged(changed);
  const expiredAccess = isAuthorityChanged(expired);
  const textOnly = isAuthorityChanged('Authority changed');
  expect(changedAccess).toBe(true);
  expect(expiredAccess).toBe(false);
  expect(textOnly).toBe(false);
}

test('distinguishes a change of authority from an expired check', distinguishesAccessFailures);

function preservesOutputReports()
{
  expect(outputReportTypes).toEqual([
    'agent.command_ran', 'agent.file_changed', 'agent.reasoning_summarised', 'agent.message_delta',
    'agent.message_completed', 'agent.output_lost', 'agent.tool_call_started',
    'agent.tool_call_finished', 'agent.native_consent_refused', 'agent.native_request_refused',
  ]);
}

test('accepts the same output reports during an access check', preservesOutputReports);

function limitsChatAccessChecks()
{
  const started = 500;
  const ordinary = authorityDeadline(started);
  const earlier = authorityDeadline(started, 850);
  const later = authorityDeadline(started, 5000);
  expect(ordinary).toBe(2500);
  expect(earlier).toBe(850);
  expect(later).toBe(2500);
}

test('keeps chat access checks within two seconds and any earlier deadline', limitsChatAccessChecks);
