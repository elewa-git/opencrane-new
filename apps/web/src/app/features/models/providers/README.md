# Models and providers

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Models in the website](../README.md) › Models and providers

**Setting up AI for an organisation**

Save a provider key → **Check it and choose models** → Switch on member chat

Assistants need a working connection to a company that runs AI models before they can answer
anyone. On these pages, owners and admins save a provider key, check it, choose models and
decide who may use them.

## What it is responsible for

- Lists provider connections and their dated saved facts at `/org/models`.
- Guides owners and admins back to [welcome](../../agents/welcome/README.md) after model setup.
  Welcome checks the connection again before opening assistant chat.
- Lets owners and admins connect OpenAI from Spending. A free check confirms the key.
  One paid test needs explicit consent. Models & providers handles shared access,
  key replacement and choosing which connection chat uses.
- Shows one provider's row when opened from an Overview evidence link.
- Creates connections and saves or replaces keys without reading a stored key back.
- Separates reachability checks from a paid model-answer test. Each paid test needs fresh consent. Its charge comes from reported usage. An unknown result keeps further tests locked.
- Selects OpenAI models and shows the jobs using each model and the people, groups or assistants allowed to use it. Model selection is unavailable for Anthropic. Next continues without saving models.
- Sets or moves the member-chat default on a reachable connection with a model answer
  and an enabled chat model. The list points to the right control when a check is
  unfinished or a model needs enabling. The owner can check reachability again after
  a free check finishes without confirming it. Only ready connections offer the pause.
  The switch applies across the organisation. Each chat still needs access and a budget.
- Grants or removes access for one person, group or assistant at a time. A grant is explicit permission; setup uses the same editor for each selected model.
- Shows a connection summary and points the owner to chat setup for that provider. Saved model choices and unresolved access changes keep their required checks available.
- Warns when a shared assistant lacks its own model grant only after a complete check. Missing or still-updating information stays unchecked.

The [table store](../../../../../state/models/providers/README.md) checks grants,
assignments and assistant names together. Access loss stops pending reads
so a late list cannot restore protected details.

Each [access editor](../../../../../state/models/providers/access/model-access.store.ts)
can load more people, groups or assistants. When a reply is lost, the drawer
can check the original request after a reload. During setup each model has its
own editor. The [setup store](../../../../../state/models/providers/access/setup/provider-setup-access.store.ts)
keeps pending changes available when the admin goes back a step.
Saved models stay selected. Removing one requires a check of its existing uses and
a separate review. Failed or unavailable checks cannot allow removal. Pending access
changes keep setup open so the person can still check their original requests.

## Main files

| File | What it does |
| --- | --- |
| `model-registry.component.*`, [setup styles](elements/provider-setup.css) | Draw provider setup, checks, model choices and key replacement. |
| `org-openai-connection.component.*` | Show the organisation’s OpenAI connection in Spending. |
| [Provider controls](elements/provider-controls.ts) | Forward key and consent input, return keyboard focus and stop pending requests on exit. |
| [Setup stores](../../../../../state/models/providers/README.md) | Check access, save keys and look up pending changes for Models and Spending. |
| [Provider requests](../../../../../state/models/providers/requests/provider-api.ts), [display rules](../../../../../state/models/providers/setup/provider-display.ts) | Read checked provider replies and explain saved facts. |
| `provider-chat.component.*` | Choose the chat default and switch on calls with the [chat store](../../../../../state/models/providers/chat/provider-chat.store.ts). |
| `model-access-editor.component.*` | Choose an audience, change one permission and check its result. |
| `provider-setup-access.component.*`, `model-table.component.*` | Show setup outcomes and current model uses and access. |

## How it connects

The server stores the key, manages the checks and records permission changes. The welcome
page checks the connection again before opening assistant chat.

[Organisation](../../organisation/README.md) supplies navigation, and [Spending](../spending/README.md)
handles budgets. [Shared controls](../../../elements/README.md) supply fact cards.
[Protocol](../../../../../../../libs/protocol/models/providers/README.md) checks provider replies.
[The server](../../../../../../server/README.md) stores keys and performs checks and permission changes.
Access-request references can survive reload without storing names. Access loss clears them
and protected page details. [Detailed notes](../../../../../README.robot.md#model-access-editor)
explain confirmation and paging limits.

Browse [all website pages and shared controls](../../../README.md).

### Business logic

```mermaid
flowchart TD
  decision{"Is the connection ready?"} -->|Yes| yesPath["Allow chat default"]
  decision -->|No| noPath["Point to missing check"]
```

- A free check shows whether a provider can be reached. A paid test of a model's answer
  needs fresh consent each time, and an unknown result keeps further tests locked.
- Models can be selected for OpenAI, while model selection is unavailable for Anthropic. An
  admin can continue without saving any models.
- The member-chat default needs a reachable connection, a model answer and an enabled chat
  model. Its switch applies across the organisation, though each chat still needs access and
  a budget.
- Access is granted or removed for one person, group or assistant at a time. If a reply is
  lost, the original request can be checked after a reload.
- Removing a saved model requires a check of its existing uses and a separate review. A
  failed or unavailable check cannot allow removal.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/models/providers/**/*.spec.ts'
```
