# Checking AI calls

[OpenCrane](../../README.md) › [Spikes](../README.md) › Checking AI calls

**Controlling what an assistant can call**

Assistant prepares a model or tool call → **Gateway asks OpenCrane first** → Record the gateway decision

An assistant may try to contact an AI model or use a tool, and OpenCrane needs a say before
sensitive calls are sent. This early experiment checked whether the gateway could ask
OpenCrane first. The answer was yes, and the gateway choice was recorded as a decision.

Maintainers can use this record to understand the gateway decision, and current code reads
no files from this folder.

This experiment checked whether the gateway could ask OpenCrane before sending model or
tool calls. The decision is recorded in [the gateway decision](../../docs/adr/0002-gateway-agentgateway.md).
Current code does not read files from this folder.
See [the experiment record](README.robot.md).
