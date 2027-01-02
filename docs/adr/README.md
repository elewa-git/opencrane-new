# Architecture decision records

[OpenCrane](../../README.md) › [Docs](../) › Architecture decision records

**Choosing how OpenCrane is built**

Try the options in a small experiment → **Record the choice and its reasons** → Apply the consequences elsewhere in the system

Large technical choices are hard to understand later if nobody wrote down the reasons. Each
page here covers one question, such as where events are stored or which assistant program to
use. It gives the options, the choice and what follows from it.

Maintainers use these pages to see which choices are drafts, proposals or already built, and
which checks are still incomplete.

One page per decision: the question, the options, the choice, and why.
Each spike in [plan.md](../../plan.md)'s Phase 0 produces one ADR here.

| # | Decision | Spike | Status |
| --- | --- | --- | --- |
| [0001](0001-event-store-nats-jetstream.md) | Event store: NATS JetStream vs a PostgreSQL event store | S0.7 | Draft, from spike evidence — ready for the morning decision |
| [0002](0002-gateway-agentgateway.md) | Gateway: agentgateway vs the Envoy stack | S0.2 | Draft, from spike evidence — ready for the morning decision |
| [0003](0003-harness-codex.md) | Agent harness: Codex vs OpenCode vs Goose | S0.1 | Draft, from spike evidence — S0.1b's scoped proof passed; full S0.1 (paid model, approval pause/resume, sub-agents, session recovery) remains incomplete |
| [0004](0004-handler-runtime.md) | Handler runtime: pg-boss vs Temporal vs Hatchet vs Restate (plan.md decision 7) | S0.8 | Proposed: pg-boss for reactions; qualification PARTIAL (visibility, production budget path and licence audit remain; Hatchet NOT_RUN, Restate excluded) |
| [0005](0005-nats-access.md) | NATS access for the event core | Phase 1 | Implemented; fresh-silo qualification remains NOT RUN |
| [0006](0006-computer-disk-and-live-view.md) | Computer disk recovery and KasmVNC permissions | S0.3 / S0.5 | Proposed; warm PVC attachment unsupported, local evidence and limits in spike READMEs |
| [0007](0007-postgres-event-store-comparison.md) | Event log in PostgreSQL with NATS retired; pg-boss stays | S0.9 | Proposed: defer a product switch; local comparison complete, coordinated recovery NOT RUN |

## Format

Keep each ADR to one page:

1. **Question** — what is being decided, and by when.
2. **Options considered** — with their trade-offs.
3. **Decision** — the choice, and the pass condition it met (see the
   Phase 0 table in plan.md).
4. **Consequences** — what this rules in or out elsewhere in the system.

A superseded ADR is not deleted: mark it "Superseded by NNNN" and add the
new one.
