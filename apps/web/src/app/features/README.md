# Website features

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website startup and styles](../../README.md) › [Website pages](../README.md) › Website features

**Using OpenCrane in a browser**

Choose a task from the menu → **Open the screen for that task** → Read or change the details

Each screen in OpenCrane helps with a particular task, such as inviting a colleague or
correcting a saved memory. This folder groups screens by that purpose. A newcomer can start
with the task and find the code that supports it.

## What it is responsible for

Keep each feature’s screens, local helpers and Angular tests together.

## Main files

[Account](account/README.md) covers personal settings, live budgets and personal plans.

[Agents](agents/README.md) contains the survey, private persona review and
welcome chat people see when they set up their personal assistant.

[Computers](computers/README.md) shows the desktop of an assistant that a
person can watch from the current conversation.

[Conversations](conversations/README.md) helps a member check who will
receive a message or which group will pay for a private assistant session.

[Files](files/README.md) opens a preview from a conversation and releases
the browser's copy when the preview closes.

[Identity](identity/README.md) helps people sign in and the first owner claim the installation.

[Memory](memory/README.md) lets a person find a saved fact, check its source,
correct it or ask the system to forget it.

[Models](models/README.md) covers provider setup, model access, spending and disputed calls.

[Organisation](organisation/README.md) shows tasks that need attention
and the menu for organisation settings.

[People](people/README.md) contains the directory, member and group details
and the controls for invitations, membership, shared assistants and ownership.

[Record](record/README.md) explains saved decisions, what happened next
and the evidence the current member may read.

[Tools](tools/README.md) covers registration, discovery, review and publication
of tool servers. It also shows who may use the tools.

## How it connects

The website chooses which screen to open, and its page list also links to some screens kept
elsewhere.

[The website](../README.md) chooses which screen to open. Its page list also
links to screens outside this folder.

### Business logic

- Each feature keeps its screens, local helpers and Angular tests together.

## How to run or test it

From the repository root, run `nice -n 10 npm run build -w apps/web` to check
that the website can load each screen and its template.
