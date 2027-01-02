# A capped model request

[OpenCrane](../../README.md) › [Spikes](../README.md) › A capped model request

**Controlling requests to AI models**

Set a limit for one request → **Send it through the assistant and gateway** → Reuse the gateway download in current checks

Requests to an AI model need to pass through safety checks and stay within a limit. This
experiment sent one limited request through the assistant and the AI gateway to see whether
that path worked. It did, and part of the experiment is still in use.

Root tests and the developer stack use the download script here to fetch the AI gateway they
need.

Do not delete: root tests and the dev stack fetch the AI gateway from this folder.
The experiment checked one limited request through the assistant and gateway.
Its script downloads the gateway binary used by current checks.
See [the experiment record](README.robot.md).
