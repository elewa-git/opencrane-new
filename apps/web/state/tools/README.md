# Tool requests and drafts

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Tool requests and drafts

**Connecting and using tools**

Find a tool → **Review its access** → Publish or connect it

Before a tool can be used, it may need to be found, registered, reviewed and connected. This
part keeps each request beside its latest reply while administrators manage the
organisation's tools and members manage their own.

## What it is responsible for

- Keep the selected address or package with the form that owns it.
- Check a registration whose reply was lost before offering another attempt.
- Keep older search results and package checks from replacing newer choices.
- Discard private details when a current request loses access.

## Main files

| Store | What it does |
| --- | --- |
| [Register API](register-api.ts) | Checks rows and read times for both screens. |
| [Register address](register-address.ts) | Keeps each server ID in one path segment for installation, access, policy and publication. |
| [Request names](tool-request.types.ts) | Identifies a failed read, save or status check without recording private inputs. |
| [Approval cards](approvals/README.md) | Keeps the decision for a single tool call with the conversation that requested it. |
| [Registry search](installation/registry-search.store.ts) | Cancels a lookup when the name changes and lists exact names first. |
| [Remote installation](installation/mcp-install.store.ts) | Keeps an unresolved address in the current tab and checks discovery. |
| [Package installation](installation/hosted-install.store.ts) | Follows the original command ID and shows when package checks expire. |
| [Register](register/integration-register.store.ts) | [Filters](register/integration-filters.ts) the saved list and keeps dated results on a failed refresh. |
| [Web access](access/web/web-domains.store.ts) | Saves the exact domain list against the revision the administrator read. |
| [Add-on requests](register/requests/addon-requests.store.ts) | Keeps a member's draft and separates personal requests from the admin queue. |
| [Audience](access/tool-audience.store.ts) | Checks membership and follows the original permission change. |
| [First review](publication/initial-review-confirmation.store.ts) | Requires current permissions and an acknowledgement before publication. |
| [Explanation](access/tool-access-explanation.store.ts) | Checks a person and assistant together for a named tool. |
| [Details and changes](details/integration-detail.store.ts) | Loads a server before its tools and checks review before publication. |
| [Tool rules](policy/tool-policy.store.ts) | Keeps each edit with its revision and checks uncertain saves without resending them. |
| [Chat notice](personal/personal-connection-notice.store.ts) | Clears old connection names on an assistant change and checks again when the tab regains focus. |
| [My tools](personal/my-tools.store.ts) | Keeps the chosen app, name search and open permissions panels for this visit. |
| [Saved connections](personal/connections/tool-connections.store.ts) | Checks a profile and follows an uncertain revocation by its original reference. |
| [Key](personal/credentials/personal-key.store.ts) | Checks the saved profile before offering an explicit selection. |
| [Provider sign-in](personal/oauth/personal-oauth.store.ts) | Expires the consent link and checks the original profile on return. |
| [Assistant choices](personal/credentials/key-assistants.store.ts) | Checks the original change before refreshing the allowed assistants. |
| [Tool permissions](personal/tool-permissions.store.ts) | Saves one mode against its last revision and hides uncertain choices until reload. |

The [comparison](comparison/tool-changes.ts) checks what changed between tool lists.
[Protocol](../../../../libs/protocol/tools/definitions/README.md) checks the
saved definition before comparison. Web then compares [saved values](comparison/tool-review-value.ts)
by field name and keeps the
order of items in arrays. Reordering fields alone does not change a schema.
[Policy choices](policy/tool-policy-choices.ts) keep each mode with its tool revision.
The [policy types](policy/tool-policy.types.ts) take the available modes from the checked
reply. A review also includes the name and digest of the exact tool definition.
The [review command](publication/review-command.ts) records the exact definitions reviewed.
A saved review does not by itself publish the tools. The page checks the
[original reference](publication/publication-reference.ts),
[its identifier check](../../../../libs/protocol/record/ids/README.md) and the
[gateway reply](../../../../libs/protocol/tools/publication/src/tool-publication.ts).
It lets a person review a newer policy when the
[previous publication](publication/publication-ready.ts) belongs to an older revision.

[Integration facts](details/facts/integration-facts-map.ts) and [status messages](details/integration-status.ts)
keep installation, connection and access separate. The
[fact tests](details/facts/integration-facts-map.spec.ts) and [comparison tests](comparison/tool-changes.spec.ts)
check how missing information affects the review.

The [list states](personal/my-tools.types.ts) tell both pages when to keep a dated
list during a failed refresh and when a refusal must clear the rows.

[App shortcuts](register/featured-apps.ts) match personal tools by name. A member
can search for a suite or one product without changing which tool they open.

[Sign-in permissions](personal/oauth/oauth-scopes.ts) label known scopes and flag write
access before a member decides whether to continue.

## How it connects

The installation, register, tool rule, personal connection and chat request screens use it
to hold drafts and show results for each visit.

The [installation stores](installation/README.md) keep the registry search
and both kinds of registration with their drafts.
The [installation screens](../../src/app/features/tools/installation/README.md),
[register](../../src/app/features/tools/integrations/README.md),
[tool rules](../../src/app/features/tools/policy/README.md),
[personal connections](../../src/app/features/tools/personal/README.md) and
[request panel](../../src/app/features/tools/elements/README.md)
create these stores for each visit. They forward form values and manage
keyboard focus. [Protocol](../../../../libs/protocol/tools/installation/README.robot.md)
checks the replies. [Server](../../../server/src/integrations/README.md)
checks the source and records a registration. No saved registration gives
a person or assistant permission to use the tools.

### Business logic

```mermaid
flowchart TD
  decision{"Was the reply lost?"} -->|Yes| yesPath["Check original request"]
  decision -->|No| noPath["Show the checked result"]
```

- Registering a tool gives nobody permission to use it.
- Publication requires a review of current permissions, and a saved review does not publish
  the tools by itself.
- A lost registration reply is checked before another attempt is offered.
- A refused current request discards private details.

## How to run or test it

Run the [installation](installation/installation.store.spec.ts),
[register](register/register.store.spec.ts), [server address](register-address.spec.ts), [access](access/access.store.spec.ts),
[detail](details/integration-detail.store.spec.ts), [personal connection](personal/credentials/personal-key.store.spec.ts),
[assistant choice](personal/credentials/key-assistants.store.spec.ts), [revocation](personal/connections/tool-connections.store.spec.ts)
and [policy tests](policy/tool-policy.store.spec.ts)
from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/tools/**/*.spec.ts'
```
