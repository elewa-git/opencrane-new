# Which models a connection enables

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Model use in the browser](../README.md) › Which models a connection enables

**Setting up AI models**

Connect a provider → **Test the model** → Grant access separately

Connecting an AI provider leaves an organisation with more to decide, including who may use
each model. This part of the website guides owners and admins through keys, tests and
access. For example, it can show that a shared assistant lacks the grant it needs.

## What it is responsible for

- Check provider replies and keep an uncertain paid check separate from a recorded answer.
- Check one grant or removal at a time and remember the request until its result is clear.
- Match enabled models to providers, tasks and current grants.
- Show which shared assistants use a model without their own grant.
- Treat an incomplete check as missing information. Never guess a name.

## Main files

The [Models screen](model-registry.store.ts) and the
[OpenAI panel in Spending](org-openai-connection.store.ts) each own a store.
Both use the [same setup steps](setup/provider-setup.types.ts) and request code.
The [page store](provider-page.store.ts) reads the list and clears protected
details on access loss. Each page has [its own setup state](visit/README.md)
with private signals for the current visit. The [list helpers](setup/provider-list.ts) replace a changed
row and restore outstanding checks for that revision. The [key store](provider-key-changes.store.ts)
distinguishes the first save from a replacement. The [checks](provider-checks.store.ts)
use up consent before sending a paid test. A lost reply keeps the original
command locked until the server confirms the outcome.
For a provider, key, model selection or access change, the
[progress check](../../projections.ts) waits for both saved content
and access to reflect the change. Each caller still checks its own
operation and revision or grant details.

[Provider requests](requests/provider-api.ts) read the list and the current registry.
They submit [provider commands](requests/provider-command.types.ts) and check the
original reference after an interrupted request. A [failed reply](requests/provider-api.types.ts)
keeps its HTTP status when available. A missing price stops a paid test
without treating the refusal as a signed-out member. The setup stores keep
an unconfirmed command for a status read. Session loss clears all private
data. A definite refusal ends the attempt without resending it.
[Display rules](setup/provider-display.ts) distinguish a saved key, a reachable
provider and a model that has answered a test. An unfamiliar provider status
uses the [fallback label](setup/provider-display.spec.ts) even when its name
matches a property of a JavaScript object.

Each [chat store](chat/provider-chat.store.ts) keeps the selected model and
unconfirmed command for one provider. The [chat routes](chat/provider-chat.types.ts)
need different positions for a choice, a pause and a switch to managed calls.
Closing a row stops its requests. A lost reply needs a status check before
another command can start.

The [access store](access/model-access.store.ts) keeps the selected person, group
or assistant with the model and grant list that the admin reviewed.
An unrecognised conflict uses the general message about changed grants.
An uncertain save keeps its original reference. The [recovery code](access/model-access-recovery.ts)
checks the [stored fields](access/model-access.types.ts) before the drawer looks
up the result. It never saves names or a request body in browser storage.

One [setup store](access/setup/provider-setup-access.store.ts) remembers the latest
result for each recipient on each model. A change still awaiting confirmation
keeps that model selected. Going back a step keeps the editors open.

The [table store](table/model-table.store.ts) reads the grants for each model,
the model assignments for each provider and the list of shared assistants.
The [check results](table/model-table.types.ts) distinguish a missing list
from one that was read successfully and has no entries.
The [provider types](requests/provider.types.ts) describe connections and task choices.
The editor and table use the [same checks](table/model-usage.ts) to count current
grants and show tasks in registry order.

## How it connects

The Models screen and the OpenAI panel in Spending use the same steps, with separate setup
details for each page.

[Provider controls](../../../src/app/features/models/providers/elements/provider-controls.ts)
keep the dialog’s focus and browser navigation on the page. The stores expose
read-only signals for progress, consent and the saved facts.

The [model table](../../../src/app/features/models/providers/table/model-table.component.ts) supplies the
enabled connections and the registry for this visit.
[Provider replies](../../../../../libs/protocol/models/providers/README.md) and
[model usage](../../../../../libs/protocol/models/usage/README.md) check responses
from [Server](../../../../server/README.md). A refusal stops the
other reads and clears protected information. Closing the access editor
checks just the model that the person was editing.

### Business logic

```mermaid
flowchart TD
  decision{"Do the person and assistant each have a grant?"} -->|Yes| yesPath["Continue to the remaining checks"]
  decision -->|No| noPath["Add each missing grant separately"]
```

- A person and a shared assistant both need access before they can use a model together.
- A paid test needs fresh consent, and a missing price stops it.
- A lost reply keeps the original request locked until its outcome is known.
- An incomplete check is shown as missing information.
- Losing access clears private details.

## How to run or test it

The table and its requests use the same selection. A model appears once
in registry order when an OpenAI connection enables it. A failed assignment
check leaves the assistant warning unavailable. The grant list can still load.

The [request tests](requests/provider-api.spec.ts) check refusals, missing prices and
lost replies. They check that a change goes to the server only once.
The [access tests](../../../src/app/features/models/providers/access/model-access-editor.component.spec.ts)
check paging, lost replies, stale requests and recovery after a reload.
The [setup tests](../../../src/app/features/models/providers/access/setup/provider-setup-access.component.spec.ts)
check independent changes to two models and clearing details on access loss.
The [table tests](../../../src/app/features/models/providers/table/model-table.component.spec.ts) check
incomplete results, refusals during refresh and the return to the selected row.
Run them from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/models/providers/**/*.spec.ts' --include='../state/models/providers/**/*.spec.ts'
```
