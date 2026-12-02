# Personal tool choices

Journey on a fresh dev stack: PASS

The browser checked product commit `7c995adce7944d2ca178798eec7bdaa90080c5a4`
on a fresh secondary installation, from 1 to 2 December 2026 UTC. Slot 1 was
claimed after the required quiet period. The live pilot was left alone.
The journey used the existing guarded local demo tool and free model.
Real-model spending was 0 cents. No provider guard was bypassed.

## Browser steps

The complete journey passed at both widths. The published tool was
`change_delivery_slot`. Each person signed in through the normal browser flow.

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Save Block in My tools, then reload | [PASS](block-saved-1280.png) | [PASS](block-saved-390.png) |
| Ask the assistant to use the blocked tool | [PASS](personal-block-chat-1280.png) | [PASS](personal-block-chat-390.png) |
| Save Ask, then reload | [PASS](ask-saved-1280.png) | [PASS](ask-saved-390.png) |
| Request an action and see its approval card | [PASS](ask-prompt-1280-1280.png) | [PASS](ask-prompt-390-390.png) |
| Deny it and request another action | PASS: a new approval | PASS: a new approval |
| Set admin Block and request the tool again | [PASS](admin-block-chat-1280.png) | [PASS](admin-block-chat-390.png) |
| Open My tools as a different person | [PASS](other-person-default-1280.png) | [PASS](other-person-default-390.png) |

Both Ask requests at each width had different approval ids. All four were denied.
The fixture recorded zero writes throughout. The automated gateway test also
checks that approving one action permits exactly that action to run.

The free model's existing refusal text was “The demo tool did not return a quote.”
The failed tool indicator and fixture readback confirmed that admin Block stopped
the call. Personal Block prevented the tool from running too. This slice adds no
chat wording or prompt changes.

The second person saw Organisation default while the first person's saved choice
remained separate. API tests also reject attempts to supply another member id.
Both layouts and the approval card were inspected. There was no horizontal
overflow. Additional approval captures show the same card at
[phone width after a desktop request](ask-prompt-1280-390.png) and
[desktop width after a phone request](ask-prompt-390-1280.png).
The small [result file](results.json) records the completed steps.

## Startup and browser corrections

Initial fresh startup: FAIL. The broad startup browser checks completed, then
the final process check found that the memory worker had stopped after a NATS
request timeout. Startup and service logs were copied before teardown.
A direct event-store health read then completed in 11 ms. Starting the same
installation through the standard launcher restored the worker and passed all
process and loopback checks. No product timeout or retry was changed.

The first tool-choice browser attempt stopped when its test clicked an admin radio
input covered by its visible label. The browser test was corrected to click that
label and check the selection. The complete tool-choice journey then ran again at
both widths and passed. No product code changed between these attempts.

Raw logs stay outside the repository. Their file names are `startup.log`,
`memory.log`, `failure.log`, `recovery-startup.log`, `browser-journey.log` and
`browser-journey-2.log`. Failed-attempt screenshots and service logs were also
preserved privately. The screenshots linked above were saved outside the slot
before teardown. The fixture was stopped and `down.sh --id 1` completed
successfully, releasing the secondary stack.

## Source checks

The focused model, API, tool offering and event security tests pass twice:
290 tests per run. The full web suite passes: 1,712 tests. The access and personal
choice tests also fail when their protected rules are deliberately broken.
The original code was restored after each check.

Typecheck, check:events, knip, lint:changelog, changed-file ESLint,
markdownlint, whole-stream read checks, README checks and the web build pass.
The full web suite uses two workers and runs files one at a time. This avoids the
CPU contention that caused an earlier long-reply test to exceed its existing limit.
No timeout was increased.

Independent review is left to the orchestrator.
