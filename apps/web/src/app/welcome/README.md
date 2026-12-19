# Welcome survey and persona review

## What this is

This folder shows the welcome survey and creates a private persona from its four
saved answers. People can review and edit the text, approve an exact version,
restart the survey and answer one saved welcome question.

## Where it fits

These screens are part of the website. The server supplies saved survey answers,
persona versions and approval results.

```mermaid
flowchart LR
  web["apps/web<br/>sign-in, invitations and workspace links"] -->|opens next step| welcome["welcome<br/>survey, persona edit and chat"]
  welcome -->|checks chat access, saves and checks receipts| server["apps/server<br/>private onboarding"]
  chat["chat<br/>Recent and Archived"] -->|opens saved welcome| welcome
  welcome -.->|uses| state["shared-state<br/>status messages"]
```

## What it is responsible for

- Show four saved survey steps, including after welcome starts or finishes,
  and let people continue from their confirmed answers.
- Save the person’s choice to skip setup and go to the workspace.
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

## Processes it handles

1. **Survey.** A person saves each answer. The screen checks the save receipt and
   reads progress again before moving on. The completed survey links to persona review.
   Skip welcome setup opens the workspace after the server confirms the choice.
2. **Persona review.** The screen reads progress, the current version list and that
   version's text. If there is no version yet, it asks the server to create one
   from the saved answers. It checks an uncertain creation without sending it again.
   A competing edit makes the screen read the latest version again and keeps
   unsaved words in the editor so the person can compare them.
3. **Edit and restart.** An edit saves a new version without approving it. Restart
   asks for confirmation and explains when no version is approved yet. An uncertain save
   is checked with its original command id.
4. **Approval.** The screen sends one command. If the result is uncertain, it checks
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

From the repository root, run `nice -n 10 npm test -w apps/web -- --watch=false --include='**/persona-review.spec.ts'`
for the focused review tests. Run `nice -n 10 npm run build -w apps/web` to build the site.
The exact capture command is in [README.robot.md](README.robot.md).

## Where to read more

- [Website pages](../README.md)
- [README.robot.md](README.robot.md) records the HTTP and state details.
- [The server onboarding folder](../../../../server/src/onboarding/README.md)
  describes where the private answers are saved.
