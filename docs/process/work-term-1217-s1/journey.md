# Read-only terminal journey

Journey on a fresh dev stack: PASS

The computer shows masked command labels, live output, results and duration at
1280 px and 390 px. An admitted member can read their own chat but cannot read
either chat using the other member's computer or watch that computer.

The terminal belongs to the whole computer. A person who can read any chat using
an assistant can see that assistant's computer and all its terminal commands.
The access check does not separate terminal output by chat.

## Fresh installation

The fresh package used approved commit
`515704c63bc073a8b331b1a57743d44d744129dc` and computer image
`sha256:2fdaabdbc8beb25b2d3cf9d6722deb1d5473c96c0a2b4c70c792140430a6bd73`.
The [application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46648845673)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46648851890)
passed. Both artifact sets were present and unexpired before preparation.
The later test, harness and receipt changes do not change the installed product.

1. Wait for the spare slot to be free and for load to stay below 6 for five minutes.
   The final recorded window was 327 seconds. Claim slot 1 with `claim.sh --id 1`.
   The pilot slot was excluded from the wait and was left alone.
2. A preliminary `up.sh --fresh --id 1` run passed all 37 built-in browser checks.
   Its status and teardown passed. Claim slot 1 again after another quiet window
   for the feature journey below.
3. Run `run.sh package-prepare --id 1`, prepare its private values file once,
   then run `run.sh package-up --id 1` with that file. Use a new namespace and
   storage. Installation and `run.sh package-check --id 1` passed.
4. Sign in through real SSO. Save the survey, approve the persona and finish the
   welcome chat. Read its saved completion before opening the workspace.
5. At each width, open a new chat and send Hello. Open the read-only computer
   viewer and capture its idle state. Ask for the terminal proof: an unbuffered
   command prints a line, waits five seconds and prints its final line.
6. See the command label, first line and Running together. Then see both lines,
   exit code 0, elapsed time and Waiting for your next request. The viewer has
   no command input. The phone's idle picture also shows the desktop's earlier
   completed command, as expected for the same computer.
7. Invite the second SSO account through the owner's invitation API. Accept through
   the join page as an ordinary member and skip welcome setup. Create their own
   chat through the UI and wait for its completed Hello reply.
8. At both widths, read that member's own chat with status 200. Requests for each
   of the owner's two chats return 403. Each computer-view request returns 403
   without a ticket. The unavailable-chat page has no Watch button or canvas,
   and opens no desktop connection. A signed-out viewer request also returns 403.
9. Save screenshots and startup and service logs outside the slot. Run
   `run.sh package-down --id 1` and `down.sh --id 1`. Both exited 0; the package
   namespace is absent and slot 1 reports free.

The documented `OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` exception was
set for `package-up` only. This box has the reported swap and crash-dump conditions;
no host settings were changed. The free stand-in model ran real computer commands.
The model cost was **0 cents**.

## Inspected evidence

| Width | Idle | Output while Running | Finished command | Own chat | Other computer refused |
| --- | --- | --- | --- | --- | --- |
| 1280 px | [PASS](rework-1/idle-1280.png) | [PASS](rework-1/live-1280.png) | [PASS: 5102 ms](rework-1/result-1280.png) | [PASS](rework-1/admitted-member-own-chat-1280.png) | [PASS](rework-1/admitted-member-refused-1280.png) |
| 390 px | [PASS](rework-1/idle-390.png) | [PASS](rework-1/live-390.png) | [PASS: 5297 ms](rework-1/result-390.png) | [PASS](rework-1/admitted-member-own-chat-390.png) | [PASS](rework-1/admitted-member-refused-390.png) |

The [sign-in screen](rework-1/sign-in-required-1280.png),
[request results](rework-1/results.json) and
[visual check record](rework-1/qualification.json) complete this evidence.
CAPTURED means an image was saved. Each selected image was inspected before PASS.

The first harness run failed while opening the member's directly created chat.
The creation request returned before the page could read the new chat. A later
read confirmed membership, the personal assistant and that chat were available.
The helper now uses normal UI creation and waits for its completed Hello reply.
The corrected continuation passed on the same fresh install, with exit code 0.
Its four refusal checks cover both owner chats at both widths.

The desktop's short recording sampled the queue before output arrived. A further
command in an existing owner chat was watched through completion. Its selected
frame shows the first output line while Running. No product timeout or five-second
command duration changed. The original phone recording already showed live output.

The outer runner received SIGTERM before finishing teardown. Its cause is not
established. The corrected browser had exited 0. Explicit package and slot teardown
both exited 0 afterwards, and the free-slot check passed.

Raw files stay outside the repository: `fresh-dev-up.log`, `fresh-dev-status.log`,
`fresh-dev-down.log`, `packaged-up.log`, `packaged-services.log`,
`packaged-terminal-browser.log`, `member-diagnosis.log`, `terminal-followthrough.log`,
`packaged-down.log` and `packaged-slot-down.log`. Surplus frames stay there too.

## Source checks

- PASS: 59 focused tests twice, including two installed-image native tests per run.
  They cover a failed turn's controlled 1234 ms duration and sanitised helper errors.
- PASS: each of six deleted process, identity and turn guards fails its targeted
  test. Using the wrong member for chat authorisation also fails its refusal test.
  The [mutation record](rework-1/guard-checks.json) names each check.
- PASS: the CI replica shutdown failure was reproduced by holding an unrelated
  chat closer open. The reader fixture now uses the existing read-only server
  setting. All 10 related tests pass twice with unchanged access assertions and
  shutdown deadlines.
- PASS: installed-source checks, 400 image component licence checks, 516 collected
  notices, notice-file completeness and 85 package licence checks.
- PASS: typecheck, event catalogue (175 types), Knip, changed-file ESLint,
  Markdown and changelog lint. Privacy and secret scans run before every push.
- NOT RUN: paid-model qualification and the Kubernetes-only standalone viewer
  journey. The standalone desktop passes in the installed Docker runtime fixture.

The initial CI run for the approved product commit failed in the replica fixture's
shutdown after its access assertions passed. The fixture regression and fix are
included in the final source. Earlier incomplete access receipts remain in git
history; they do not supply the admitted-member PASS above.
