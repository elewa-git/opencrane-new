/** @file Enforce which apps and libraries can import each service, package and protected operation. */

const { existsSync, readdirSync, readFileSync } = process.getBuiltinModule('node:fs');

// Keep the order in docs/architecture/dependencies.md. Each library may use earlier ones.
const libraries = [
  'secrets/certificates',
  'events', 'conversations/turns', 'observability', 'protocol', 'event-store', 'auth',
  'projections', 'handlers', 'authz', 'routines/company-approval',
  'isolation', 'people', 'secrets',
  'memory/recorded-facts', 'memory/tools', 'memory/operations', 'memory/main',
  'tools/credentials/profiles', 'tools/credentials/consent', 'tools/credentials/oauth',
  'tools/credentials/history', 'tools/review', 'tools/credentials/registration',
  'tools/credentials/selection', 'tools/credentials/personal-preparation',
  'tools/credentials/bearer', 'tools/credentials/company', 'tools/credentials/choice',
  'tools/credentials/routine-release', 'tools/credentials/release',
  'tools/catalogue-authority', 'tools/gateway/publication', 'tools/mcp/policy',
  'tools/approval-record', 'tools/approval-withdrawal',
  'tools/dispatch', 'tools/local', 'tools/remote',
  'models/pricing', 'models/decision-request', 'models/decision-audit',
  'models/decisions/commands', 'models/decisions/conversation', 'models/providers/registry',
  'budgets/reservations', 'budgets/replay', 'models/providers/turns', 'budgets',
  'tools/mcp/dispatch', 'tools/credentials/broker',
  'tools/personal-permissions', 'tools/approval-decisions', 'models', 'tools/mcp/sender',
  'conversations', 'tools/discovery', 'agents', 'computers', 'files', 'tools', 'admin',
  'memory', 'routines',
];

const ignoredDirectories = new Set([
  'src', 'test', 'node_modules', 'dist', 'out-tsc', 'coverage', '.angular',
]);

/** A domain can still be one flat package until its workspaces move together. */
function workspaceRoots(path, depth) {
  const roots = [];
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.isDirectory() && !ignoredDirectories.has(entry.name)) {
      roots.push(...workspaceRoots(path + '/' + entry.name, depth + 1));
    }
  }
  if (depth === 0 && roots.length && existsSync(path + '/src')) {
    throw new Error(`Move ${path}/src into its own workspace alongside the other packages.`);
  }
  if (existsSync(path + '/package.json')) {
    roots.push(path);
  } else if (existsSync(path + '/src')) {
    throw new Error(`Missing ${path}/package.json for ${path}/src.`);
  }
  return roots;
}

const workspaces = [];
for (const entry of readdirSync('libs', { withFileTypes: true })) {
  if (!entry.isDirectory()) {
    continue;
  }
  if (!libraries.includes(entry.name)) {
    throw new Error(`Add ${entry.name} to the library order before importing it.`);
  }
  workspaces.push(...workspaceRoots('libs/' + entry.name, 0));
}

/** Package paths and export targets must match literally, including file extensions. */
function literal(path) {
  return path.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** Allow test fixtures to exercise other layers without changing the production order. */
function libraryOrderRule(name, index) {
  const allowed = libraries.slice(0, index + 1);
  const roots = ['libs/' + name];
  for (const root of workspaces) {
    if (root.startsWith('libs/' + name + '/')) {
      roots.push(literal(root));
    }
  }
  return {
    name: `library-order-${name.replaceAll('/', '-')}`,
    severity: 'error',
    from: { path: `^(${roots.join('|')})/src/` },
    to: { path: '^libs/', pathNot: `^libs/(${allowed.join('|')})/` },
  };
}

// Keep existing restrictions on these named exports even when a package moves to main.
const restrictedExports = new Set([
  'libs/models/src/image-admission-writer.ts',
  'libs/models/test/support/private-chat.ts',
  'libs/models/test/gateway-delivery-fixture.ts',
]);

/** Only explicit exports can be used across package boundaries. */
function entrypoints(root) {
  const manifest = JSON.parse(readFileSync(root + '/package.json', 'utf8'));
  const entries = [];
  for (const target of Object.values(manifest.exports)) {
    if (typeof target !== 'string' || !target.startsWith('./') || target.includes('*')) {
      throw new Error(`List exact public files in ${root}/package.json.`);
    }
    const file = target.slice(2);
    if (!restrictedExports.has(root.replace(/^(libs\/[^/]+)\/main$/u, '$1') + '/' + file)) {
      entries.push(literal(file));
    }
  }
  return `^${literal(root)}/(${entries.join('|')})$`;
}

/** Do not treat a package's nested neighbours as its own files. */
function libraryEntrypointRule(root) {
  const children = [];
  for (const other of workspaces) {
    if (other.startsWith(root + '/')) {
      children.push(literal(other.slice(root.length + 1)));
    }
  }
  const excludeChildren = children.length ? `(?!(${children.join('|')})/)` : '';
  const path = `^${literal(root)}/${excludeChildren}`;
  const name = root.replace(/^(libs\/[^/]+)\/main$/u, '$1').replaceAll('/', '-');
  return {
    name: `public-entry-only-${name}`,
    severity: 'error',
    from: { pathNot: path },
    to: { path, pathNot: entrypoints(root) },
  };
}

const angularSpecPath = '^apps/web/(src|state)/.*\\.(spec|test)\\.ts$';
const libraryPackages = workspaces.map(literal);
const librarySource = `^(${libraryPackages.join('|')})/src$`;
const productRoot = `^(apps/[^/]+|${libraryPackages.join('|')})`;
const adapterSource = '/src/|^apps/web/state/';
const productSource = productRoot + '/src/|^apps/web/state/';
const runner = '^libs/isolation/protection/src/runner-protection\\.ts$';
const toolDelivery = '^libs/tools/((mcp/sender|credentials/broker)/' +
  '|local/src/forward\\.ts$|remote/src/exchange\\.ts$)';

/** Restrict a published path even when another module in the same package tries to import it. */
function _restrictedEntry(name, target, importers)
{
  const allowed = importers.map(literal);
  return {
    name,
    severity: 'error',
    from: { pathNot: '^(' + allowed.join('|') + ')$' },
    to: { path: '^' + literal(target) + '$' },
  };
}

// Keep private conversation setup in the personal plan fixture.
const privateChatFixture = _restrictedEntry('private-chat-fixture-only-in-plan-tests',
  'tests/fixtures/models-requests/test/private-chat.ts', [
    'apps/server/test/support/models/private-plan-chats.ts',
  ]);

// Keep the test Gateway's credentials inside the suites that exercise its delivery.
const gatewayDeliveryFixture = _restrictedEntry('gateway-delivery-only-in-its-tests',
  'tests/fixtures/models-gateway/test/gateway-delivery-fixture.ts', [
    'apps/ops/test/workers/dispatch/worker-gateway.test.ts',
    'apps/server/test/support/connections/personal-key.ts',
    'tests/integration/models/delivery/test/gateway-delivery.test.ts',
    'tests/integration/models/delivery/test/gateway-reload.test.ts',
    'tests/integration/models/delivery/test/ports.test.ts',
  ]);

// Only permission replay and its tests may look behind the current access record.
const accessBackfill = _restrictedEntry('authz-backfill-only-in-replay-and-tests',
  'libs/authz/backfill/src/backfill.ts', [
    'libs/authz/main/src/members.ts',
    'libs/authz/backfill/test/backfill.test.ts',
    'tests/integration/authz/routines/test/routine-guards.test.ts',
  ]);

// Keep the queue and upgrade checks private to their implementations and integration tests.
const handlerAttempt = _restrictedEntry('handler-attempt-only-in-queue-and-test',
  'libs/handlers/queue/src/attempt.ts', [
    'libs/handlers/queue/src/queue.ts',
    'tests/integration/handlers/queue/test/gateway-attempt.test.ts',
  ]);
const handlerJobKey = _restrictedEntry('handler-job-key-only-in-queue-and-test',
  'libs/handlers/queue/src/job-key.ts', [
    'libs/handlers/queue/src/queue.ts',
    'tests/integration/handlers/dispatch/test/conversation-jobs.test.ts',
  ]);
const handlerUpgradeScan = _restrictedEntry('handler-scan-only-in-upgrade-and-tests',
  'libs/handlers/dispatcher/src/upgrade-scan.ts', [
    'libs/handlers/dispatcher/src/upgrade.ts',
    'libs/handlers/dispatcher/test/upgrade-sessions.test.ts',
    'tests/integration/handlers/dispatch/test/upgrade.test.ts',
  ]);

// Only the event registry may combine these lists of event definitions.
const registry = 'libs/events/main/src/registry.ts';
const auditEvents = _restrictedEntry('audit-events-only-in-registry',
  'libs/events/audit/src/audit-events.ts', [registry]);
const bridgeEvents = _restrictedEntry('bridge-events-only-in-registry',
  'libs/events/computers/bridge/src/bridge-events.ts', [registry]);
const mcpEvents = _restrictedEntry('mcp-events-only-in-registry',
  'libs/events/tools/records/src/mcp-events.ts', [registry]);
const routineEvents = _restrictedEntry('routine-events-only-in-registry',
  'libs/events/routines/records/src/routine-events.ts', [registry]);

// Only Agent Gateway sends tool requests. The other callers start it locally or test it.
const toolSender = _restrictedEntry('mcp-sender-only-in-gateway-and-launchers',
  'libs/tools/mcp/sender/src/mcp-dispatch.ts', [
    'apps/agent-gateway/src/tool-listener.ts',
    'apps/agent-gateway/test/credentials/personal-dispatch.test.ts',
    'apps/agent-gateway/test/tool-listener.test.ts',
    'apps/ops/test/routine-dispatch.test.ts',
    'apps/ops/test/routine-leadership.test.ts',
    'apps/ops/test/routines/dispatch/routine-scan.test.ts',
    'infra/dev-stack/private-services.ts',
    'infra/package/upgrade-recovery-files-effects.ts',
    'tests/fixtures/models-requests/test/test-decision.ts',
    'tests/integration/models/mcp/test/dispatch-start.test.ts',
    'tests/integration/models/mcp/test/permit-contract.test.ts',
  ]);

// Only the sender may ask for a personal credential to be delivered with a tool request.
const credentialBroker = 'libs/tools/credentials/broker/src/credential-broker.ts';
const credentialDelivery = 'libs/tools/credentials/broker/src/personal-mcp-dispatch.ts';
const personalDelivery = _restrictedEntry('credential-delivery-only-in-mcp-sender',
  credentialDelivery, ['libs/tools/mcp/sender/src/mcp-dispatch.ts']);

// The broker stays unpublished. Two Ops tests watch it to prove that Routines never call it.
const privateBroker = _restrictedEntry('credential-broker-only-in-delivery-and-tests',
  credentialBroker, [
    credentialDelivery,
    'libs/tools/credentials/broker/test/credential-broker.test.ts',
    'apps/ops/test/routine-leadership.test.ts',
    'apps/ops/test/routines/dispatch/routine-scan.test.ts',
  ]);

// Claiming a release is the last step before custody. Keep it with the broker and its proofs.
const releaseConfirmation = 'libs/tools/credentials/release/src/credential-release.ts';
const credentialRelease = _restrictedEntry('credential-release-only-in-broker-and-tests',
  releaseConfirmation, [
    credentialBroker,
    credentialDelivery,
    'libs/tools/credentials/broker/test/credential-broker.test.ts',
    'tests/integration/models/account-selection/test/connection-selection.test.ts',
    'apps/server/test/routines/delivery/routine-company-broker.test.ts',
  ]);

// Only the release check may match a company routine's saved run to its account.
const routineRelease = _restrictedEntry('routine-release-only-in-credential-release',
  'libs/tools/credentials/routine-release/src/routine-company-release.ts', [
    releaseConfirmation,
    'libs/tools/credentials/release/src/credential-release.types.ts',
    'apps/server/test/routines/delivery/routine-company-broker.test.ts',
  ]);

// Keep the short-lived MinIO keys inside the storage client, readiness probe and pilot tools.
const storageLease = _restrictedEntry('storage-lease-only-in-client-readiness-and-pilot-storage',
  'libs/files/storage/src/storage-lease.ts', [
    'libs/files/storage/src/storage.ts',
    'infra/package/object-lease-ready.mjs',
    'infra/package/pilot-storage.ts',
  ]);

// Splitting account work across packages must keep private OAuth steps inside Tools accounts.
const accountSteps = [
  'identity/src/oauth-identity.ts',
  'provider/src/oauth-exchange.ts',
  'provider/src/oauth-redirect.ts',
  'renewal/src/oauth-refresh-save.ts',
  'renewal/src/oauth-refresh-worker.ts',
  'renewal/src/oauth-refresh.ts',
  'retention/src/oauth-access-expiry.ts',
  'retention/src/oauth-retained-access.ts',
  'start/src/oauth-failure.ts',
];

/** Let each test fixture call its own sign-in step without exporting the whole flow. */
function _accountOperations(name, entries, fixture)
{
  const targets = entries.map(literal);
  let allowed = '^libs/tools/accounts/';
  if (fixture)
    allowed += '|^' + literal(fixture) + '$';
  return {
    name,
    severity: 'error',
    from: { pathNot: allowed },
    to: { path: '^libs/tools/accounts/oauth/(' + targets.join('|') + ')$' },
  };
}

const accountOperations = _accountOperations('oauth-steps-only-in-tool-accounts', accountSteps);
const consentStart = _accountOperations('oauth-start-only-in-accounts-and-consent', [
  'start/src/oauth-start.ts',
  'start/src/oauth-callback.ts',
], 'tests/fixtures/credentials/src/consent.ts');
const providerExchange = _accountOperations('oauth-exchange-only-in-accounts-and-provider', [
  'consent/src/oauth-worker.ts',
  'consent/src/oauth-confirmation.ts',
], 'tests/fixtures/credentials/src/provider.ts');
const consentAttempt = _accountOperations('oauth-attempt-only-in-accounts-and-custody', [
  'start/src/oauth-attempt.ts',
], 'tests/integration/models/credential-custody/test/connection-custody.test.ts');

// Keep private test operations with their existing callers when using direct package paths.
const accountHint = _restrictedEntry('account-hint-only-in-needs-and-proof',
  'libs/tools/accounts/personal/src/personal-connection-hint.ts', [
    'libs/tools/accounts/personal/src/personal-connection-needs.ts',
    'apps/server/test/connections/profiles/personal-connection-setup.test.ts',
  ]);

const companyPreparation = _restrictedEntry('company-oauth-only-in-custody-tests',
  'libs/tools/accounts/company/src/company-oauth.ts', [
    'tests/integration/models/credential-custody/test/connection-custody.test.ts',
  ]);

const providerRevocation = _restrictedEntry('provider-revocation-only-in-custody-tests',
  'libs/tools/accounts/oauth/revocation/src/oauth-revoke-worker.ts', [
    'tests/integration/models/credential-custody/test/connection-custody.test.ts',
  ]);

const accountMaintenance = _restrictedEntry('account-maintenance-only-in-cleanup-and-proof',
  'libs/tools/accounts/maintenance/src/connection-reconciliation.ts', [
    'libs/tools/accounts/maintenance/src/connection-cleanup.ts',
    'libs/tools/accounts/maintenance/src/connection-scan.ts',
    'tests/integration/models/credential-custody/test/connection-custody.test.ts',
    'tests/integration/models/credential-custody/test/bearer-connections.test.ts',
  ]);

// Only the image walk may send package contents to the private scanner.
const imageParts = _restrictedEntry('image-part-client-only-in-walk',
  'libs/tools/images/malware/src/image-client.ts', [
    'apps/ops/src/dispatcher/images/image-walk.ts',
    'scripts/clamav-image-client.test.mjs',
  ]);

// Only the worker may request a walk. The admission check verifies the object it issued.
const imageWalk = _restrictedEntry('image-walk-only-in-worker-and-proof',
  'apps/ops/src/dispatcher/images/image-walk.ts', [
    'infra/clamav/image-worker.mjs',
    'apps/ops/src/dispatcher/images/image-admission-writer.ts',
    'apps/ops/test/tools/hosted-admission-proof.test.ts',
    'scripts/hosted-image-worker-guards.test.mjs',
    'scripts/hosted-image-walk.test.mjs',
  ]);

// Only the scanner can record a checked image. Keep its existing proof and guard tests.
const imageWriter = _restrictedEntry('hosted-image-writer-only-in-scanner',
  'apps/ops/src/dispatcher/images/image-admission-writer.ts', [
    'infra/clamav/image-worker.mjs',
    'apps/ops/test/tools/hosted-admission.test.ts',
    'apps/ops/test/tools/hosted-admission-proof.test.ts',
    'scripts/hosted-image-worker-guards.test.mjs',
  ]);

// Keep image claims and receipt preparation with the worker and its trusted writer.
const imageScan = _restrictedEntry('hosted-image-scan-only-in-worker-and-writer',
  'libs/tools/hosted/admission/src/image-scan.ts', [
    'infra/clamav/image-worker.mjs',
    'apps/ops/src/dispatcher/images/image-admission-writer.ts',
    'apps/ops/test/tools/hosted-admission.test.ts',
    'scripts/hosted-image-worker-guards.test.mjs',
  ]);

// Restrict the writer to the original policy commands and the two hosted commands.
const hostedCommand = _restrictedEntry('hosted-command-only-in-registration-and-admission',
  'libs/tools/review/src/hosted-tool-command.ts', [
    'libs/tools/review/src/tool-policy.ts',
    'libs/tools/hosted/registration/src/hosted-registration.ts',
    'libs/tools/hosted/admission/src/hosted-request.ts',
  ]);

// Raw image history is private to the reader, the retry command and the verified scanner.
const hostedAdmission = _restrictedEntry('hosted-admission-only-in-catalogue-callers',
  'libs/tools/hosted/admission/src/hosted-admission.ts', [
    'libs/tools/hosted/admission/src/hosted-image-reader.ts',
    'libs/tools/hosted/admission/src/hosted-request.ts',
    'libs/tools/hosted/admission/src/image-scan.ts',
  ]);

// Only the installation worker checks the original registration before recording a refusal.
const registrationReview = _restrictedEntry('hosted-registration-review-only-in-install-worker',
  'libs/tools/credentials/startup/src/hosted-registration-review.ts', [
    'apps/agent-gateway/src/discovery/install-worker.ts',
  ]);

// Agents validate replies. Keep network access in Gateway and the two isolated transport tests.
const catalogueTransport = _restrictedEntry('catalogue-transport-only-in-gateway-workers',
  'libs/tools/discovery/src/remote.ts', [
    'apps/agent-gateway/src/discovery/install-worker.ts',
    'apps/agent-gateway/src/discovery/remote-catalogue-watch.ts',
    'libs/tools/discovery/test/remote.test.ts',
    'infra/dev-stack/stage-b-local.test.ts',
  ]);

// Gateway can ask for a catalogue read. Only Approver may decide if that read can go ahead.
const catalogueDecision = _restrictedEntry('catalogue-decision-only-in-approver',
  'libs/tools/catalogue-approval/src/decision.ts', [
    'apps/approver/src/permissions/catalogue.ts',
    'libs/tools/catalogue-approval/test/decision.test.ts',
  ]);

// The local private launcher supplies this operation while both services share a process.
const localCatalogueApproval = _restrictedEntry('catalogue-approval-only-in-private-launcher',
  'apps/approver/src/permissions/catalogue.ts', [
    'infra/dev-stack/private-gateway.ts',
  ]);

// Only the workers that own the transport may ask for a page on the agent's behalf.
const cataloguePageCheck = _restrictedEntry('catalogue-page-only-in-gateway-workers',
  'apps/agent-gateway/src/discovery/approval.ts', [
    'apps/agent-gateway/src/discovery/install-worker.ts',
    'apps/agent-gateway/src/discovery/remote-catalogue-watch.ts',
    'apps/agent-gateway/test/discovery/approval.test.ts',
  ]);

// Only the chat route checks the member's history before listing requests.
const approvalRequests = _restrictedEntry('approval-requests-only-in-chat-route',
  'libs/tools/approvals/src/requests.ts', [
    'apps/server/src/chat/approvals/approvals.ts',
  ]);

// Keep the destination list behind the original settings route and its direct test.
const domainHandler = 'libs/admin/permissions/src/egress/domains.ts';
const computerDestinations = _restrictedEntry('destinations-only-in-settings-route-and-test',
  'libs/computers/destinations/src/allowed-websites.ts', [
    domainHandler,
    'apps/server/test/tools/access/egress-domains.test.ts',
  ]);

// Only the destination implementation and its settings handler need the installation contract.
const destinationTypes = _restrictedEntry('destination-types-only-in-settings',
  'libs/computers/destinations/src/destinations.types.ts', [
    domainHandler,
    'libs/computers/destinations/src/allowed-websites.ts',
  ]);

// Keep pause receipts and failures with the signed bridge and its independent deadline watcher.
const pauseWrites = _restrictedEntry('pause-writes-only-in-control-and-deadline',
  'libs/computers/control/pausing/src/bridge-pausing.ts', [
    'apps/server/src/chat/bridge/bridge-control.ts',
    'apps/server/src/chat/bridge/bridge-deadline.ts',
    'apps/server/test/computers/control/bridge/bridge-control.test.ts',
    'apps/server/test/computers/control/bridge/bridge-gate.test.ts',
    'apps/server/test/conversations/bridge/access/bridge-deadline.test.ts',
    'apps/server/test/conversations/bridge/bridge-pausing.test.ts',
  ]);

// Only existing bridge callers can check or clear a request's remaining time.
const pauseObservations = _restrictedEntry('pause-observations-only-in-bridge',
  'libs/computers/control/pausing/src/pause-observation.ts', [
    'apps/server/src/chat/bridge/bridge-control.ts',
    'apps/server/src/chat/bridge/bridge-deadline.ts',
    'apps/server/src/chat/turns/bridge-poll.ts',
    'apps/server/test/conversations/bridge/access/bridge-deadline.test.ts',
  ]);

// Expose the absolute deadline only to the writer and the two public observation functions.
const pauseDeadline = _restrictedEntry('pause-deadline-only-in-pausing',
  'libs/computers/control/pausing/src/bridge-pause-time.ts', [
    'libs/computers/control/pausing/src/bridge-pausing.ts',
    'libs/computers/control/pausing/src/pause-observation.ts',
  ]);

// Require the authenticated chat route before reviewing or publishing child results.
const childPublication = _restrictedEntry('child-publication-only-in-checked-route',
  'libs/conversations/children/publication/src/publications.ts', [
    'apps/server/src/chat/commands/publications.ts',
  ]);

// Only the history route checks current participation after reading a page.
const historyRows = _restrictedEntry('history-rows-only-in-checked-route',
  'libs/conversations/history/public/src/rows.ts', [
    'apps/server/src/chat/live/history.ts',
  ]);

// Keep the payment choice in setup. A send can only ask for a fresh permission check.
const personalModels = _restrictedEntry('personal-models-only-in-setup-and-plan-check',
  'libs/conversations/sessions/personal/src/personal-chat.ts', [
    'apps/server/src/chat/commands/personal-chat-setup.ts',
    'libs/conversations/sessions/personal/src/plan-access.ts',
  ]);
const planAccess = _restrictedEntry('plan-access-only-in-chat-route',
  'libs/conversations/sessions/personal/src/plan-access.ts', [
    'apps/server/src/chat/routes.ts',
  ]);

// Only the bridge can prepare a reply with a signed pass after all access checks.
const initialReply = _restrictedEntry('initial-reply-only-in-turn-credentials',
  'libs/conversations/history/replies/src/initial-reply.ts', [
    'apps/server/src/chat/credentials/turn-credentials.ts',
  ]);

// Only the existing cleanup worker decides whether a closed conversation still needs a Stop.
const closureHistory = _restrictedEntry('closure-history-only-in-closed-chat-recovery',
  'libs/conversations/closure/src/closure-history.ts', [
    'apps/server/src/chat/commands/close-cleanup.ts',
  ]);

// Keep the message, selected files and original Stop decision with the bridge.
const bridgeInput = _restrictedEntry('bridge-input-only-in-message-delivery',
  'libs/conversations/bridge/src/bridge-input.ts', [
    'apps/server/src/chat/turns/bridge-conversation.ts',
    'apps/server/test/conversations/bridge/access/saved-upload-guards.test.ts',
    'apps/server/test/conversations/shared/shared-assistant.test.ts',
    'apps/server/test/conversations/turns/tools/turn-tools.test.ts',
  ]);

// Only the authenticated route and two direct tests submit a personal tool choice.
const personalToolChoice = _restrictedEntry('personal-tool-choices-only-in-route-and-tests',
  'libs/tools/catalogue/access/src/tool-permissions.ts', [
    'apps/server/src/integrations/access/tool-permissions.ts',
    'apps/server/test/tools/approvals/approval-tool-choices.test.ts',
    'tests/integration/models/personal-mcp/test/personal-tool-execution.test.ts',
  ]);

// Only the authenticated route may pass a checked viewer's role to the explanation reader.
const toolExplanation = _restrictedEntry('tool-explanation-only-in-checked-route',
  'libs/tools/catalogue/explanation/src/tool-explanation.ts', [
    'apps/server/src/integrations/access/explanation-routes.ts',
  ]);

// A saved tool run becomes visible only through member checks or the registered worker.
const instanceHistory = _restrictedEntry('instance-history-only-in-checked-operations',
  'libs/tools/instances/main/src/mcp-instance.ts', [
    'libs/tools/instances/main/src/commands.ts',
    'libs/tools/instances/main/src/mcp-instance-observation.ts',
  ]);

// Only the checked member inventory and the single-tool viewer can read grants and policy.
const explanationHistory = _restrictedEntry('tool-history-only-in-checked-explanations',
  'libs/tools/catalogue/explanation/src/access-explanation.ts', [
    'libs/tools/catalogue/explanation/src/member-availability.ts',
    'libs/tools/catalogue/explanation/src/tool-explanation.ts',
  ]);

// Limit registration to the Admin listener, the current Server host and its route test.
const settingsRoute = 'libs/admin/permissions/src/models/access-routes.ts';
const adminSettings = _restrictedEntry('admin-settings-only-at-checked-entry-points',
  settingsRoute, [
    'apps/admin-api/src/permission-setter/listener.ts',
    'apps/server/src/server.ts',
    'apps/server/test/tools/access/permission-routes.test.ts',
  ]);

const permissionRoutes = _restrictedEntry('permission-routes-only-in-admin-settings-and-test',
  'libs/admin/requests/src/permission-routes.ts', [
    settingsRoute,
    'libs/admin/requests/test/permission-calls.test.ts',
  ]);

// Keep the session and browser origin checks in front of every permission handler.
const toolReads = 'libs/admin/permissions/src/integrations/access-reads.ts';
const toolChanges = 'libs/admin/permissions/src/integrations/access-changes.ts';
const domainSettings = _restrictedEntry('egress-domains-only-in-admin-settings',
  domainHandler, [settingsRoute]);
const modelGrants = _restrictedEntry('model-grants-only-in-admin-settings',
  'libs/admin/permissions/src/models/access-changes.ts', [settingsRoute]);
const toolGrantReads = _restrictedEntry('tool-grant-reads-only-in-admin-settings',
  toolReads, [settingsRoute]);

// Only the browser route and the personal credential fixture supply an authenticated caller.
const toolGrantHandler = _restrictedEntry('tool-grant-handler-only-in-settings-and-fixture',
  toolChanges, [settingsRoute, 'apps/server/test/support/connections/personal-key.ts']);

// Keep target checks and the conditional append behind the original grant route.
const catalogueChanges = _restrictedEntry('catalogue-grant-changes-only-in-route',
  'libs/tools/catalogue/access/src/access-changes.ts', [toolChanges]);

const catalogueAccess = _restrictedEntry('catalogue-access-only-in-routes-and-facts',
  'libs/tools/catalogue/access/src/access-reads.ts', [
    toolReads,
    'libs/tools/catalogue/access/src/facts.ts',
  ]);

const catalogueFacts = _restrictedEntry('catalogue-facts-only-in-route',
  'libs/tools/catalogue/access/src/facts.ts', [
    'apps/server/src/integrations/facts.ts',
  ]);

module.exports = {
  forbidden: [
    privateChatFixture,
    gatewayDeliveryFixture,
    accessBackfill,
    handlerAttempt,
    handlerJobKey,
    handlerUpgradeScan,
    auditEvents,
    bridgeEvents,
    mcpEvents,
    routineEvents,
    toolSender,
    personalDelivery,
    privateBroker,
    credentialRelease,
    routineRelease,
    storageLease,
    accountOperations,
    consentStart,
    providerExchange,
    consentAttempt,
    accountHint,
    companyPreparation,
    providerRevocation,
    accountMaintenance,
    imageParts,
    imageWalk,
    imageWriter,
    imageScan,
    hostedCommand,
    hostedAdmission,
    registrationReview,
    catalogueTransport,
    catalogueDecision,
    localCatalogueApproval,
    cataloguePageCheck,
    approvalRequests,
    computerDestinations,
    destinationTypes,
    pauseWrites,
    pauseObservations,
    pauseDeadline,
    historyRows,
    childPublication,
    bridgeInput,
    initialReply,
    closureHistory,
    personalModels,
    planAccess,
    personalToolChoice,
    toolExplanation,
    instanceHistory,
    explanationHistory,
    adminSettings,
    permissionRoutes,
    domainSettings,
    modelGrants,
    toolGrantReads,
    toolGrantHandler,
    catalogueChanges,
    catalogueAccess,
    catalogueFacts,
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    { name: 'server-does-not-open-the-credential-store', severity: 'error',
      from: { path: '^apps/server/src/' },
      to: { path: '^libs/secrets/main/src/custody/connection-custody(-file)?\\.ts$' } },
    { name: 'model-process-does-not-load-public-routes', severity: 'error',
      from: { path: '^apps/server/src/models-main\\.ts$' },
      to: { path: '^apps/server/src/.*routes\\.ts$', reachable: true } },
    { name: 'approver-does-not-load-admin-routines-or-server', severity: 'error',
      from: { path: '^apps/approver/src/' },
      to: { path: '^(libs/(admin|routines)|apps/server/src)/', reachable: true } },
    { name: 'only-gateway-reaches-tool-delivery', severity: 'error',
      from: { path: '^apps/(?!agent-gateway/)[^/]+/src/' },
      to: { path: toolDelivery, reachable: true } },
    { name: 'no-library-cycles', severity: 'error', scope: 'folder',
      from: { path: librarySource },
      to: { path: librarySource, circular: true } },
    ...libraries.map(libraryOrderRule),
    { name: 'no-unresolved', severity: 'error',
      from: { pathNot: runner },
      to: { couldNotResolve: true } },
    // The image build compiles this addon; every other import here must still resolve.
    { name: 'runner-protection-imports-resolve', severity: 'error',
      from: { path: runner },
      to: { couldNotResolve: true, pathNot: '^\\./runner-protection\\.node$' } },
    { name: 'libraries-do-not-import-apps', severity: 'error', from: { path: '^libs/' }, to: { path: '^apps/' } },
    { name: 'shared-fixtures-do-not-import-apps', severity: 'error',
      from: { path: '^tests/fixtures/' }, to: { path: '^apps/' } },
    { name: 'integration-tests-do-not-import-apps', severity: 'error',
      from: { path: '^tests/integration/' }, to: { path: '^apps/' } },
    { name: 'registry-tests-only-import-events', severity: 'error',
      from: { path: '^tests/events/' },
      to: { path: '^(apps/|libs/(?!events/)|tests/(?!events/))' } },
    { name: 'events-are-independent', severity: 'error', from: { path: '^libs/events/' }, to: { path: '^(apps/|libs/(?!events/))' } },
    { name: 'web-only-uses-browser-contracts', severity: 'error', from: { path: '^apps/web/' }, to: { path: '^libs/(?!protocol/)' } },
    { name: 'apps-do-not-import-other-apps', severity: 'error',
      from: { path: '^apps/([^/]+)/' },
      to: { path: '^apps/[^/]+/', pathNot: '^apps/$1/' } },
    { name: 'product-source-does-not-import-scripts', severity: 'error',
      from: { path: productSource },
      to: { path: '^scripts/' } },
    { name: 'runtime-does-not-import-tests', severity: 'error',
      from: { path: productSource, pathNot: angularSpecPath },
      to: { path: `(?:^|/)tests?/|${angularSpecPath}` } },
    ...workspaces.map(libraryEntrypointRule),
    { name: 'nats-sdk-in-adapter', severity: 'error', from: { path: adapterSource, pathNot: '^libs/(event-store/(main/src/jetstream|nats/connection/src/nats-connection|nats/identity/src/certificates)|handlers/dispatcher/src/dispatcher)\\.ts$' }, to: { path: 'node_modules/@nats-io/' } },
    { name: 'openfga-sdk-in-adapter', severity: 'error', from: { path: adapterSource, pathNot: '^libs/authz/(main/)?src/client\\.ts$' }, to: { path: 'node_modules/@openfga/sdk/' } },
    { name: 'queue-sdk-in-adapter', severity: 'error', from: { path: adapterSource, pathNot: '^libs/handlers/queue/src/queue\\.ts$' }, to: { path: 'node_modules/pg-boss/' } },
    { name: 'postgres-sdk-in-adapter', severity: 'error', from: { path: adapterSource, pathNot: '^libs/projections/database/src/(pg|pglite)\\.ts$' }, to: { path: 'node_modules/(pg/|@electric-sql/pglite/)' } },
    { name: 'oidc-sdk-in-adapter', severity: 'error', from: { path: adapterSource, pathNot: '^libs/auth/oidc/src/oidc-client\\.ts$' }, to: { path: 'node_modules/openid-client/' } },
    { name: 'telemetry-sdk-in-adapter', severity: 'error', from: { path: adapterSource, pathNot: '^apps/server/src/telemetry/telemetry\\.ts$' }, to: { path: 'node_modules/@opentelemetry/(sdk-|exporter-)' } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: `^spikes/|${productRoot}/(dist|out-tsc|coverage|\\.angular)/` },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'types', 'node', 'default'] },
  },
};
