# Onboarding route contracts

For people, read [README.md](README.md) first.

`GET /api/account` returns the current member's account facts. It rejects all query
fields with 422 and uses `Cache-Control: no-store` on every reply. The signed-in
session supplies a member candidate for the content reads. The assignment read
follows the group and optional survey reads to get the current role and check
any explicit saved sign-in binding. Before replying, the shared guard checks the
same session and candidate's current membership once. Refusals return 401, 403
or 425. A dependency failure returns 503. Keep content errors until after
the guard checks membership. [Member diagnostics](../members/directory/read-failure.ts)
classify the failure for the log. Only the status goes to the browser.

`name` and verified `email` come from the checked session. A missing value or an
unverified email returns null. `provider` uses `OIDC_PROVIDER_LABEL` when set and
defaults to `Single sign-on`. The role uses saved membership and ownership. Group
candidates and their projection checkpoint come from the same snapshot. Read
saved names and membership sources only for those candidates, excluding stale
memberships. Compare the checkpoint with the latest group event position.
A lagging projection returns `groups: null` alongside the other Account facts.
A current projection with no memberships returns `groups: []`.
If there are more than 100 projected memberships, return 503.

`assistant` shares the assignment check with welcome. A checked creation means
`assigned`. An admission which requested no assistant gives `not_requested`. An
admission awaiting creation gives `provisioning`. No computer state is read.
`next` is null when onboarding is unconfigured. With onboarding, an assigned member
whose four survey steps are saved can open persona review, which can generate the
first revision. The link stays available with a current revision after approval or
welcome. Otherwise the read offers `survey` for unfinished steps before welcome.
The member can choose this link after a survey skip. Account reads open no encrypted
answers and prepare no keys, append no events and start no assistant work.

`GET /api/onboarding/entry` checks current membership and returns only `next`.
It uses saved survey history without decrypting any content. New and part-finished
surveys send the member to `survey`. A completed survey without approval sends
them to `persona`. Approval or a started welcome sends them to `welcome`. A saved
skip or welcome completion sends them to `workspace`. An unconfigured service
returns 204. An expired session returns 401. Membership refusal returns 403.
The sign-in callback uses the same progress for `/workspace` and every path under it.
It keeps the original workspace link after the member completes or skips welcome.
It honours an invitation return path so the person can accept it first.

Use `OnboardingState` from `@opencrane/protocol-agents-progress` for the
`state` field in `GET /api/onboarding`. [The progress checks](../../../../libs/protocol/agents/progress/README.robot.md)
keep the saved answers for the survey. Review and welcome use the summary,
which retains only the number of each saved step.

Check the member and origin before parsing a command. Use the Survey or Welcome
schema from Protocol. Reject a valid command on the wrong form with 422.
Fastify caps all four POST bodies at 16,384 bytes. For Survey, Persona and Welcome,
also check the UTF-8 size of the original body when represented as JSON.
The command handler receives the parsed fields and checks the member's saved progress.

`POST /api/onboarding/survey` accepts `operation: skip` with the same command id,
generation and expected position as other survey changes. It saves one
`onboarding.survey_skipped` event without removing answers or creating a key.
Later survey changes keep the skip choice. The first saved answer can prepare the
member's key when it does not already exist. Once an answer has used a key,
a missing key still refuses reads and writes that need it.

`POST /api/onboarding/persona` accepts `operation: approve`, `commandId`,
`generation`, `expectedPosition`, `revision` and `revisionId`. The number and id
must identify the current candidate in the member's personal stream. The server
loads that history before the two-second member access check. One accepted command
appends one `onboarding.persona_approved` event to that stream at its expected
sequence. Competing edits and changed retries return 409.

The event stores the member id, survey generation, revision number and revision
event id. It stores no persona text. `GET /api/onboarding` returns the current
candidate separately from the approved revision and approval time. Revision list
and detail reads mark the approved version. `GET /api/personal/changes/:commandId`
returns the original approval receipt after a lost reply without writing again.
POST retries and post-append receipt checks read the saved event, then check
current membership before decrypting any saved survey answer or persona text.
Removal during the saved event read returns 403 without decrypting.
Persona generation checks current membership after loading survey history and
before decrypting saved answers. Removal during that read returns 403 without
decrypting or appending a revision.
The approval survives a later revision, survey edit, restart and projection replay.
Only a later explicit approval changes the approved reference.

`approvedPersonaReader` point-reads that revision after loading the existing survey
summary. It verifies the personal assistant's owner and checks current membership
before decrypting. `main.ts` supplies the reader to the chat bridge through
`readApprovedPersona`. Only personal Memory-free frames carry `approvedPersona`;
shared and private Memory frames omit it. No saved memory or deployment qualification
setting is read or changed by this delivery. Missing approval uses the default identity.

See [apps/server/README.robot.md](../../README.robot.md) for the shared member
guard, response codes and private key custody rules.

`GET /api/onboarding/welcome` returns `assistantAssigned` and `requiredStep`
before a start. `requiredStep` is `survey` until all four steps are saved,
`persona` when an assigned assistant still needs approval, or `null` when
the offered start is ready. It
checks the same `assistant.created` event as the start command, so a delayed
computer projection cannot change the offered choice. Once started, it returns
the saved variant, frozen references, next question, answer count and pending
status. The routes use `welcomeScripts` from `@opencrane/agents-personal-onboarding-welcome/script` for that question
and the expected answer step. The server checks membership after loading
history and before opening an answer. `POST /api/onboarding/welcome` accepts
`start` or `answer`. Start requires four survey steps. An assigned assistant
also requires the exact approved persona revision. The server checks the
deterministic assistant stream and saves its assignment status with `welcome-v1`.
The no-assistant choice can start while provisioning is pending, but an
unavailable assignment read refuses the request. Answer requires the exact
welcome id, generation, script, first step and expected personal position.
Its private bytes use the personal key. The last answer returns
`completion_pending`; no completion event is written by these routes. The
`complete-welcome` worker handles the saved answer separately. Once it saves
`onboarding.completed`, welcome reads return `completed` and `completedAt`.
Survey restarts and later assignment changes retain this frozen welcome. The
original answer command receipt still reports its saved pending result.

`POST /api/onboarding/welcome/archive` accepts `commandId`, `welcomeId`,
`archived` and `expectedArchivePosition`. It checks the member's completed
welcome in personal history, then checks current membership before one
conditional append of `onboarding.welcome_archive_set`. The archive position
starts at zero and changes to the saved event position. A stale opposite choice
returns 409. An unknown or foreign welcome id returns 404 without its content.
An identical command returns its original receipt after a lost reply; changing
its choice or expected position returns 409. `GET /api/personal/changes/:commandId`
reads that original event and appends nothing. Completion, answer and frozen
assistant choice stay the same after archive and restore.
