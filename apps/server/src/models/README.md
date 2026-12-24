# Models

This folder lets owners and admins choose who may use each AI model. It serves the access lists, offers suitable people, groups and assistants, and saves one access change at a time.

## What it is responsible for

- Returns bounded current effect states with original payers and reported charges.
- Returns bounded saved effect records separately from current effect state.
- Returns bounded call spending pages to current owners and admins, optionally by original UTC month.
- Lists saved model grants and suitable recipients from the same customer installation.
  [Models](../../../../libs/models/main/src/admission/access-projection.ts) reports
  whether the list has caught up with recent changes.
- Gives or revokes one [grant](../../../../GLOSSARY.md#grant), a saved permission for a person, group or assistant.
- Checks the original request when a save reply is lost.
- Reports read-table progress separately from permission progress.
- Supplies handlers for model grants, tool access and web settings to [Admin](../../../../libs/admin/permissions/README.md).

Admins can revoke a departed person's grant. Revoking access that is already absent saves no change. A repeated request cannot report a different or unsaved change as saved. Provider choices and configured uses remain unavailable where the necessary records do not exist. These lists describe saved access; they do not approve an individual AI call.

## Main files

| File | What it does |
| --- | --- |
| [access-routes.ts](access-routes.ts) | Connects the permission routes to Server and reads model grants and candidates. |
| [budget-choices.ts](budget-choices.ts) | Ask [Models](../../../../libs/models/main/src/budgets/budget-choices.ts) which groups and assistants an administrator can give a spending limit. Check access before returning a page. |
| [current-effects.ts](current-effects.ts) | Reads current effect pages and checks finance access. |
| [spending-effects.ts](spending-effects.ts) | Reads saved effect records and checks current finance access. |
| [spending.ts](spending.ts) | Reads call spending and checks current finance access. |
| [access-changes.ts](access-changes.ts) | Saves model grants and reports uncertain outcomes with [Models](../../../../libs/models/main/src/admission/access-change-errors.ts). |

## How it connects

The [server](../../README.md) registers these requests. [Providers](../providers/README.md) manages provider accounts and model choices. [Integrations](../integrations/README.md) owns tool access; [egress](../egress/README.md) owns destination changes. Shared [models code](../../../../libs/models/README.md) checks AI calls and spending.

[Models](../../../../libs/models/main/src/budgets/accounting/README.md)
checks the signed position, reads the spending tables and selects the public
fields for each report. Server checks current Owner or Admin access after
every lookup, including a failed request for another page. A valid continuation
alone never gives a reader access.

### Not done here

The running models process starts in [models-main.ts](../models-main.ts), outside this folder. It starts the AI gateway and checks each call against permissions, tool rules and budgets.

Browse [all server entry points and request handlers](../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/model-access.test.ts
nice -n 10 npm test -- apps/server/test/spending.test.ts \
  apps/server/test/spending-effects.test.ts apps/server/test/current-effects.test.ts
```
