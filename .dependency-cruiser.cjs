const { readdirSync } = process.getBuiltinModule('node:fs');

// Keep the order in docs/architecture/dependencies.md. Each library may use earlier ones.
const libraries = [
  'events', 'observability', 'protocol', 'event-store', 'auth',
  'projections', 'handlers', 'authz',
  'isolation', 'people', 'secrets', 'models',
  'conversations', 'agents', 'computers', 'files', 'tools',
  'memory', 'routines',
];

for (const entry of readdirSync('libs', { withFileTypes: true })) {
  if (entry.isDirectory() && !libraries.includes(entry.name)) {
    throw new Error(`Add ${entry.name} to the library order before importing it.`);
  }
}

/** Allow test fixtures to exercise other layers without changing the production order. */
function libraryOrderRule(name, index) {
  const allowed = libraries.slice(0, index + 1);
  return {
    name: `library-order-${name}`,
    severity: 'error',
    from: { path: `^libs/${name}/src/` },
    to: { path: '^libs/', pathNot: `^libs/(${allowed.join('|')})/` },
  };
}

const angularSpecPath = '^apps/web/src/.*\\.spec\\.ts$';
const publicEntrypoints = {
  'libs/conversations': '^libs/conversations/src/(index|turns/history/chat-summary|' +
    'participation/participation|turns/messages/commands)\\.ts$',
  'libs/observability': '^libs/observability/(src/index|test/memory-sink)\\.ts$',
  'libs/events': '^libs/events/src/(index|ids|digest|memory-text|memory-recall|tool-call|' +
    'command-activity-label|lossless-json|mcp-catalogue|routine-schedule|' +
    'session-configuration|bridge-failure-reason)\\.ts$',
  'libs/projections': '^libs/projections/(src/index|test/database)\\.ts$',
  'libs/models': '^libs/models/(src/(index|routing|private-callers)|test/(fixture|members|support/remote-mcp))\\.ts$',
  'libs/event-store': '^libs/event-store/(src/index|test/testing)\\.ts$',
  'libs/isolation': '^libs/isolation/src/(index|protection/(qualification-checks|service-protection|' +
    'runner-protection|protection-failure|container-process|deployment))\\.ts$',
  'libs/authz': '^libs/authz/(src/index|test/services)\\.ts$',
  'libs/auth': '^libs/auth/(src/index|test/testing)\\.ts$',
};
/** Keep package internals private while allowing each declared cross-package import. */
function libraryEntrypointRule(name) {
  const path = `libs/${name}`;
  const entrypoints = publicEntrypoints[path] ?? `^${path}/src/index\\.ts$`;
  return {
    name: `public-entry-only-${path.replace('/', '-')}`,
    severity: 'error',
    from: { pathNot: `^${path}/` },
    to: { path: `^${path}/`, pathNot: entrypoints },
  };
}
module.exports = {
  forbidden: [
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    { name: 'no-library-cycles', severity: 'error', scope: 'folder',
      from: { path: '^libs/[^/]+/src$' },
      to: { path: '^libs/[^/]+/src$', circular: true } },
    ...libraries.map(libraryOrderRule),
    { name: 'no-unresolved', severity: 'error',
      from: { pathNot: '^libs/isolation/src/protection/runner-protection\\.ts$' },
      to: { couldNotResolve: true } },
    // The image build compiles this addon; every other import here must still resolve.
    { name: 'runner-protection-imports-resolve', severity: 'error',
      from: { path: '^libs/isolation/src/protection/runner-protection\\.ts$' },
      to: { couldNotResolve: true, pathNot: '^\\./runner-protection\\.node$' } },
    { name: 'libraries-do-not-import-apps', severity: 'error', from: { path: '^libs/' }, to: { path: '^apps/' } },
    { name: 'events-are-independent', severity: 'error', from: { path: '^libs/events/' }, to: { path: '^(apps/|libs/(?!events/))' } },
    { name: 'web-only-uses-browser-contracts', severity: 'error', from: { path: '^apps/web/' }, to: { path: '^libs/(?!protocol/)' } },
    { name: 'apps-do-not-import-other-apps', severity: 'error',
      from: { path: '^apps/([^/]+)/' },
      to: { path: '^apps/[^/]+/', pathNot: '^apps/$1/' } },
    { name: 'product-source-does-not-import-scripts', severity: 'error',
      from: { path: '^(apps|libs)/[^/]+/src/' },
      to: { path: '^scripts/' } },
    { name: 'runtime-does-not-import-tests', severity: 'error',
      from: { path: '^(apps|libs)/[^/]+/src/', pathNot: angularSpecPath },
      to: { path: `/tests?/|${angularSpecPath}` } },
    ...libraries.map(libraryEntrypointRule),
    { name: 'nats-sdk-in-adapter', severity: 'error', from: { path: '/src/', pathNot: '^libs/(event-store/src/(jetstream|nats-connection|certificates)|handlers/src/dispatcher)\\.ts$' }, to: { path: 'node_modules/@nats-io/' } },
    { name: 'openfga-sdk-in-adapter', severity: 'error', from: { path: '/src/', pathNot: '^libs/authz/src/client\\.ts$' }, to: { path: 'node_modules/@openfga/sdk/' } },
    { name: 'queue-sdk-in-adapter', severity: 'error', from: { path: '/src/', pathNot: '^libs/handlers/src/queue\\.ts$' }, to: { path: 'node_modules/pg-boss/' } },
    { name: 'postgres-sdk-in-adapter', severity: 'error', from: { path: '/src/', pathNot: '^libs/projections/src/(pg|pglite)\\.ts$' }, to: { path: 'node_modules/(pg/|@electric-sql/pglite/)' } },
    { name: 'oidc-sdk-in-adapter', severity: 'error', from: { path: '/src/', pathNot: '^libs/auth/src/oidc-client\\.ts$' }, to: { path: 'node_modules/openid-client/' } },
    { name: 'telemetry-sdk-in-adapter', severity: 'error', from: { path: '/src/', pathNot: '^libs/observability/src/telemetry\\.ts$' }, to: { path: 'node_modules/@opentelemetry/(sdk-|exporter-)' } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^spikes/|^(apps|libs)/[^/]+/(dist|out-tsc|coverage|\\.angular)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'types', 'node', 'default'] },
  },
};
