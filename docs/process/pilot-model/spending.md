# Packaged spending and log checks

[Spending and credential checks](https://github.com/elewa-git/opencrane-new/issues/1199)
on 15 December 2026 UTC. The local runs used the development host. No paid
requests were made. The cost of these checks was **0 euro cents**.

## Browser driver and container logs

**PASS** on [f72cfe9a4](https://github.com/elewa-git/opencrane-new/commit/f72cfe9a4b4b33d094cf2b2de6bc42f8b3966c8f).
Run the following command with Node 22 and Chromium.

```sh
nice -n 10 node --experimental-strip-types --test --test-concurrency=2 \
  infra/package/browser-capture.test.ts infra/package/journey-*.test.ts
```

The [browser fixture](../../../infra/package/journey-budget-observations.test.ts)
runs the spending driver with controlled responses. With a starting balance of
7 cents, Spending showed 8 cents after the desktop turn and 9 after the phone turn.
The driver rejected a wrong tariff, a different increase in spending, a ceiling
equal to spending and a provider request after refusal. Each rejected case
failed at the expected check. The driver lowers the ceiling after a completed turn.

The [log fixture](../../../infra/package/journey-provider-artifacts.test.ts)
reported two restarts between three inspections. The check read each earlier log
for both a regular and an initialisation container. It refused a key in the
first instance, a missing required pod, an unavailable log, two restarts between
inspections and a restart during a scan. The pod and log replies were simulated.

**PASS** with the [server replacement fix](https://github.com/elewa-git/opencrane-new/commit/327bffdf8464c63afda8f98bfa209b8c39b6e605).
The same command ran 128 checks. All passed. The 30 log checks also passed
separately with the fixture requiring the wait for deletion. The fixture
recorded two restarts just after the last inspection. The conflicting deletion
failed and the next inspection refused the gap. Removing the UID, the resource
version or the wait in memory, one at a time, broke the tests.

A local HTTP fixture received two conditional requests through the driver's
command helper and kubectl v1.37.1 with an empty kubeconfig. Both matched
the inspected server UID and resource version. A simulated HTTP 409 stopped
the test before the wait. HTTP 200 reached the simulated wait. No cluster
was contacted during these checks.

## When a completed call takes spending over the limit

**PASS** for seven selected [gateway tests](../../../tests/integration/models/gateway/test/gateway.test.ts).
The gateway code and tests match [421d7beee](https://github.com/elewa-git/opencrane-new/commit/421d7beeea35677d96ed8bde7a968d9b2e134f00).
These tests used AgentGateway, disposable storage and a stand-in provider.

```sh
nice -n 10 node_modules/.bin/vitest run libs/models/test/gateway.test.ts \
  -t 'charges the full receipt|admits concurrent small calls' --maxWorkers=1
```

The completed call returned HTTP 200. Its usage cost 115 simulated cents against
a limit of 2 cents. The next call returned HTTP 402. Only one call reached the
stand-in. After recovery, processing the same receipt again left spending at
115 cents and the reserved amount at 0 cents. This held for daily, global,
paying group and assistant limits.

## Fresh installation and paid provider

**NOT RUN** in this receipt. A previous [fresh stand-in run](../work-pilot-1110-s2/journey.md)
used an earlier version. The browser fixtures do not establish how a cluster
retains logs. Before a paid test, verify the balance remaining from the shared
500-cent allowance and the provider's spending limit. No remaining amount was
assumed or deducted for these local checks.
