# Welcome completion journey

Journey on a fresh dev stack: PASS

Tested on 5 December 2026 with product commit `990c6b69e`.
The successful attempt used a new installation in secondary slot 1 and the free
stand-in model. External model spending was zero euro cents.

## Steps and results

1. Start a fresh slot with `DEV_OWNER_BOOTSTRAP=0` and `up.sh --fresh --id 1`.
   Startup and `status.sh --id 1` passed. The browser claimed the installation
   using its one-time installer token, kept in memory and hidden from screenshots.
2. Invite two new members with personal assistants. Each person signs in and
   accepts their invitation through the browser.
3. At 1280 px, save all four survey steps, approve the generated persona, start
   the welcome chat and send the final answer.
4. Watch the page reach **Welcome complete** and **Start a new chat** without
   clicking **Check completion**. The real welcome reads return
   `completion_pending`, then `completed`: PASS.
5. Repeat the same onboarding with the second new member at 390 px. The real
   welcome reads again return `completion_pending`, then `completed`, with no
   completion-button click: PASS.
6. Check the long-save display separately at both widths. Intercept only the
   browser's welcome reads to keep returning `completion_pending`. After the
   initial read and six automatic checks, the page says “Your answer is still
   saving. You can check again.” and keeps **Check completion**: PASS.
   Remove the interception and click the button; the real completed answer
   appears: PASS. This controlled check does not claim the server was still saving.

[Small result record](results.json) includes the read statuses and click counts.
All six screenshots were saved in this receipt folder before teardown.
`down.sh --id 1` passed after the successful journey, and the final
`status.sh --id 1` reported free.

| Width | Before sending | Completed without a click | Controlled long save |
| --- | --- | --- | --- |
| 1280 px | [Answer](answer-1280.png) | [Completed](completed-1280.png) | [Still saving](still-saving-1280.png) |
| 390 px | [Answer](answer-390.png) | [Completed](completed-390.png) | [Still saving](still-saving-390.png) |

## Earlier startup attempt

The first fresh normal-stack startup failed in its built-in browser journey.
Its saved error says native form logout timed out in `browser-signin.ts`.
The focused welcome journey was NOT RUN on that installation.
Startup and service logs were saved before teardown, including
`service-last-error.log` and `service-failure.log`. Raw logs remain outside the
repository. Slot 1 was torn down and reported free before the successful attempt.

Both attempts waited for slot 1 to be free and the one-minute load to stay below
6 for five minutes. The first claim was refused once; a later claim succeeded.
The second attempt used the documented fresh owner-bootstrap path, which starts
without the built-in chat/logout journey. The fleet marker stayed set. Slot 2,
the live pilot, was excluded from admission and remained untouched.

## Source checks

- PASS: failing-test commit first; six new cases failed for the expected missing
  automatic checks and saving message.
- PASS: changed component tests twice, 18 tests each time.
- PASS: full Angular web unit suite, 99 files and 1,737 tests.
- PASS: repository typecheck, event catalogue, Knip, changelog check,
  changed-file ESLint, Markdown, public privacy and secret scan.
- PASS: production web build. Existing stylesheet-budget, Mermaid and noVNC
  warnings remain.

The production change is 35 added/deleted lines in the component and template.
The existing welcome read and rendering are reused. Named methods schedule a
check and clear the single timer. No dependency, API or event contract changed.
Independent review and CI are left to the orchestrator.
