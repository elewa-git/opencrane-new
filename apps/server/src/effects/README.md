# Effects

This folder lets owners and admins inspect AI and tool calls whose cost or delivery needs checking. It provides the requests used to review a reported charge and record a supported resolution when the outcome is uncertain.

## What it is responsible for

- Lists saved call records and returns the details of one call.
- Recovers the original saved resolution after a reply is lost.
- Ask [Models](../../../../libs/models/main/src/budgets/settlement/effect-access.ts)
  to check owner or admin access after loading the requested records.
- Accepts a resolution only from this website and the browser session that read the call.
- Passes resolution checks and saving to the shared spending code.
- Tells browsers and caches not to store spending replies.

OpenCrane charges a call when usage is reported. A call whose delivery is
uncertain needs evidence before it can be marked as free. Conflicting reports
keep the call open for review. An admin can record zero cost if the evidence
shows the call was never sent. Saved results survive a restart and rebuilding
the read tables.

History loads before the short final write access check. A removed admin receives no spending records, and a lost permission check cannot authorise a resolution.

A resolution receipt identifies the saved change, its resolver, time and recorded amount.
It does not prove that settlement finished or an outside action succeeded. Only current
owners and admins can read it. Missing or unavailable receipts never allow a resend.
Receipt reads check access after loading, including failed loads, and start no work.

## Main files

| File | What it does |
| --- | --- |
| [routes.ts](routes.ts) | Handles call lists, detail, original receipts and protected resolutions. |

## How it connects

The [server](../../README.md) registers these requests. [Integrations](../integrations/README.md) supplies shared organisation request settings. [The models library](../../../../libs/models/README.md) reads and resolves saved calls. The [provider routes](../providers/README.md) use their settled state before switching provider operation.

Browse [all server entry points and request handlers](../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/administration/effect-change.test.ts
```
