# Web access settings

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Integrations](../README.md) › Web access settings

**Controlling where web requests can go**

Open the saved settings → **Edit the allowed domains** → Apply the rule to requests

An organisation may want its assistants' web requests to reach only sites it has chosen.
Here an administrator can see the current list of domains, change it and save it.

## What it is responsible for

Explain that a blank list allows every domain. Show a conflict if the settings changed
before the administrator saved this list.

## Main files

The [editor](web-domains.component.ts) opens the saved settings and the
[form](web-domains.component.html) collects the domain names.

## How it connects

The web domain store checks and saves the list, then the gateway applies the resulting rule
to requests and redirects.

The [web domain store](../../../../../../state/tools/access/web/web-domains.store.ts) checks and
saves the revision. The gateway applies the resulting rule to requests and redirects.

### Business logic

```mermaid
flowchart TD
  decision{"Does the list name any domains?"} -->|Yes| yesPath["Only those domains are allowed"]
  decision -->|No| noPath["Every domain is allowed"]
```

- A blank list allows every domain, and the screen explains this to the administrator.
- If the settings changed before the administrator saved, the screen shows a conflict.

## How to run or test it

Run the [editor tests](web-domains.component.spec.ts) and [save
checks](../../../../../../state/tools/access/web/web-domains.store.spec.ts) for an invalid domain
and a changed revision.
