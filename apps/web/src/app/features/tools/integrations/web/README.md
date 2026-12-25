# Web access settings

Let an administrator check and change which domains web requests may reach.

## What it is responsible for

Explain that a blank list allows every domain. Show a conflict if the settings changed
before the administrator saved this list.

## Main files

The [editor](web-domains.component.ts) opens the saved settings and the
[form](web-domains.component.html) collects the domain names.

## How it connects

The [web domain store](../../../../../../state/tools/access/web/web-domains.store.ts) checks and
saves the revision. The gateway applies the resulting rule to requests and redirects.

## How to run or test it

Run the [editor tests](web-domains.component.spec.ts) and [save
checks](../../../../../../state/tools/access/web/web-domains.store.spec.ts) for an invalid domain
and a changed revision.
