# Inline chat activity details

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Inline chat activity details

**Following an assistant's work**

Ask the assistant to do something → **Open the details of its activity** → Review the newest actions first

People should be able to follow an assistant's work without technical detail filling the
conversation. These pictures show short labels that open to reveal a command with sensitive
parts masked. The chat data is simulated, and older activity has no command to show.

Reviewers use a failed check as a sign that details have disappeared, keyboard or assistive
technology support has broken, or the page scrolls sideways.

These Chromium captures show plain command labels by default and a masked
command after expansion. Older activity has no command view. The Activity
panel lists the newest action first.
The page uses an intercepted chat API and live update socket. No development
stack is involved. The same fixture includes a governed tool line, whose Enter
and Space behaviour is checked after each capture.

| Width | Collapsed transcript | Expanded transcript | Activity | Expanded activity |
| --- | --- | --- | --- | --- |
| 1280 px | [View](collapsed-1280.png) | [View](expanded-1280.png) | [View](activity-1280.png) | [View](activity-expanded-1280.png) |
| 390 px | [View](collapsed-390.png) | [View](expanded-390.png) | [View](activity-390.png) | [View](activity-expanded-390.png) |

Run `npm run visual:chat-tool-inline` to refresh the images.
The script checks that the details remain in the page, that the buttons report
their state to assistive technology, and that neither width scrolls sideways.
