# Personal ChatGPT plan links

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Personal ChatGPT plan links

**Linking a member's own ChatGPT plan and using it through signed gateway commands**

A member begins linking a personal plan → **These tests examine the link lifecycle and the signed plan commands** → Developers compare the outcomes with the expected member boundary

A personal plan belongs to one person within one tenant. If that binding slipped, someone else
could use the plan or see details of its owner.

## Where it fits

A developer starts this suite through the test runner after changing plan linking or its
gateway contract. The results separate link faults from request and reply mismatches.

### Business logic

- A linked plan stays bound to the tenant and member who completed verification.
- Changing to another identity requires a disconnect first.

[Personal plan tests](test/README.md) · [Technical guide](README.robot.md)
