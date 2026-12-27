# Welcome survey, persona review and chat

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Setting up a personal assistant](../README.md) › Welcome survey, persona review and chat

**Setting up a personal assistant**

Complete welcome survey → **Approve draft instructions** → Finish welcome

New members use these screens to explain how they want their assistant to work. They answer
a short survey, review the assistant's draft instructions and finish the welcome step. They
can return to unfinished steps or skip setup to browse the workspace.

## What it is responsible for

- Open the first unfinished step and let people revisit saved answers.
- Check a save before showing the next step. If the reply is lost, check
  whether the server saved the answer before offering another action.
- Explain when changing an earlier answer will clear later ones.
- Open the workspace once the server confirms a request to skip setup.
- Create the first persona after the survey, then read and show its private text
  only after access checks.
- Approve the exact current version and check an uncertain approval by its command id.
- Save an edit as a new version while the earlier approval stays active.
- Keep unsaved words visible beside a newer version when another device saves first.
- Explain the effect of restarting the survey before saving that choice.
- Show when approval was saved and link to the next welcome step.
- Link to unfinished survey or persona review before offering a welcome start.
- Check the personal assistant and its model before showing the welcome conversation.
- Show the saved welcome question and answer, then a read-only completion.
- Open the completed welcome from Recent or Archived and save its archive choice.
- Show a centred completion notice when a welcome began without an assistant,
  then let the person open an unsent colleague or group draft.
- Clear private text when access ends.
- Replacing an older persona version is not available on the review screen yet.

## Main files

The [survey](survey/README.md), [persona review](persona/README.md)
and [welcome chat](chat/README.md) follow the same saved setup.

| File | What it does |
| --- | --- |
| [survey.component.ts](survey/survey.component.ts) | Shows the current step, forwards form values and moves keyboard focus. |
| [survey.component.html](survey/survey.component.html) and [survey.component.css](survey/survey.component.css) | Show the form and its messages. |
| [Survey store](../../../../../state/onboarding/README.md) | Reads progress and groups, keeps drafts and checks save results. |
| [Persona review](persona/persona-review.component.ts) | Shows the current text, approval, editor and restart review. |
| [Review store](../../../../../state/onboarding/persona/persona-review.store.ts) | Reads the current persona and handles edits, approval and restart. |
| [Dialog focus](persona/persona-review-focus.ts) | Keeps keyboard focus inside an open review and returns it on close. |
| [Welcome chat](chat/welcome-chat.component.ts) | Displays the saved question, focuses the answer and shows completion. |
| [Chat store](../../../../../state/onboarding/chat/welcome-chat.store.ts) | Checks chat access, saves an answer and follows its outcome. |
| [Archive requests](../../../../../state/onboarding/chat/welcome-archive.store.ts) | Follows one archive or restore choice until the list reflects it. |

## How it connects

After sign-in, the website opens the first unfinished step. Members can reopen a completed
welcome from Recent or Archived.

[Entry checks](../../../../../state/onboarding/README.md#entry-after-sign-in) determine which screen to open.
[The website](../../../navigation/app-page.component.ts) supplies the current route. The
[server](../../../../../../server/src/onboarding/README.md) checks access and
confirms each saved answer. The three screens use
[Protocol](../../../../../../../libs/protocol/agents/progress/README.md)
to check progress before restoring the form. The
[screen contracts](README.robot.md) describe the requests and replies.

```mermaid
flowchart LR
  entry["Entry checks"] --> survey["Survey"]
  survey --> persona["Persona review"]
  persona --> chat["Welcome chat"]
  recent["Recent and Archived"] --> chat
  survey --> form["Survey store"]
  persona --> review["Review store"]
  form --> progress["Progress store"]
  review --> progress
  progress --> server["Server"]
  form --> server
  review --> server
  chat --> welcomeStore["Chat store"]
  welcomeStore --> progress
  welcomeStore --> server
```

### Business logic

```mermaid
flowchart TD
  decision{"Assistant assigned when welcome began?"} -->|Yes| yesPath["Ask the welcome question"]
  decision -->|No| noPath["Offer Continue to workspace"]
```

- Only the member can approve their assistant's draft instructions.
- The assistant assignment recorded when welcome began decides whether the member gets a
  welcome question.
- A member who skips setup must complete it before sending a personal chat message.
- If a member loses access, the screens clear their private drafts.
- Replacing an older version on the review screen is not yet supported.

<details>
<summary>Technical details</summary>

At `/welcome/survey`, people choose a name, describe their work and say how
they want their assistant to write and which tasks it could help with.
The next page shows a private persona, the description of how their assistant
should work. They can review the exact text before approving it or return to
the survey. The final step introduces the workspace.

</details>

### How setup resumes

1. **Entry.** The website asks the server which page to open. A person can resume
   the survey, review their persona, answer the welcome question or go to the workspace.
2. **Persona review.** The store reads progress, the current version list and that
   version's text. If there is no version yet, it asks the server to create one
   from the saved answers. It checks an uncertain creation without sending it again.
   A competing edit makes the screen read the latest version again and keeps
   unsaved words in the editor so the person can compare them.
3. **Edit and restart.** An edit saves a new version without approving it. Restart
   asks for confirmation and explains when no version is approved yet. An uncertain save
   is checked with its original command id.
4. **Approval.** The store sends one command. If the result is uncertain, it checks
   that same command. Confirmed approval shows the saved time and opens welcome.
5. **Welcome.** Once the survey and persona are ready, the website checks whether
   the person can use their assistant. If it needs a model, the welcome step says
   who can set one up and lets the person check again or message a colleague.
   Returning to a ready, saved question shows a welcome-back notice. The website
   checks an uncertain answer by its original command and shows the saved completion
   time. It offers a first chat once that access is confirmed.
6. **Saved welcome.** Recent and Archived open the same completed page.
   Archive and restore move its list row without changing the saved answer.
   A welcome completed without an assistant shows its own notice and human chat actions.

## How to run or test it

Run these checks from the repository root. They include the three screens,
saved archive choices and the entry decision.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/agents/welcome/**/*.spec.ts' \
  --include='../state/onboarding/**/*.spec.ts'
```
