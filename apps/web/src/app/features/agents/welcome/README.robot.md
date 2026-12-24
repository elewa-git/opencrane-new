# Welcome screen contracts

For people, read [README.md](README.md) first.

## Entry after sign-in

Sign-in, invitation acceptance and direct workspace visits read the saved next
step through `/api/onboarding/entry`. The workspace keeps the requested address
once setup is finished or skipped. The check retries a 425, or a 403 after
confirmed invitation acceptance. Fetch reads each temporary reply in full before
the next check, which also waits at least 300 ms. The original request signal
cancels body reads at the ten-second limit or when the page closes.

## Survey

`/welcome/survey` reads `/api/onboarding` and saves each step with
`POST /api/onboarding/survey`. Skip welcome setup uses the same endpoint.
Both actions read the full receipt and require `status: confirmed` before moving
on. A missing or incomplete reply keeps the original command id for a status
check without another submission. A confirmed skip opens `/workspace`.
The completed survey links to `/welcome/persona`.
The survey accepts `welcome_active`, `completion_pending` and `completed` progress
as well as the earlier survey states. Reopening those saved answers reads progress
without sending a command. A recovery installation still refuses writes at the server.

The stores import the [welcome contracts](../../../../../../../libs/protocol/agents/onboarding/README.robot.md)
and [survey fields](../../../../../../../libs/protocol/agents/survey/README.robot.md) directly. [OnboardingProgressStore](../../../../../state/onboarding/progress/onboarding-progress.store.ts)
reads and checks progress. SurveyStore reads that signal and keeps the draft
separate so a conflict can be reviewed without losing an edit.

[SurveyStore](../../../../../state/onboarding/survey/survey.store.ts) also checks `GET /auth/me` and reads the result of a pending
command at `GET /api/personal/changes/:commandId`. The work step calls
[`readCurrentGroups`](../../../../../state/onboarding/survey/survey-work.ts)
for `GET /api/chat/groups?limit=16`.
A delayed refusal clears protected answers even after the person leaves that step.

Each screen instance creates one store with its own [drafts](../../../../../state/onboarding/README.md).
`SurveyComponent` starts the load after rendering, reads the heading with
`viewChild()` and moves focus after the next step is visible. It forwards
form values and calls `close()` on destruction. The survey store owns cancellation and
the pending command. [The work store](../../../../../state/onboarding/survey/drafts/survey-work.store.ts)
owns the work draft. Each change of step invalidates older group results. A late access refusal
still clears the survey even if the member has opened another step.
The task and work inputs share `checkedWorkDescription`, which checks 1–4,096
UTF-8 bytes after trimming and rejects text that changes on decoding.

[The Web guide](../../../../../README.robot.md) lists the input limits, handling
of competing edits and browser checks. The tests in `survey.component.spec.ts`,
`survey-work.spec.ts` and `survey-style-tasks.spec.ts` exercise the same screen.

## Persona review

[PersonaReviewStore](../../../../../state/onboarding/persona/persona-review.store.ts)
uses the same progress reader with the
[review contract](../../../../../../../libs/protocol/agents/onboarding/README.robot.md#persona-review).
The component reads its signals, forwards text with `edit(text)` and handles
focus and keyboard events in the dialog. The store owns the pending command,
including the original ID if the browser loses a reply. Leaving the page
cancels the request and drops the private text.

When all four steps are saved but `currentRevision` is null, the review route
sends `POST /api/onboarding/persona` with `operation: revise`, `mode: generate`,
the survey generation and expected position. A confirmed creation reloads progress.
A 409 reloads without sending another command; an unknown result keeps its id and
checks `/api/personal/changes/:commandId` without resending.
After creation, the review route reloads `/api/onboarding`, then reads
`/api/onboarding/persona/revisions` and detail by the current revision id.
Only four saved steps and matching current revision, id and generation show
`Approve this version`. A stale or failed read hides that action.

The approval POST sends `operation: approve`, a new `commandId`, survey
`generation` and `expectedPosition`, and the displayed `revision` and
`revisionId`. A 409 reloads the saved version. An unknown result keeps the
original id and reads `/api/personal/changes/:commandId`; it never repeats
the POST. The approved screen shows the server's saved time and links to
`/welcome`. It appears after a matching confirmed receipt or an already
approved revision in checked progress. A 401 or 403 clears private
text and invalidates earlier replies. Reads and writes use `no-store` and
keep private text out of addresses, storage and error messages.

Edit opens the displayed revision in a plain text field. The browser checks
the server's 4,096 UTF-8 byte limit and rejects empty or invalid text. One
`operation: revise`, `mode: replace` command saves a new immutable revision;
approval remains separate. A 409 reloads the current revision while keeping
the member's unsaved words in the editor beside the other device's revision.
Reviewing the newer revision leaves those words available on reopening Edit;
Cancel discards them. An unknown result keeps its command id and checks status
without repeating the POST. The saved approval stays visible when a newer
draft appears.

Restart opens a consequence review with focus on its title. Cancel or Escape
returns focus to the opener and writes nothing. Confirmation sends one
`operation: restart` to `/api/onboarding/survey` with the checked generation
and position. Its receipt opens the survey. The earlier approved persona stays
active until another approval. A no-assistant read of `/api/onboarding/welcome`
shows the truthful route to welcome without generating a persona.

Replacing an older revision and the Assistant settings page remain unavailable.

Run `npm run visual:screen-p4-19-persona` for intercepted captures at both
desktop and phone widths.
Run `npm run visual:screen-p4-19-edit` for edit, restart and problem captures.

## Welcome chat

[WelcomeChatStore](../../../../../state/onboarding/chat/welcome-chat.store.ts)
reads the saved question and uses the shared progress reader with the
[welcome contract](../../../../../../../libs/protocol/agents/onboarding/README.robot.md#welcome-chat).
An active question that already includes its survey generation needs no
extra progress request. The component handles keyboard focus and passes the
answer to the store. Closing the screen cancels the request, stops checks
for completion and clears the private text.

`/welcome` reads `GET /api/onboarding/welcome`. A `not_started` result names
the next required step. The page links to the survey until all four answers
are saved. If an assistant is assigned, it then links to persona review until
the current approval is saved. The welcome read chooses the variant using its
`assistantAssigned` field. Only the assistant variant then checks `GET /api/chat`.
An assigned assistant with no `personalChatIssue` or with `welcome` can open the
welcome conversation. A blocked or pending check uses a separate welcome step
without session navigation, transcript, composer or archive controls. A missing
model offers `/org/models?from=welcome` to Owners and Admins. Members can ask their
admin to set one up, check again or message a colleague. Check again rereads
enrolment before checking personal chat. Start reads
`/api/onboarding` for the current survey generation, position and approval
reference, then posts
`operation: start`. Active welcome uses the saved script version, question,
step and position. The welcome read does not include generation, so the page
reads `/api/onboarding` to obtain it before an answer. One answer POST uses
`operation: answer`; no-assistant sends the scripted acknowledgement. A 409
reloads saved progress and requires review. An unknown reply keeps the command
id and only checks `/api/personal/changes/:commandId`. Completion is shown only
after a saved `completed` read. The composer is absent in pending and completed
states. A 401/403 clears saved private words and aborts late replies. The
active question shows a welcome-back notice after a fresh page load. A start
confirmed in the current page opens the question without that notice. Completed
confirmation and crease show the saved `completedAt` time. The desktop page
includes the session rail; the phone composer has one frame around the text and
action. The archived display uses `/welcome?section=archived` and remains read-only.
The check can be reused while the same page polls an answer or opens the question
after a confirmed start. It checks again at completion. The sentence about a first
chat and the link to start one require a checked assignment and no issue. A saved
completion with a `welcome` issue offers another check and preserves the read-only
transcript.
The page reads the one `kind: welcome` row from `/api/conversations` to show the
saved archive state and position. It sends `POST /api/onboarding/welcome/archive`
with the saved `welcomeId`, a fresh command id, the requested choice and
`expectedArchivePosition`. A 409 requires a new list read. An uncertain reply
checks `/api/personal/changes/:commandId` with the original id; the POST is never
repeated. A confirmed receipt is followed by a list read at or after its saved
position. A 401 or 403 clears the row and private welcome words. The completed
no-assistant page links to the existing unsent colleague and group draft picker
at `/workspace/direct`. It shows a centred notice and saved completion time
instead of the question and answer transcript. The saved variant controls that
view even if an assistant is assigned later. No browser storage is used.

Run `npm run visual:screen-p4-20-welcome` for intercepted desktop and phone
captures. It does not start the development stack.
Run `npm run visual:screen-p4-20-list` for completed list and archive captures.
