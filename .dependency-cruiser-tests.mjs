/** @file Check which app tests may use restricted operations and other apps' fixtures. */

import production from './.dependency-cruiser.cjs';

const { options } = production;

/** Apply the same restrictions on sensitive operations to separate app test folders. */
function _checksRestrictedOperations(rule)
{
  return rule.name === 'private-chat-fixture-only-in-plan-tests' ||
    rule.name === 'gateway-delivery-only-in-its-tests' ||
    rule.name === 'authz-backfill-only-in-replay-and-tests' ||
    rule.name === 'storage-lease-only-in-client-readiness-and-pilot-storage' ||
    rule.name === 'handler-attempt-only-in-queue-and-test' ||
    rule.name === 'handler-job-key-only-in-queue-and-test' ||
    rule.name === 'handler-scan-only-in-upgrade-and-tests' ||
    rule.name === 'audit-events-only-in-registry' ||
    rule.name === 'bridge-events-only-in-registry' ||
    rule.name === 'mcp-events-only-in-registry' ||
    rule.name === 'routine-events-only-in-registry' ||
    rule.name === 'mcp-sender-only-in-gateway-and-launchers' ||
    rule.name === 'credential-delivery-only-in-mcp-sender' ||
    rule.name === 'credential-broker-only-in-delivery-and-tests' ||
    rule.name === 'credential-release-only-in-broker-and-tests' ||
    rule.name === 'routine-release-only-in-credential-release' ||
    rule.name === 'image-part-client-only-in-walk' ||
    rule.name === 'image-walk-only-in-worker-and-proof' ||
    rule.name === 'hosted-image-scan-only-in-worker-and-writer' ||
    rule.name === 'hosted-image-writer-only-in-scanner' ||
    rule.name === 'oauth-steps-only-in-tool-accounts' ||
    rule.name === 'oauth-start-only-in-accounts-and-consent' ||
    rule.name === 'oauth-exchange-only-in-accounts-and-provider' ||
    rule.name === 'oauth-attempt-only-in-accounts-and-custody' ||
    rule.name === 'account-hint-only-in-needs-and-proof' ||
    rule.name === 'company-oauth-only-in-custody-tests' ||
    rule.name === 'provider-revocation-only-in-custody-tests' ||
    rule.name === 'account-maintenance-only-in-cleanup-and-proof' ||
    rule.name === 'approval-requests-only-in-chat-route' ||
    rule.name === 'tool-grant-handler-only-in-settings-and-fixture' ||
    rule.name === 'destinations-only-in-settings-route-and-test' ||
    rule.name === 'destination-types-only-in-settings' ||
    rule.name === 'pause-writes-only-in-control-and-deadline' ||
    rule.name === 'pause-observations-only-in-bridge' ||
    rule.name === 'pause-deadline-only-in-pausing' ||
    rule.name === 'child-publication-only-in-checked-route' ||
    rule.name === 'history-rows-only-in-checked-route' ||
    rule.name === 'personal-models-only-in-setup-and-plan-check' ||
    rule.name === 'plan-access-only-in-chat-route' ||
    rule.name === 'bridge-input-only-in-message-delivery' ||
    rule.name === 'initial-reply-only-in-turn-credentials' ||
    rule.name === 'closure-history-only-in-closed-chat-recovery' ||
    rule.name === 'tool-explanation-only-in-checked-route' ||
    rule.name === 'personal-tool-choices-only-in-route-and-tests';
}

const restrictedOperations = production.forbidden.filter(_checksRestrictedOperations);

const ownOpsFiles = '^apps/ops/';

/** Limit each shared fixture to the Server tests that use that particular helper. */
function _opsRoutineFixture(name, callers)
{
  return {
    name: 'ops-routine-' + name + '-only-in-existing-tests',
    severity: 'error',
    from: { path: '^apps/', pathNot: [ownOpsFiles, ...callers] },
    to: { path: '^apps/ops/test/support/routine-' + name + '\\.ts$' },
  };
}

const opsRoutineFixtures = [
  _opsRoutineFixture('clock', [
    '^apps/server/test/routines/session/routine-root\\.test\\.ts$',
    '^apps/server/test/support/memory/delivery/polling/installation\\.ts$',
    '^apps/server/test/routines/composition/routine-composition\\.test\\.ts$',
    '^apps/server/test/routines/sender/routine-sender\\.test\\.ts$',
  ]),
  _opsRoutineFixture('claim', [
    '^apps/server/test/routines/session/routine-session\\.test\\.ts$',
  ]),
  _opsRoutineFixture('handoff', [
    '^apps/server/test/routines/handoff/routine-handoff\\.test\\.ts$',
    '^apps/server/test/support/routines/delivery/routine-dispatch-observation\\.ts$',
  ]),
];

/** Keep the list of exceptions identical to the helper rules above. */
function _fixturePath(rule)
{
  return rule.to.path;
}

const privateOpsTests = {
  name: 'apps-do-not-import-ops-tests',
  severity: 'error',
  from: { path: '^apps/', pathNot: ownOpsFiles },
  to: { path: '^apps/ops/test/', pathNot: opsRoutineFixtures.map(_fixturePath) },
};

export default {
  forbidden: [{
    name: 'tests-do-not-import-other-app-source',
    severity: 'error',
    from: { path: '^apps/([^/]+)/(test/|.*\\.(test|spec)\\.ts$)' },
    to: { path: '^apps/[^/]+/(src|state)/', pathNot: '^apps/$1/(src|state)/' },
  }, privateOpsTests, ...opsRoutineFixtures, ...restrictedOperations],
  options,
};
