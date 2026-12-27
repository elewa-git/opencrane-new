# Personal plan replies

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Personal ChatGPT plans](../README.md) › Personal plan replies

**Returning a personal plan answer to a member**

A personal plan reply is checked → **A private stream is rebuilt from checked fields** → The member’s Computer receives the reply

Answer text can contain characters that look like stream instructions. If it were copied
through unchecked, part of an answer could be read as a separate event on the member’s
Computer.

## Where it fits

The [decision handler](../../decisions/handler/README.md) calls `sendStandInReply` for a personal
plan reply. The rebuilt stream answers the member’s Computer and finishes the private request.

### Business logic

- Only checked reply fields may enter the member’s stream.

[Reply streaming](src/README.md) · [Technical guide](README.robot.md)
