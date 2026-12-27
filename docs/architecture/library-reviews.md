# Why the remaining libraries need a split

When a member sends a message, one piece of code checks who may read the
conversation. Another checks whether the assistant can spend money. A third
connects to the model. A reader should be able to find each decision without
learning how all three work.

We moved code out of applications faster than we separated the decisions
inside those libraries. Some folders already have names for the different
jobs. They still share a package, its dependencies and its public exports.
Some packages also own tests for several other parts of the product.

## What the count tells us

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
