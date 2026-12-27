# How the libraries are divided

When a member sends a message, one piece of code checks who may read the
conversation. Another checks whether the assistant can spend money. A third
connects to the model. A reader should be able to find each decision without
learning how all three work.

We moved code out of applications faster than we separated the decisions
inside those libraries. Some folders already have names for the different
jobs. They still share a package, its dependencies and its public exports.
Some packages also own tests for several other parts of the product.

## Review of 27 December 2026

The five-file limit on libraries ended on this date. A package can hold as many files as its
purpose needs, but it can still be in the wrong place. This review therefore followed the
imports between packages. It found no library cycles, forwarding exports or live services inside
libraries. The list below puts boundary problems first.

Large library files were then split inside their packages. Data shapes are now in
`src/models/*.model.ts`, and rules, storage and events have separate files. Files that stayed long
hold one sequence, are the only file allowed to import an outside library, or are compared line by
line with their version on `main`.

| Priority | Finding | Proposed destination |
| --- | --- | --- |
| 1 | The [permission handler](../../libs/models/decisions/handler/README.md) imports 39 packages. Its main file is now split by the kind of request, but the package still has to know every kind. [Personal tool checks](../../libs/models/decisions/personal-tools/README.md) and [tool preparation](../../libs/models/decisions/tool-preparation/README.md) have no other production caller. | Keep the tool checks beside the tool branch in `libs/models/decisions/handler`. This changes function boundaries, so do it separately from file moves. |
| 1 | [Computer lifecycle](../../libs/computers/lifecycle/README.md) still creates the personal assistant and imports 32 packages. | Move assistant creation to `libs/agents/identity` in the order set by the [migration plan](migration-plan.md#9-assistant-identity). |
| 1 | [Delegated turns](../../libs/models/decisions/native-delegation/README.md) writes `delegation.started` for Conversations from the permission domain. | Supply the check to `libs/conversations/children` and let Conversations append the event. |
| 1 | [Company release for saved routines](../../libs/tools/credentials/routine-release/README.md) keeps rules about Routines in Tools. | Move the run and definition checks to `libs/routines` when the owner reopens the feature. Pass the checked facts to the release. |
| 2 | Conversations and Models, Memory and Models, Models and Tools, and Memory and Tools import each other through different packages. The package graph has no cycle, but a domain cannot be understood alone. | Start with the nine imports from Conversations to Models. Move turn facts that both need to `libs/events/computers/turns` or `libs/authz/turns`. |
| 2 | [Hosted tool capture](../../libs/tools/hosted/capture/README.md) has no production caller. Only a Server test imports it. | Keep it if hosted discovery is next. Otherwise remove it with its test. |
| 2 | [Initial Memory delivery](../../libs/memory/initial-delivery/README.md), [Memory changes](../../libs/memory/changes/README.md), [provider changes](../../libs/models/providers/changes/README.md), [invitations](../../libs/people/invitations/README.md) and Computer lifecycle each hold more than 1,100 lines and several decisions. Their files are now separate, but each package still answers several questions. | Review each by the question it answers. Split invitations into sending and accepting first, because it has the fewest imports. |
| 2 | [Ownership](../../libs/people/ownership/README.md) and [member removal](../../libs/people/main/README.md) still have long files. The stream read check compares both with their version on `main`, so it would report a split as a new read. | Split them once this branch has reached `main`. |
| 3 | `requireSamePause` and `requireRevisions` are identical in [routine-pause.ts](../../apps/server/src/routines/management/routine-pause.ts) and [routine-admin-pause.ts](../../apps/server/src/routines/management/routine-admin-pause.ts). Five management commands repeat the same receipt. | One file under `apps/server/src/routines/management`, then `libs/routines` when it opens. |
| 3 | `requireWakeLive` is identical in [bridge-control.ts](../../apps/server/src/chat/bridge/bridge-control.ts) and [bridge-opening.ts](../../apps/server/src/chat/bridge/bridge-opening.ts). | One file under `apps/server/src/chat/bridge`. |
| 3 | The check that joins the archive and read-position records appears in [Conversations](../../libs/conversations/preferences/src/preference.validators.ts) and in its [projection](../../libs/projections/conversations/preferences/src/conversation-list-state.ts). The cleared account choice appears in Events and Protocol. | Own each combined check in `libs/events` and import it. |
| 3 | `isAssistantCreated` appears in [model admission](../../libs/models/decisions/model-admission/src/decision-context.ts) and twice in provider changes. `refuse` in the routine release repeats [refusal.ts](../../libs/tools/credentials/release/src/refusal.ts). | `libs/events/agents` for the first. Settle the second when the routine rules move. |
| 4 | [service-access.mjs](../../scripts/ci/service-access.mjs) still lists retired `libs/models/main` paths beside the current ones. | Remove the retired entries once no open branch uses those paths. |

The review also returned the [Gateway key and provider check](../../libs/models/decisions/handler/src/decision-internal.ts)
to the permission handler. It was a 33-line package that only the handler imported.

A package with one caller is acceptable when it protects a boundary. For example, the
[credential broker](../../libs/tools/credentials/broker/README.md) has one caller so that nobody
else can request a delivery. The event packages collected by the registry follow the same idea.

## What the first count told us

At [the review snapshot](https://github.com/elewa-git/opencrane-new/tree/1937e7ce3f),
15 of 234 libraries exceeded five files. They held 405 production files and
291 test or fixture files. All 579 application folders met the limit. These
figures measure size. They cannot tell us whether a service runs independently
or whether a member can finish a task on a fresh installation.

The [architecture check](../../scripts/ci/architecture.mjs) counts the whole
library, including its tests and nested folders. A new directory inside
`main/src` leaves the same owner in place. Application folders are counted
separately. Guides, manifests and build settings are outside both counts.

The ordinary check compares each package with the
[migration inventory](../../scripts/ci/baseline.mjs). It can miss growth after
an earlier reduction on the same branch. For example, Models Main had 293
files in the inventory, 250 at
[`269f949c1`](https://github.com/elewa-git/opencrane-new/tree/269f949c1)
and 261 at the snapshot. All three sizes need review.

Run `nice -n 10 npm run audit:architecture` for the current list. The strict
command reports every remaining finding and exits unsuccessfully while any
remain. Use the [workspace graph](workspaces.md) to check which processes
would take on a dependency after a move.

## What belongs together

The figures below are for the same snapshot. The last column gives the
next ownership decision to check with the [domain map](areas.md). The
figures include test helpers, so moving tests out of sight would hide work.

| Library under `libs/` | Source | Tests | What to separate and why |
| --- | ---: | ---: | --- |
| `models/main` | 112 | 149 | Separate provider sign-in and request checks first. The budget writer, approval decisions, key use and Gateway delivery still share callers. Fifteen source files import the budget actor. |
| `projections/main` | 50 | 29 | Keep database access and replay shared. Move the readers for members, providers, audit and Memory to their own owners. Thirty-five source files import the database module and 22 import the runner. |
| `conversations/main` | 57 | 0 | Separate who may join, how a session starts and what happens during a turn. Fourteen files import participation access. Keep the permission check shared. |
| `event-store/main` | 15 | 40 | Separate append and read contracts from the NATS connection. Keep cluster failure and recovery tests together with their fixtures. |
| `tools/accounts` | 43 | 7 | Separate sign-in, account renewal, removal and the views of each profile. Fifteen files share the options type. Give each operation only the settings it uses. |
| `authz/main` | 11 | 17 | Keep permission queries separate from rebuilding grants. Verify that a revoked grant still stops the next write. |
| `events/main` | 18 | 7 | Keep event lookup and parsing shared. The remaining audit, bridge, tool, Memory and routine definitions need domain owners. Preserve every registered name. |
| `people/main` | 24 | 0 | Separate invitations, roles, group membership and removal from the checks that use them. Eight source files import ownership. |
| `handlers/main` | 9 | 14 | Separate queue storage, delivery attempts and upgrade scans. Test that restarting a worker cannot lose a pending job. |
| `auth/main` | 9 | 12 | Separate web sign-in and session checks from the credentials a Computer uses for an authorised command. |
| `tools/catalogue` | 19 | 2 | Separate registration and image checks from displaying permissions and delivering approved tool settings to Gateway. |
| `isolation/main` | 18 | 0 | Separate workload creation, network checks and deployment checks. Only shared process protection belongs with the native launcher. |
| `protocol/main` | 5 | 11 | Move chat and personal connection contracts with the tests that use them. Keep tests spanning several contracts with the journey they exercise. |
| `secrets/main` | 10 | 2 | Separate the provider grant format, private storage and recovery journal. Keep the recorded object name and version stable across a restart. |
| `protocol/models/providers` | 5 | 1 | The sixth file combined two questions. Which models can a connection offer, and which assistants use one? [Provider settings](../../libs/protocol/models/providers/README.md) and [usage](../../libs/protocol/models/usage/README.md) now answer those separately. |

## Order of work

1. Move code with no dependency on the rest of its old package first. Provider
   usage moved this way. Its schema and independent test now have a direct
   import, and the settings package has five files including its test.
2. Separate shared types and checks before moving their callers. Count type
   imports too. The import counts above include both runtime and type imports
   between production files in the same library.
3. Move one responsibility and its tests at a time. Check the old and new
   test lists, direct consumers, image inputs and saved event reads. Remove the
   old export and point callers straight at the new owner.
4. Qualify process changes separately. The [service plan](../../ARCHITECTURE.md)
   requires separate lifetimes for Gateway, Approver and the budget writer.
   Changing a package name cannot establish that one can restart safely while
   the others keep running.
