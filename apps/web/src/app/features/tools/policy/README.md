# Tools and access

This folder shows Tools & access for a registered tool server. Admins choose whether a tool runs automatically, asks the person first or stays blocked, then review who can use the integration.

## What it is responsible for

- Opens `/org/integrations/<server>/tools` and shows current tool definitions and rules.
- Offers Allow automatically, Ask and Block, and explains why a tool must stay blocked when a zero cost or a description of its effects cannot be confirmed.
- Saves individual rule changes and shows conflicts when saved settings changed elsewhere.
- Adds or removes access for one named person or assistant before or after publication. Both need a grant, meaning explicit permission, before tools can be used.
- Checks each saved permission and the current audience before offering review. Draft permissions give no access before publication, when reviewed settings are sent to the AI gateway.
- Checks that an assistant belongs with the selected person before offering an access-explanation link.
- Clears protected details on access refusal and retains original references for unresolved checks, including after reload.

If a tool-rule save reply is lost, Check status reads the saved modes before another
action is offered. It never sends that save again. Each initial permission change
waits for both its saved result and permission updates before it is shown as complete.

## Main files

| File | What it does |
| --- | --- |
| [Audience styles](tool-audience.component.css) | Adapt the shared access editor to the tool selection controls. |
| [Tool rules](rules/README.md) | Show tool rules and forward changes to the [policy store](../../../../../state/tools/policy/tool-policy.store.ts). |
| [Policy choices](../../../../../state/tools/policy/tool-policy-choices.ts) | Keep choices tied to the current tool list. |
| `tool-audience.component.*` | Choose people and assistants, save access and link to explanations. |

## How it connects

[Add an integration](../installation/README.md) leads here after remote discovery.
[Integrations](../integrations/README.md) supplies comparison, final review and publication.
[The server](../../../../../../server/README.md) saves settings and applies permission checks.
The screen and [policy store](../../../../../state/tools/policy/tool-policy.store.ts)
share the [tool and mode types](../../../../../state/tools/policy/tool-policy.types.ts)
from the checked policy reply. The store keeps a draft with its current tool version.
A saved mode needs a reply that includes the updated policy. The
[audience store](../../../../../state/tools/access/tool-audience.store.ts) keeps
the original permission reference until it has checked the resulting audience.
The picker uses the [same grant choices](../../../../../state/access/README.md) as model access.
Group audience choices are unavailable in this editor.

Browse [all website pages and shared controls](../../../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/tools/policy/**/*.spec.ts'
```
