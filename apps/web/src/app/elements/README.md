# Shared controls

Use these controls and styles when more than one part of the website needs
the same action or form layout.

## What it is responsible for

- Show separate facts about installation, connection, permission and availability.
- Show euros from whole cents in Account, Chat and Spending.
- Use one layout for choosing who can use a model or a tool.
- Give first-owner setup and invitation acceptance the same form layout.

## Main files

[Dialogs and menus](dialogs/README.md) keep keyboard focus in the active panel.
[Status controls](status/README.md) explain whether an action has finished or needs a check.

[Chat setup](chat/README.md) shows the steps available to the current role.
Both the workspace and the welcome page use it. The [brand mark](appearance/README.md),
[paper effects](appearance/paper.ts) and [shell styles](shell.css) give pages a common appearance.
[Conversations and tool approvals share icons](chat-icon.component.ts).
[Control styles](controls.css) give buttons in dialogs and chat attachments a minimum
44 × 44 pixel target.

[Fact cards](integrations/README.md) display the facts supplied by the
[register](../features/tools/integrations/README.md) and [Models](../features/models/providers/README.md).
They make no requests of their own.

[Access editor styles](access-editor.css) keep the controls for
[model permissions](../features/models/providers/README.md) and
[tool permissions](../features/tools/policy/README.md) consistent.

[Money formatter](spending-money.ts) gives all three pages the same two decimal places.

[Entry form styles](entry-form.css) apply to both pages that let people join.

## How it connects

[Sign-in](../features/identity/sign-in/README.md) and
[Chat](../features/conversations/workspace/README.md) use these controls
for layout and feedback. They share a [sign-out form](../features/identity/elements/README.md)
that belongs to Identity because it closes the browser session.

## How to run or test it

Run the [paper effects](appearance/paper.spec.ts) and [dialog checks](dialogs/README.md)
from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/elements/**/*.spec.ts'
```
