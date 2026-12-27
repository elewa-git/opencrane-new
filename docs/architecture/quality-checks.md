# How to check an OpenCrane change

Run `nice -n 10 npm run quality` from the repository root after installing the
locked dependencies. It runs each independent source check, the workspace
compilers, event catalogue comparison and CI tool tests. A failure leaves the
other results visible and makes the final command fail. GitHub Actions runs
these steps in the [CI workflow](../../.github/workflows/ci.yml). The job
summary records failures and skipped steps.

| When | Command from the root |
| --- | --- |
| Editing a guide or a dependency diagram | `nice -n 10 npm run quality:docs` |
| Checking a source change | `nice -n 10 npm run quality` |
| Looking for existing issues before splitting a domain | `nice -n 10 npm run quality:strict` |
| Testing the CI tooling | `nice -n 10 npm run quality:tools` |
| Checking source, building Web and running Angular and root tests | `nice -n 10 npm run quality:full` |

The full run needs [local test services and images](../../scripts/ci/README.md).
Keep it separate from live-view qualification. CI also checks shipped dependencies,
image sources, package installation scripts and browser fixtures. A local source
pass says nothing about steps that were skipped.

## Reading the result

A pull request compares the proposed source with its base commit. A push to
main compares with the commit before the push. For local work, the
[comparison rules](../../scripts/ci/README.robot.md#comparing-new-quality-rules)
describe the merge base and the first inventory for this migration.

The job summary shows **Outstanding** and **Blocking** counts for architecture,
Angular, types, domain values, syntax and public JSDoc. A library with eight
files counts as one oversized library. Expand **Oversized app folders and
libraries** to see all groups over five files, largest first. Split app
folders by responsibility. Review each listed library with its callers.
New or growing groups block the change. Run
`nice -n 10 npm run lint:architecture` to see the same table locally.
The [library review](library-reviews.md) separates tests from production code
and shows why an existing finding can still need a split.

Some rules compare each new finding with its previous location and owner.
Deleting a problem in one module cannot pay for a new one elsewhere. The
strict command reports the remaining inventory, including old findings, and
exits unsuccessfully while any remain. A green comparison leaves that work
open. The package guide check applies to every workspace on every run.
Web and Protocol must pass all their compiler checks without exceptions.

## Choosing the right evidence

| Question | Automated checks | What to verify in review |
| --- | --- | --- |
| Can a reader find the owner? | `lint:architecture` counts each library and each registry test package recursively. It counts app folders separately. It flags a sixth file, further growth and forwarded exports. `lint:deps` checks package entry points, import order and cycles. | Check the [domain map](areas.md). Split an oversized app folder. Review a library above five files with its responsibilities and callers. Keep a domain's main package beside its subdomains. |
| Does the graph match the code? | `lint:architecture` checks that each OpenCrane package loaded at runtime appears in its caller's dependencies. `lint:workspaces` compares the [saved graph](workspaces.md) with npm manifests. `lint:deps` checks dependency rules and cycles. | Review computed imports by hand. Run `npm run docs:workspaces` after a manifest change. Review the diff and update the [runtime diagrams](../../ARCHITECTURE.md) when traffic changes. |
| Who can start a service or call it? | `lint:architecture` checks listener and worker starts, process control, child processes, static npm launch commands, known private URLs, launch functions, MCP calls, signed Memory preparation and the owners of personal key checks. `lint:deps` restricts permission handlers and Approver imports. | Trace wrappers and dynamic addresses. Test refusal from an unauthorised caller and prove separate scaling with the [deployment checks](migration-plan.md#cross-replica-checks). |
| Does a component own state or make requests? | `lint:angular` inspects component names, resources, features, elements, store locations and signal use. `lint:web-requests` checks request APIs. | Keep UI in Web, local state in a domain store and response validators in Protocol. Test stale replies, refusals and lost responses. |
| Are request and reply types trustworthy? | `lint:style`, `lint:style-contracts`, `lint:web-types` and `lint:protocol-types` inspect explicit and inferred types, unsafe return values, collections, promises and schemas. ESLint checks unsafe calls and arguments. | Validate untrusted values at the boundary. Check the actual domain fields when a generic parser accepts a validator. Test malformed data and preserve the cause of failures. |
| Does each decision have one definition? | `lint:style-contracts` finds hard-coded values in reply types, comparisons, assignments, defaults, cases, schemas, signal writes and Angular template actions. | Check who owns each value, including limits, money units, refusal reasons and reused messages. Keep independent wire examples. Check for missed aliases and computed values. |
| Can someone understand and run the module? | `lint:readmes` checks folder guides. `lint:guides` checks technical companions, Mermaid syntax, npm script names, examples and OpenCrane imports. `lint:links` checks local links. `lint:jsdoc` checks file introductions and declarations. | Follow a real request and check every diagram and business rule. Verify examples and prerequisites. Review how well the [guide](../process/standards.md#readme-standard) explains the purpose, callers, infrastructure and outcomes in plain UK English. |
| Is the code easy to change? | `lint:code`, `lint:debt`, `lint:typescript` and `lint:unused` check size, complexity, style, exceptions and dead code. `npm run audit:functions` reports possible duplicate implementations. | Review whether similar code makes the same decision, including its failure and access rules. Keep one owner and remove obsolete paths. |
| Can the silo replay the change? | `lint:reads`, `lint:event-writers` and `check:events` check whole-stream reads, event writers and the [catalogue](events.md). | Test one conditional append, refusal after access changes, idempotent retries and rebuilding the affected tables. Check that SQL contains no business decisions. |
| Can the change ship? | `lint:docs`, `lint:changelog` and `check:package-licences` check process records, release notes and reviewed dependencies. CI verifies test selection across shards. | Check the actual image digest and licence review. Confirm a fresh installation with the intended user journey and record anything still untested. |

Counts include implementation, type and test files, templates and styles.
Required guides, manifests, data and build settings do not count towards five.
See the [implementation details](../../scripts/ci/README.robot.md#architecture-inventory)
and the [engineering standard](../process/standards.md) for review criteria.
