# Model Request and Decision Fixtures

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Model Request and Decision Fixtures

**Supplying signed model request runners, single-writer spending harnesses, private chat helpers and disposable decision listeners for tests**

Test builds signed request, private chat or restart scenario → **Wires local stub, spending writer, saved events or test port** → Suite checks ordered stream frames, chat outcomes and recovery

Checking reply streams, spending deadlines and gateway restarts inside full apps slows feedback
and hides fault boundaries. Local test harnesses let developers verify signed requests, budget
rules and port reuse directly.

## Where it fits

Models library tests, decision integration suites and computer or server delivery tests call
these helpers at scenario startup. They return request senders, isolated spending writers and
disposable local HTTP listeners for stream and restart assertions. Private chat helpers support
account linking and plan confirmation tests without a listener. Admission helpers supply those
tests with saved events and a checked turn.

### Business logic

- Single-writer model tests still require an access deadline on spending changes.
- Restart helpers retain both listening addresses only while a restarting caller still holds
  clients for them.

[Request, spending and decision helpers](test/README.md) · [Technical guide](README.robot.md)
