# Personal onboarding

Import the [welcome script](welcome/src/script.ts) from
`@opencrane/agents-personal-onboarding-welcome/script`. The [welcome exports](welcome/package.json)
give each operation its own path. Ops imports [recovery](completion/README.robot.md) separately.
Use `@opencrane/events-agents-onboarding/names` for [saved changes](../../../events/agents/onboarding/src/onboarding.ts),
the script version, the expected step and the system worker that confirms completion.
See [the package guide](README.md) for the journey through Server and Ops.

## Onboarding inputs

`OnboardingOptions` adds conversation keys to the silo, event store, database
reader and access binding defined in Conversations. Server identifies the member
before calling the package. `ReadApprovedPersona` gives chat a way to read an
approved persona without a dependency on the Server routes.

## Survey, revision and approval

`onboardingDestination` reads the current generation and any welcome already
started. [Protocol](../../../protocol/agents/survey/src/survey-commands.ts)
checks the command fields. `surveyCommand` checks step order, selected groups, expected revision
and repeated command IDs. The [history reader](main/src/history.ts) keeps
the saved positions needed to recover an original reply. Loading private answers
requires the member’s keys. `checkSavedAnswer` checks the decrypted fields
before a caller uses them. A retry compares the fields and list order with
the original answer. JSON property order has no effect. An invalid answer
cannot confirm a retry, so it produces the same conflict as a changed answer.
Restarting does not erase an earlier approved revision.

`approvedPersonaReader` verifies the personal assistant and checks membership
before returning the approved revision. The [chat bridge](../../../../apps/server/src/chat/turns/bridge-conversation.ts)
supplies this reader for the eligible turn. Approval changes neither tool grants
nor assistant settings.

## Script selection

Server reads `welcomeScripts[scriptVersion][variant]` when returning a question
and checking an answer. For `welcome-v1`, the `assistant` variant uses
`weekly_help`. The `no_assistant` variant uses `continue_to_workspace`.
[Server](../../../../apps/server/src/onboarding/README.robot.md) checks the current
assignment at the start and saves the variant. The script contains no private answers.

## Welcome commands

[Protocol](../../../protocol/agents/welcome/README.robot.md#welcome-chat)
checks the fields for starting, answering and archiving a welcome.
`welcomeCommand` checks the assignment and original receipt. A pending answer
keeps its original script and generation. `welcomeArchiveCommand` accepts a
choice for a completed welcome and checks the previous archive position.
A retry checks the member and the saved choice before returning the receipt.

## Completion

`welcomeCompletionHandler(store)` registers `complete-welcome` for
`onboarding.welcome_answer_recorded`. The worker reads personal history with
a ten-second deadline. It checks the saved answer, script version, generation,
step and order. A changed delivery for the same answer id fails. A stale answer
cannot complete a restarted welcome.

For an assigned assistant the worker checks the original creation record and
the [personal assistant ID](../../../people/main/README.robot.md#personal-assistant-id)
from People. It checks membership and the relevant stream positions within the
two-second write limit. The system command uses
a stable id derived from the silo, member and answer. It conditionally appends
`onboarding.completed` once. A retry after a lost reply reads the original
completion. A member removed before completion leaves the answer pending.

## Recovery

Ops calls `recoverWelcomeCompletion(runtime, source)` before starting queue
workers. The operation reads up to a fixed event position in batches of 256.
For each outstanding answer it checks the job and receipt before enqueuing
missing work. A job with different data fails recovery. Failed jobs keep
their original ids and receive a fresh retry allowance. Projection replay
does not run these operations.

## Tests

The [HTTP tests](../../../../apps/server/test/survey/survey-http.test.ts) cover duplicate
answers, assignment changes, restarts, membership removal and lost replies.
The [worker tests](../../../../apps/ops/test/onboarding/welcome-recovery.test.ts) use real
PostgreSQL and NATS to cover missing jobs, exhausted retries and worker restart.

## First personal message

Server calls `requirePersonalWelcome` before saving a message or starting work.
Read the creation events for the conversation and its assistant. For a
personal session require a saved completion, or raise `WelcomeRequired`
with reason `welcome_required`. Return an assistant ID for plan selection
only when the same member owns the assistant and created the chat without
a paying group. Other chat modes receive no assistant ID from this check.

[Ordering tests](../../../../apps/server/test/identity/welcome/welcome-ordering.test.ts)
exercise the refusal before any use of the computer or Memory.
