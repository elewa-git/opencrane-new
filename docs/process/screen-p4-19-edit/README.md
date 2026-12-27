# Persona edit and restart screen receipt

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Persona edit and restart screen receipt

**Setting up an assistant's persona**

Open the saved persona → **Edit or review a restart** → Confirm the change

Restarting an assistant's persona can affect saved answers and an active approval, so people
need to see the effect before confirming. These captures record the edit and restart
screens, along with missing, changed and unavailable states. They use sample text and
simulated replies at desktop and phone widths.

Reviewers use the pictures to check that errors sit beside the right field and that phone
actions stay reachable, while live behaviour and a fresh installation remain untested.

These captures use intercepted API replies, reduced motion and sample text.
They do not use a development stack or prove a fresh-install journey.

| State | 1280px | 390px |
| --- | --- | --- |
| Edit and size error | [Open](edit-1280.png) | [Open](edit-390.png) |
| Restart review | [Open](restart-1280.png) | [Open](restart-390.png) |
| Missing persona | [Open](absent-1280.png) | [Open](absent-390.png) |
| Changed proposal | [Open](stale-1280.png) | [Open](stale-390.png) |
| Save status unknown | [Open](unknown-1280.png) | [Open](unknown-390.png) |
| Service unavailable | [Open](unavailable-1280.png) | [Open](unavailable-390.png) |
| Access changed | [Open](denied-1280.png) | [Open](denied-390.png) |

The edit capture follows the frame's full-screen phone view and puts the size
error beside the field. The restart capture names the effect on saved
answers and the active approval before the person confirms. Problem states
appear as separate screens. Both widths have no horizontal overflow. Visible
controls are at least 44px; phone dialog actions remain reachable in a 500px
viewport. Live qualification: NOT RUN.
