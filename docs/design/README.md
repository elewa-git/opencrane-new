# docs/design

[OpenCrane](../../README.md) › [Docs](../) › Design

**Designing OpenCrane screens**

Agree what a person needs to do → **Draw the screen and its states** → Build and compare the website screen

Before a screen is built, people need to agree how it should look when it is loading, empty
or showing an error. These drawings and notes give designers and builders a shared
reference. Some show ideas that are still waiting to be built.

The web team builds each screen separately in the website, then compares it with the design
kept here.

## What this is

This folder holds pictures and notes about how OpenCrane screens should look and work.
The designs are references, not proof that the product behaves that way. The live website
is in [apps/web](../../apps/web/README.md).

`claude-design-briefs.md` holds the prompts used to make the designs, and
`handoff-v2/PLAN.md` holds the build plan. Both are working records for agents, not guides.

## Where it fits

These are design notes beside the working product. The folders below hold the first chat
design, the first organisation settings design, a loading animation and ten newer areas.

```mermaid
flowchart LR
  design["docs/design<br/>screen designs"] --> chat["chat<br/>first chat design"]
  design --> admin["org-admin<br/>first settings design"]
  design --> motion["motion<br/>loading animation"]
  design --> handoff["handoff-v2<br/>newer screen designs"]
```

## What it is responsible for

- Shows the intended layout and states for screens in the website.
- Requires every built screen to have a phone layout (390 pixels wide) and a version
  without animation for people who turn motion off.
- Keeps old design notes and newer designs together for comparison.
- Records where a design has been replaced or has not been built yet.
- Leaves screen code in `apps/web`; the design HTML is not copied into the website.

## Processes it handles

1. **A screen is planned.** A designer records the intended appearance and the states a
   person can reach. The web team builds the screen in `apps/web` and checks it against
   the design. A design alone does not mean the screen works.

## How to run or test it

The design files open in a browser. The visual checks for the built screens run from the
repository root:

```sh
npm run visual:chat
npm run visual:org-admin
npm run visual:fold-loader
```

## Where to read more

- [Chat design](chat/README.md): the first chat and workspace design.
- [Organisation settings design](org-admin/README.md): the first settings design.
- [Newer screen designs](handoff-v2/README.md): the ten newer areas and what is built.
- [Loading animation](motion/fold-loader/README.md): the folding-paper animation.
- [Website](../../apps/web/README.md): the running screens.
