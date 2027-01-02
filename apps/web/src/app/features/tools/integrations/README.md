# Integrations

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Tools](../README.md) › Integrations

**Managing apps that assistants can use**

Find a registered server → **Review its tools and settings** → Publish and check the result

An outside app can change its tools after it has been registered. This area helps admins
spot those changes, review them and see why a person and assistant have access. They can
also limit web requests to named domains.

## What it is responsible for

- Opens the [app search](../installation/README.md) for a new integration.
- Searches and filters the register at `/org/integrations`, and opens each server's details.
- Separates installed, connected, allowed-for and assistant-availability facts. Missing information stays unavailable; a tool mode alone grants nobody access.
- Compares saved tool lists on the changes page, including field types, limits and full definitions. Missing comparisons block review; expired checks and changed tools keep calls paused.
- Marks servers that need each member's personal key and names their read-only account check.
- Sends reviewed settings to the AI gateway, the service that passes on AI calls. This is called publication. Calls wait for its acknowledgement; publication adds no grants and restores no old approvals.
- Keeps the original publication reference for checks after reopening. Older replies cannot replace a newer result or newer tool settings.
- Explains a named tool's person permission, assistant permission and account state. An incomplete check stays unknown and does not promise that a call can run.
- Keeps dated details during temporary read failures, but clears protected data when access is refused.

A later tool change can be reviewed even when an older publication still has a saved
reference in the browser. The page checks that original change first. A reply that
matches it can release the reference when it belongs to an older set of tool settings.
An uncertain publication for the current settings still needs Check status.

Refresh keeps the page and keyboard focus in place. A failed tool-policy read has a
visible notice; earlier comparison rows keep their last successful check time.
Publication and its result use a short status card, with Check status near the top
when the result is uncertain.

## Main files

| File | What it does |
| --- | --- |
| [Register](integration-register.component.ts) and [details](details/README.md) | Draw the list, details, tool comparison and publication status. |
| [Web access](web/README.md) | Review and change the domains allowed for web requests. |
| [Access notice](../elements/integrations-access-lost.component.ts) | Show a refusal when permission ends. |
| [Review](review/README.md) | Confirm the current settings and audience. |
| [Review and publication](../../../../../state/tools/README.md) | Compare tools, keep command references and check saved results. |
| [Access explanation](explanation/README.md), [setup steps](../elements/steps/add-flow-steps.component.ts) | Explain access and show progress through setup. |

## How it connects

Server supplies the saved facts and publishes reviewed settings to Agent Gateway, which
forwards permitted tool calls.

### Business logic

```mermaid
flowchart TD
  decision{"Has the gateway acknowledged the settings?"} -->|Yes| yesPath["Publication is confirmed"]
  decision -->|No| noPath["Calls keep waiting"]
```

- Changed tools and expired checks keep calls paused, and a missing comparison blocks
  review.
- Calls wait for the gateway to acknowledge publication, which adds no grants and restores
  no old approvals.
- An uncertain publication for the current settings must be checked through its original
  reference.
- A blank web access list allows every domain, and the gateway checks each request and
  redirect.
- Temporary failures keep dated details visible, while refused access clears protected data.

<details>
<summary>Technical details</summary>

This folder shows the outside tool servers registered with OpenCrane. Admins can find a server, inspect its status, review changed tools, name a personal-key identity check and check why a person and assistant have access.

The Web access setting lets admins restrict web requests to named domains. Leaving
it blank allows every domain. The gateway checks each request, including redirects.

[Organisation](../../organisation/README.md) supplies navigation.
The [detail store](../../../../../state/tools/details/integration-detail.store.ts)
loads a server's rules and checks the saved review before publication.
[Protocol](../../../../../../../libs/protocol/tools/publication/src/tool-publication.ts)
checks the evidence that those exact rules have taken effect.
The [register store](../../../../../state/tools/register/integration-register.store.ts)
keeps search text and filters with the current list. The
[tab helper](../../../elements/tabs/README.md) keeps the selected filter and keyboard
focus together. The
[web access store](../../../../../state/tools/access/web/web-domains.store.ts) checks the
saved revision before another edit. The
[explanation store](../../../../../state/tools/access/tool-access-explanation.store.ts)
checks the person, assistant and tool against the reply. The page uses
[member access types](../../../../../state/people/members/members.types.ts) for the
same grants shown on a person's profile. The
[confirmation store](../../../../../state/tools/publication/initial-review-confirmation.store.ts)
requires a fresh acknowledgement each time the first review opens.
[Add an integration](../installation/README.md) registers servers; [Tools & access](../policy/README.md)
sets tool rules and initial permissions. [Models](../../models/providers/README.md) uses the same
[fact cards](../../../elements/integrations/integration-facts.component.ts).
[The server](../../../../../../server/README.md) supplies all saved facts and performs publication.

Browse [all website pages and shared controls](../../../README.md).

</details>

## How to run or test it

The [register test](integration-register.component.spec.ts) checks the arrow keys,
Home and End while the initial read is still pending.

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/tools/integrations/**/*.spec.ts'
```
