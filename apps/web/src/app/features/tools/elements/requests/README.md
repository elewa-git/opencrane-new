# Requests for new tools

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Shared tool controls](../README.md) › Requests for new tools

**Asking for a new tool**

A member submits a request → **An administrator reviews the queue** → The panel shows the decision

A member may need a tool that their organisation does not offer yet. This panel gives them a
place to ask and shows administrators the requests still waiting for a decision.

## What it is responsible for

Show the queue that belongs to this session. Leave the draft and the result of a decision
with the request store.

## Main files

The [panel](addon-requests.component.ts) connects the [form and
list](addon-requests.component.html) to the selected view.

## How it connects

My tools and Integrations share the panel, while the request store keeps the draft and
checks each reply.

[My tools](../../personal/README.md) and [Integrations](../../integrations/README.md) share
this panel. The [request store](../../../../../../state/tools/register/requests/addon-requests.store.ts)
checks each reply.

### Business logic

```mermaid
flowchart TD
  decision{"Is this the administrator view?"} -->|Yes| yesPath["Review outstanding requests"]
  decision -->|No| noPath["Request a tool"]
```

- Each person sees only the queue that belongs to their session.

## How to run or test it

Run the [panel tests](addon-requests.component.spec.ts) for both views, including a refused
request.
