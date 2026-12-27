# Stopping a saved routine run

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Stopping a saved routine run

**Stopping a scheduled routine**

Save a Stop for one run → **Interrupt its private turn** → Confirm closure and free its slot

Someone may need to stop one routine while other work on the same computer carries on. This
record explains how a saved Stop reaches that run and its spending allowance. Automatic
routine execution remains unavailable.

The computer bridge acts on the saved Stop, and the models process uses the saved closure
records to decide when the slot can be released.

A saved Stop applies to one routine run and its spending allowance. The bridge interrupts
only that run's private turn. It also cancels a waiting start acknowledgement before
credentials can leave the server. Other work on the same computer can continue.

The models process checks saved native closure and budget Stop before releasing the
routine's occupied slot. A timeout or lost connection cannot prove completion.
If a native turn completes before Stop reaches it, the run still finishes as interrupted.
Restart repeats the checks from saved records without sending the input again.
Automatic routine execution remains unavailable.

The [contract and own checks](README.robot.md) record the test scope and remaining work.
