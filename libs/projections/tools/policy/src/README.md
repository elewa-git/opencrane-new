# Tool policy source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Tool projections](../../README.md) › [Tool availability policy](../README.md) › Tool policy source

Start with `tool-policy.ts` to see how each event changes a server's policy. Then read how new tools
and reviews are checked.

## Main files

- [models](models/README.md) — Describes a saved review and a saved inspection
- [tool-policy.ts](tool-policy.ts) — Applies each event and decides whether a server is available
- [tool-discovery.logic.ts](tool-discovery.logic.ts) — Decides what newly reported or changed tools do to the
  policy
- [tool-review.logic.ts](tool-review.logic.ts) — Checks that a review still matches the saved tools

[Verification](../README.robot.md#verification)
