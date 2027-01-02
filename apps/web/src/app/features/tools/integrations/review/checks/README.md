# Integration review checks

[OpenCrane](../../../../../../../../../README.md) › [Applications](../../../../../../../../README.md) › [Web](../../../../../../../README.md) › [Website startup and styles](../../../../../../README.md) › [Website pages](../../../../../README.md) › [Website features](../../../../README.md) › [Tools](../../../README.md) › [Integrations](../../README.md) › [Reviewing an integration for publication](../README.md) › Integration review checks

**Publishing a shared tool server**

Load a checked catalogue → **Change or lose a reply** → Check what the administrator sees

An administrator may be reviewing a tool server when its tool list changes or a reply goes
missing. These checks act out those moments using simulated server replies. A failure could
mean that choices made for an earlier tool list can be applied to a different one, or that a
late result is handled wrongly.

## What it is responsible for

Start with a checked catalogue and simulate changed or missing replies. Verify that earlier
tool choices cannot be applied to a different revision.

## Main files

The [review cases](review-changes.spec.ts) cover edited settings. The [publication
cases](publication-ready.spec.ts) cover results that arrive after the original request.

## How it connects

Developers run both suites against the real detail page and review controls, with a
controlled response standing in for the server.

Both suites render the [detail page](../../details/README.md) with the real [review
controls](../README.md). A controlled HTTP response supplies each server reply.

## How to run or test it

Run the [integration checks](../../README.md#how-to-run-or-test-it). Include an uncertain
save and a request made after the policy changed.
