# Repository checks and maintenance

[OpenCrane](../README.md) › Scripts

**Checking repository changes**

Edit project files → **Run repository checks** → Update a shared branch

Developers run these scripts before updating a shared branch so broken guides, missing
function descriptions, loose types and unintended edits during file moves are caught early.
A strict run also lists older allowed exceptions and other unfinished work across the
repository, and the check scripts collect repeatable test results.

## What it is responsible for

Start with [the CI checks](ci/README.md). Run `nice -n 10 npm run quality` to
check source and contracts. Use `nice -n 10 npm run quality:strict` to find
outstanding work across the repository, including pre-existing exceptions.

Use `npm run lint:readmes` to check folder guides. Run `npm run lint:jsdoc` to find new or
changed named functions that lack a description outside tests. It also checks file
introductions and public declarations across apps and libraries. Use `npm run audit:functions`
to count anonymous callbacks and review possible duplicates across files. Run the dependency
checks when moving a responsibility between packages.

## Main files

- [Desktop fixtures](rfb-fixture.mjs) check a viewing ticket and session id with
  [Protocol](../libs/protocol/computers/viewing/src/live-view.ts). Run
  `nice -n 10 node scripts/check-live-view-production.mjs` to check that Chromium
  displays the expected pixel on desktop and phone screens.
- [`check-folder-readmes.mjs`](check-folder-readmes.mjs) checks the documentation rules.
- [`check-jsdoc.mjs`](check-jsdoc.mjs) checks named functions and compares missing descriptions
  with Git. [`jsdoc-modules.mjs`](jsdoc-modules.mjs) reads file introductions and public declarations.
- [`check-typescript-style.mjs`](check-typescript-style.mjs) rejects explicit `any`
  across the repository. Its audit lists strings used in decisions and schemas
  so you can review which values belong to the domain.
- [`audit-inferred-types.mjs`](audit-inferred-types.mjs) asks the compiler where a
  project inferred `any` or `unknown`. Use `--check` to fail on those findings.
- [`check-dependency-baseline.mjs`](check-dependency-baseline.mjs) checks the recorded exceptions to dependency rules.
- [`workspace-graph.mjs`](workspace-graph.mjs) draws the [workspace graph](../docs/architecture/workspaces.md).
  Run `npm run docs:workspaces` after changing a workspace name, path or dependency.
- [Gateway delivery](gateway-acknowledgement-move.mjs) checks the two type declarations
  needed to move the recorded reads. Only the acknowledgement may gain member documentation.
- [Whole-stream reads](check-whole-stream-reads.mjs) and [event writers](check-event-writers.mjs)
  compare both [sides of a move](whole-stream-moves.mjs) with the original code.
  For [shared assistant reads](whole-stream-contracts.mjs), check that the reader
  imports the People participation settings as the same local type. Check the
  exact People import and the single awaited group check in `visibleAssistant`.
  Its options must contain only the original silo binding. Compare every other
  argument and both reads with the original Server route.
  If a reader changes after a separate move, the [history check](whole-stream-history.mjs)
  verifies the first committed copy against the original file. Import paths can change,
  bindings can split across imports and new JSDoc can explain the code. The same commit
  must delete the old path and transfer its allowance. If a reviewed type extraction
  came first, compare the original and moved modules with the same checks used for
  a direct move. Check the move against its immediate parent as well. Before and
  after the move, every revision must preserve the read expressions and the recorded
  count. When history is unavailable, the original comparison still applies.
  A [rebuild](whole-stream-rebuild.test.mjs) can move only once to its own
  main package. Check its separate allowance at every revision, even if a later
  commit restores the file. The old and new paths must change in the same commit.
  For [Memory](whole-stream-memory.mjs), verify the extracted access types in
  the commit that moved the reader. That commit must move the reviewed
  contract once and delete its old path. A later type change cannot repair
  an incomplete move or hide an earlier change to a read.
  Two [Routines readers](whole-stream-routines.test.mjs) had separate edits
  before moving. The company check used bracket notation for the same two
  fields and the result check imported the existing credential release type.
  Compare those edits only on the two named paths. Reject a combined edit
  and move, any change to the streams read or a different source for the type.
  Six Server chat readers previously moved into subfolders and returned to
  their original paths. [Chat history tests](whole-stream-chat.test.mjs) cover
  both earlier transfers and the final move. Reports has only the final move.
  For these seven readers, compare the final transfer to the reviewed source
  and its immediate parent. Require the old file to disappear and the same
  ledger entry to change hands in each transfer. Reject temporary extra reads,
  a reduced count that later rises, and any other reuse of either path.
  For the installation worker, check both calls against the exact registration
  stream expression in every revision. Accept the earlier handler changes only
  when a separate commit transfers the worker from Server to Agent Gateway.
  A later edit to the Models event builder needs proof of its earlier extraction.
  Check the budget reader on both sides of the split and require the original
  builder at both Event Store destinations on the commits that created them.
  The default payer migration can leave the budget actor's exports only when
  its single reader moves to the ceiling commands. Check the actor's direct
  import against that function and reject copies at either earlier path.
  The [event writer check](event-writers.mjs) recognises direct named imports
  of `AddonEventType` from `@opencrane/events-tools-requests`,
  `ConversationEventType` from `@opencrane/events-conversations/names`,
  `ComputerReportType` from `@opencrane/events-conversations-reports`,
  `ComputerTurnEventType` and `DelegationEventType` from `@opencrane/events-computers/delegation`,
  `TakeoverEvent` from `@opencrane/events-computers-control/control`,
  `DecisionEventType` from `@opencrane/events-decisions`,
  `EffectEventType` from `@opencrane/events-effects`,
  `FileEventType` from `@opencrane/events-files/names`,
  `teamCreated` and `TeamMembershipEvent` from `@opencrane/events-people-membership`,
  `OnboardingEventType` from `@opencrane/events-agents-onboarding/names`,
  `HostedImageEventType` from `@opencrane/events-tools-images`,
  `McpInstanceEventType` from `@opencrane/events-tools-instances`,
  `ApprovalEventType` from `@opencrane/events-tools-approvals/decision`,
  `ToolDiscoveryEventType` from `@opencrane/events-tools-catalogue`,
  `ToolReviewEventType` from `@opencrane/events-tools-catalogue/review`,
  `ToolRegistrationEventType` from `@opencrane/events-tools-registration/server` and
  `ToolPermissionEventType` from `@opencrane/events-tools-permissions`.
  Renaming an import still identifies the same recorded event and its owner.
  A shadowed name, a different module or a missing field stays unresolved.
  The [departure check](whole-stream-departure.mjs) compares the original Ops handler with
  the code moved into People and Computers. Each read and writer allowance must move with
  its operation. It checks every later revision, including changes to the counts alone.
  Ops can adopt the shared team event names in a separate commit after the move.
  The [permission checks](permission-moves.mjs) compare Admin, Models and Catalogue with
  the original Server handlers. Each read must have one owner after the split.
- [ci](ci/README.md) contains the continuous integration runners and test selection.
- [private-memory-qualification](private-memory-qualification/README.md) collects evidence for the private memory checks.
- [support](support/README.md) prepares a real upload scanner for tests.
- [test](test/README.md) contains shared test helpers for repository checks.

## How it connects

You run these scripts through root commands to check guides, source code and contracts owned
by the apps and libraries.

The [root package](../package.json) exposes these checks as npm commands. The
[libraries](../libs/README.md) own the product behaviour that the checks exercise.

See the [OpenCrane guide](../README.md) for the wider context.

### Business logic

- When you move a reader to a new place, the same commit must delete the old file and
  transfer its recorded allowance.
- Leaving a new or changed named function without a description outside tests fails the
  check, even if the total number of missing descriptions stays the same.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run lint:readmes
nice -n 10 npm run lint:jsdoc
nice -n 10 npm run lint:jsdoc -- --modules tests/fixtures/{demo-mcp,logging}/src libs/observability
nice -n 10 npm run lint:jsdoc -- --modules-all
nice -n 10 npm run lint:style
nice -n 10 npm run lint:web-types
nice -n 10 npm run lint:protocol-types
nice -n 10 npm run lint:web-requests
nice -n 10 npm run lint:contracts -- apps/web/state/tools/comparison/tool-changes.ts
nice -n 10 npm run audit:style -- libs/protocol/chat/feed/src
nice -n 10 npm run audit:types -- apps/web/tsconfig.app.json apps/web/state
nice -n 10 npm run audit:types -- tsconfig.lint.json libs/auth/main/src
nice -n 10 npm run audit:functions
```

`lint:jsdoc` compares named implementations with the base revision. It uses the
[quality baseline](ci/baseline.mjs) for file introductions and public declarations in
`apps/*/src`, `apps/web/state` and `libs/**/src`. Moving a missing description to
a different field, type or file fails even if the total stays the same. The checker
includes untracked files and always checks `reviewedModules` in full.
Document the public fields of an exported class even when a constant names
the class or the package exports it under a different name.

Use `--modules` to check specific paths without existing allowances. Use
`--modules-all` to list every missing introduction or public description in app and
library source. These strict checks fail while any selected site lacks a description.
The [engineering standard](../docs/process/standards.md#file-introductions-and-public-values)
shows where to document a declaration. The `--all` and `audit:functions` commands
continue to report on functions alone.

[`lint:web-requests`](check-web-requests.mjs) checks components and production files in
Web features for HTTP calls. Keep requests in [state](../apps/web/state/README.md).
When a shared helper starts making requests, add its module and exported names
to `requestModules` and a [test](check-web-requests.test.mjs). Update that path when
a module moves. The check covers relative imports of the listed modules, including
aliases, namespace imports, re-exports and literal dynamic imports. It does not
follow a chain of re-exports or a computed path. Type imports and named display
helpers remain available to screens.

Use `lint:contracts` to reject `any` and `unknown` type annotations, including
casts and nested type arguments. It also reports calls to Zod’s `any`,
`unknown` and `looseObject` factories and `passthrough()` on `z.object()`.
It recognises imports under other names and an object assigned directly to a
local `const`. It does not follow re-exports or wrapper functions.

`lint:style` checks explicit types across the repository. `lint:style-contracts`
also checks inferred types in backend code and fixtures. It looks for unchecked
data, loose schemas and hard-coded decisions in TypeScript and Angular templates.
When a workspace moves a private dependency, the comparison reads both npm
lockfiles. It uses the [installed copy](style-dependencies.mjs) for the former
path only if the package name, version and integrity match one installation.
Other workspaces keep their normal module lookup.

The compiler checks that each key in a TypeScript `Pick` names a field on the
selected type, including when an interface extends `Pick`. A local
`audit:style` follows imports to check those fields and reports only the
files you selected.
It still reports strings used as choices and keys it cannot
verify, including keys of an open dictionary or a locally defined `Pick`.
The string `'unknown'` may be a wire value. Import it from the domain that
defines the outcome. The TypeScript type with that spelling is forbidden.
`lint:typescript` checks function names, braces, decisions, parameters, chained
calls and the location of exported types. Run `audit:style-contracts` or
`audit:typescript` to see inherited findings for each check.

Root lint runs `lint:web-types` for the Web app, state and tests. It also runs
`lint:protocol-types` for every package under [Protocol](../libs/protocol/README.md).
The [Protocol check](ci/protocol-types.mjs) also checks that the closest
package includes each source and test file in its own TypeScript project.
Both checks inspect explicit types first.
They then check the types inferred by the compiler in each project.
For example, returning `new Map()` can lose the key and value types even when
the function declares a typed result. Preserve both in the constructor.

Give `audit:types` the TSConfig that compiles the files and optional paths to
review within it. Run Web tests with `apps/web/tsconfig.spec.json`. Run the
infrastructure projects with their own TSConfig. Select each project separately
so the compiler sees the same dependencies and settings as the build. The
report names the TypeScript version it loaded from that project or its parent
workspace. Check the version before comparing reports across workspaces.

Each finding ends with the type the compiler found. Review each `binding`
and `return` for a value that has lost its type. An `assignment` means the
initial value has a wider type than the variable that receives it. An
`assertion` can make an unchecked value look safe to its caller. Validate it
before use. An `evolving` variable starts without a precise type. Check its
assignments and the type at the point of use. The audit reports locations for
review. It fails on compiler errors or an empty selection. In a project that has
no findings left, run `npm run audit:types -- --check` followed by its TSConfig.
This reports every remaining finding in the project and exits with a failure
if it finds any. The normal audit still lets you collect an inventory.

TypeScript supplies its own type for an unannotated catch variable. Narrow the
error before using it. The audit skips that declaration and checks subsequent
bindings and assertions. It checks `{ cause }` and `{ cause: failure }` alike.

Keep a rejection intact when reporting it at the point where it was caught.
For example, `new Error(message, { cause })` can record a rejection even if a
library threw a string. The compiler must identify the native `Error` or
`AggregateError` constructor and its `ErrorOptions` argument. Only the caught
value itself may be passed as the sole `cause` field there. An empty class
that directly extends one of those errors inherits its constructor.

An error class can also supply a fixed message to `super`. Its only
constructor parameter must be the standard `ErrorOptions`. Its only
statement must pass that parameter unchanged to the native constructor.
An independent field may check `this.cause instanceof Error`. A field
cannot replace the cause or pass out a reference to the error. Stored
options, wrapper expressions and decorators still need a checked type.

A `construction` means a constructor inferred `any` or `unknown` even though the receiving
variable, function or field may already have a type. Give the constructor the
same key and value types as its destination. A direct binding with the same
problem appears once under `binding`.

The audit checks single values, tuples, promises and common collections. Use
typed ESLint too. It checks uses such as calls and assignments inside expressions.
