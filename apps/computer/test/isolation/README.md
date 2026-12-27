# Process isolation

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Process isolation

**Checking private processes**

Start a private process → **Verify which process launched it** → Check failure handling

Private processes run under a different system user to help keep their work separate. These
tests check which process started a child before it is trusted, then see what happens when a
private run fails. A failing test could mean an unverified process is trusted or a broken
run is handled unsafely.

## What it is responsible for

Private processes run under a different user. The tests check which process started a child
and what happens when a private run fails.

## Main files

- [Native ancestry](native-ancestry.test.ts)
- [Private fault](private-fault.test.ts)
- [Private result](private-result.test.ts)
- [Private codex launch](private-codex-launch.test.ts)

Local helpers include [native-ancestry-proof.ts](native-ancestry-proof.ts).

## How it connects

Maintainers use these results to check the supervisor code that launches private processes
and receives their results.

Follow the checks into [the supervisor code](../../src/supervisor/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

<details>
<summary>Technical details</summary>

Verify ancestry and refusal paths before trusting a native process.

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/isolation
```
