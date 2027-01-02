# Handler queue tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Handler integration tests](../README.md) › Handler queue tests

**Running background jobs reliably through failures and heavy load**

Events are saved and jobs are queued → **These tests exercise workers, retries, schedules and connection limits** → The developer uses the results to assess the queue change

A stuck job can hold back later work in its stream, and a crowded connection pool can stall
other queries. These tests look for both problems before a queue change is accepted.

## Where it fits

A developer or CI runs this suite after a queue change. Each result points to the queue
behaviour that needs attention.

### Business logic

```mermaid
flowchart TD
  decision{"Did the job effect fail?"} -->|Yes| accepted["Roll back and retry with backoff"]
  decision -->|No| other["Keep the committed effect"]
```

- Jobs in one stream run in order while other streams can run in parallel.
- A dead-letter job keeps its place and is replayed before its successors.

[Queue behaviour under load and failure](test/README.md) · [Technical guide](README.robot.md)
