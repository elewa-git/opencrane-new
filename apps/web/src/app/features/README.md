# Website features

Use this folder to find a screen by the part of OpenCrane it serves.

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

[The website](../README.md) chooses which screen to open. Its page list also
links to screens outside this folder.

## How to run or test it

From the repository root, run `nice -n 10 npm run build -w apps/web` to check
that the website can load each screen and its template.
