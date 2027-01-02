# Viewing a registered integration

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Integrations](../README.md) › Viewing a registered integration

**Managing apps that assistants can use**

Choose a server from the register → **Review its latest details** → Check the publication result

After choosing a registered server, a person needs its current state in one place. This page
shows the latest connection details, changes to its tools and whether reviewed settings were
published.

## What it is responsible for

Keep the member on the same page while refreshing. When access ends, hide private details
and focus the explanation.

## Main files

The [detail component](integration-detail.component.ts) shows the [current
facts](integration-detail.component.html). [Focus helpers](integration-detail-view.ts)
return the keyboard to a lasting control after a retry.

The screen formats check times, review counts and status announcements from read-only values.
The store keeps the saved policy and decides whether a review can be submitted.

## How it connects

The register opens the page, and the details store decides whether a review can be
submitted.

The [register](../integration-register.component.ts) opens the chosen server. The [details
store](../../../../../../state/tools/details/README.md) reads its policy and follows saved
publication changes.

### Business logic

```mermaid
flowchart TD
  decision{"Does access continue?"} -->|Yes| yesPath["Show the latest details"]
  decision -->|No| noPath["Hide them and explain"]
```

- Refreshing keeps the person on the same page.
- When access ends, private details are hidden and focus moves to the explanation.

## How to run or test it

Run the [detail tests](integration-detail.component.spec.ts) and the [review
scenarios](../review/checks/review-changes.spec.ts) for a stale policy or expired access.
