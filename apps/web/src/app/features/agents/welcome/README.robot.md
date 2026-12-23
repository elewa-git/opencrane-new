# Welcome survey contract

For people, read [README.md](README.md) first.

`/welcome/survey` reads `/api/onboarding` and saves each step with
`POST /api/onboarding/survey`. Skip welcome setup uses the same endpoint.
Both actions read the full receipt and require `status: confirmed` before moving
on. A missing or incomplete reply keeps the original command id for a status
check without another submission. A confirmed skip opens `/workspace`.
The completed survey links to `/welcome/persona`.
The survey accepts `welcome_active`, `completion_pending` and `completed` progress
as well as the earlier survey states. Reopening those saved answers reads progress
without sending a command. A recovery installation still refuses writes at the server.

The stores import the [survey contracts](../../../../../../../libs/protocol/agents/onboarding/README.robot.md)
through `@opencrane/protocol`. [OnboardingProgressStore](../../../../../state/onboarding/onboarding-progress.store.ts)
reads and checks progress. SurveyStore reads that signal and keeps the draft
separate so a conflict can be reviewed without losing an edit.

[SurveyStore](../../../../../state/onboarding/survey.store.ts) also checks `GET /auth/me` and reads the result of a pending
command at `GET /api/personal/changes/:commandId`. The work step calls
[`readCurrentGroups`](../../../../../state/onboarding/survey-work.ts)
for `GET /api/chat/groups?limit=16`.
A delayed refusal clears protected answers even after the person leaves that step.

Each screen instance creates one store with its own [drafts](../../../../../state/onboarding/README.md).
`SurveyComponent` starts the load after rendering, reads the heading with
`viewChild()` and moves focus after the next step is visible. It forwards
form values and calls `close()` on destruction. The store owns cancellation, group reply ordering,
the work draft and the pending command.
The task and work inputs share `checkedWorkDescription`, which checks 1–4,096
UTF-8 bytes after trimming and rejects text that changes on decoding.

[The Web guide](../../../../../README.robot.md) lists the input limits, handling
of competing edits and browser checks. The tests in `survey.component.spec.ts`,
`survey-work.spec.ts` and `survey-style-tasks.spec.ts` exercise the same screen.
