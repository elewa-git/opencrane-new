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

The screen and drafts import the four [saved answer schemas](../../../../../../../libs/protocol/agents/onboarding/README.robot.md)
through `@opencrane/protocol`. The screen checks the surrounding progress reply.

`SurveyScreen` also checks `GET /auth/me` and reads the result of a pending
command at `GET /api/personal/changes/:commandId`. The work step calls
`readCurrentGroups` in `survey-work.ts` for `GET /api/chat/groups?limit=16`.
A delayed refusal clears protected answers even after the person leaves that step.

[The Web guide](../../../../../README.robot.md) lists the input limits, handling
of competing edits and browser checks. The tests in `survey.component.spec.ts`,
`survey-work.spec.ts` and `survey-style-tasks.spec.ts` exercise the same screen.
