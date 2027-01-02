# Conversations screen capture

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Conversations screen capture

**Finding a conversation**

Open the conversation list → **Search or load more** → Choose a conversation

People with many conversations need clear feedback when a search finds nothing or more
results are loading. These captures record both states at desktop and phone widths. During
loading, the first page stays visible while the next request waits.

Reviewers use the pictures to check the built website with simulated replies, and a failed
check would mean content runs off the page or a control is too small. A live server and a
fresh installation were outside these checks.

The capture script serves the built website with intercepted API replies. It does not
start a development stack. Browser motion is reduced.

| Screen | 1280 px | 390 px | Result |
| --- | --- | --- | --- |
| No search matches | [Capture](THR-01-1280.png) | [Capture](THR-01-390.png) | PASS |
| Loading more | [Capture](THR-02-1280.png) | [Capture](THR-02-390.png) | PASS |

The script checked each capture for horizontal overflow and visible controls smaller
than 44 px. Both checks passed at both widths. The loading capture keeps its first
page visible while the second request waits. These captures do not exercise a live
server or a fresh installation.
