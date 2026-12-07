# Terminal output masking

Journey on one fresh dev stack: PARTIAL. The PDF check and focused masking checks
passed. The full core startup check failed earlier, on an ordinary HTTP chat reply.
The earlier PDF timeout was not reproduced. Its original cause remains unproved.

## Fresh installation and PDF check

On 7 December 2026, `origin/main` was still `305e1e7eb`. No rebase was needed.
The fresh installation used branch source `8b0206375` and computer image
`sha256:5e459d2fb956511e5b509ad362dd36e3391689d0521c072ea5ca14ce282a9865`.
All three running computers used that image. No product source or image changed
throughout this installation. Only tests, documents and evidence changed.

1. PASS: waited for slot 1 to be free and load below six for five minutes,
   sampled every 30 seconds. The final quiet interval lasted 330 seconds.
   Slot 2, the live pilot, was excluded. No spare package was running.
2. PASS: claimed slot 1 explicitly with `claim.sh --id 1`. Ran
   `up.sh --fresh --id 1` with the free stand-in model. Owner bootstrap,
   provider setup and website readiness passed.
3. PASS: core startup completed welcome through `completePersonalWelcome()`,
   which calls `approvePersona()`. The browser chat and computer-view checks
   at 1280 and 390 px advanced to the later HTTP chat check.
4. FAIL: the ordinary HTTP chat check raised `Chat journey timeout` in
   `chat-journey.ts`, called at `journey.ts:609`, before its PDF step.
   This is a different failure from the earlier PDF timeout. Dispatcher logs
   include database connection timeouts in background queues. Host load rose
   above 20. Neither observation establishes the cause of the chat failure.
5. PASS: ran the existing `uploadJourney()` once in a new member chat on this
   same installation. The PDF upload, infected-file refusal, delivery and answer
   all passed. The assistant read the file and returned `Willow-47` within the
   unchanged deadline. The PDF-only driver reused real sign-in, the existing
   conversation command and the existing upload check. It did not repeat the
   earlier browser or HTTP chat checks.
6. PASS: copied 28 startup and service records after the startup failure and
   28 final records before teardown. Ran `down.sh --id 1`; the final
   `status.sh --id 1` reported free. The owner stack and live pilot were untouched.
   Startup began at about 16:49 UTC; browser checks ended at about 17:12 UTC.
   The stand-in spent 0 cents.

## Masking at both widths

PASS: the ordinary member opened their own assistant chat on the same installation.
The dummy API key, bearer token, session secret, JWT and private-key block were
hidden in completed computer views and saved screenshots. Ordinary first and final
lines stayed readable. Screenshots were saved through the view, then reopened after
reloading the chat. The signed-out view request returned HTTP 403.

| Width | Completed computer view | Saved screenshot after reload |
| --- | --- | --- |
| 1280 px | [Masked output](completed-view-1280.png) | [Saved preview](saved-screenshot-1280.png) |
| 390 px | [Masked output](completed-view-390.png) | [Saved preview](saved-screenshot-390.png) |

The pictures above were visually inspected. The phone's actual-size view crops the
lower terminal lines; its saved preview shows the whole desktop. The
[browser results](results.json) record the widths and signed-out refusal.
Live frames were also captured; no new browser assertion proves the running state.
The native terminal tests separately check output before process exit.

The first captures contained the core test's leftover “OpenCrane desktop check”
window over part of the terminal. This was a test-fixture mistake. Closed that
window and repeated the affected captures on the same installation: first at
1280 px, then at 390 px. The first phone-only recapture ended with SIGTERM
(exit 143), with no output or error record. Its cause is unknown. The next phone-only
recapture passed. No reinstall, product retry, longer timeout or weaker assertion
was used for these capture corrections.

## What reaches the model

The supervisor observes executor responses and publishes a filtered copy to the
desktop pipe. It separately pipes the original executor response bytes to Codex.
The bridge's terminal mirror also filters its own display copy. Neither filter
replaces the assistant's command or tool results.

A new native test writes an extracted PDF line longer than 5,000 characters,
including a dummy session value. It checks the captured model request for that
whole unchanged line and the correct PDF answer. It separately checks that the
desktop shows `[Long line hidden]` and that desktop text, reports and container
logs contain none of the dummy secrets. This checks the installed image, rather
than replacing its source with the checkout.

The live PDF check passed without a masking change. The first native test failed
because the stand-in explicitly requested at most 1,000 command-output tokens.
The model request contained the normal command truncation notice, rather than the
terminal filter's `[Long line hidden]` notice. The failing test was committed first.
After teardown, the stand-in's PDF read budget was changed to 2,000 output tokens,
so this deliberately long fixture fits. The unchanged test then passed. No timeout,
masking rule or assertion was changed. The live PDF check had already passed with
the original 1,000-token budget.

No failing test reproduced the suspected filter defect, and no masking change was
made for that assumption. The new test records the separation between model input
and what people see. The earlier PDF timeout remains unexplained.

## Source checks

- PASS: 77 focused terminal tests twice against the exact pinned image, including
  the native desktop and long-PDF boundary test, in 43.24 and 41.56 seconds.
  All earlier leak tests remain unchanged and pass. The stand-in's nine Node tests
  passed twice too. The initial long-PDF test failure and its test-driver correction
  are described above.
- PASS: event catalogue, Knip, changelog, Markdown, changed native-test ESLint and
  package licence checks. All 78 recorded computer source hashes match the image.
- PARTIAL: the repository ESLint configuration excludes infrastructure. An optional
  typed check of the stand-in reports three existing errors at lines 86–87 in the
  untouched `currentPrompt()` function. The same check on unchanged `origin/main`
  reports those exact errors. No error was added or suppressed.
- PASS: full workspace, package and dev-stack typecheck; computer typecheck
  repeated after the final assertion was changed to check the message text field.
- PASS: public privacy and secret scans before the push.
- NOT RUN: full root suite, a new image build, a new application-image check,
  real-provider calls and the later core startup steps after the chat failure.
- Make it right: reused the existing native computer, upload and browser helpers.
  Added one focused boundary test and clarified the computer READMEs, the stand-in
  contract and release note. Raised only the stand-in's command-output budget for
  PDF fixtures. No computer or server function, dependency, access rule, event type,
  size limit, deadline or assertion changed.

Raw files remain outside the repository. They include `startup.log`,
`pdf-retry.log`, `masking-journey.log`, `masking-capture-retry.log`,
`masking-phone-capture-retry.log`, `masking-phone-capture-retry-2.log`,
`computer-images.json`, `teardown.log`, `final-status.log` and the service records.
Only this summary, small results and PNG screenshots are committed.

The [earlier journey record](https://github.com/elewa-git/opencrane-new/blob/8b0206375bf9002a86896b73931dbe3969d209ee/docs/process/work-mask-1237-s1/journey.md)
retains the earlier passing masking run and subsequent startup failures. The
[earlier fix record](fix-round-2.md) records the previous failing tests and fixes.
