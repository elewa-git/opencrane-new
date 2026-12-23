# Computer admission journey

Journey on a fresh dev stack: PASS

## Source checks

- PASS: the generated volume condition accepts the real computer template.
- PASS: changing any in-memory folder's size to 32 MiB is refused.
- PASS: the changed tests passed twice. Removing the size check made the refusal
  test fail; the check was then restored.
- PASS: typecheck, event catalogue, knip, changelog lint and Markdown lint.
- PASS: the CI test-selection checks (58 tests).
- PASS: JavaScript lint with the repository's rules for plain Node scripts.
  The normal configuration excludes infrastructure. A temporary configuration
  applied those rules to the two changed JavaScript files.

## Live steps

1. Waited for spare slot 1 and five minutes with the one-minute load below 6.
   Slot 2 is the live pilot and was left alone.
2. Claimed slot 1 and ran `up.sh --fresh --id 1` with the free model stand-in.
   Startup completed successfully, including the existing browser journey.
3. Signed in as a member through Playwright from the installed dependencies,
   against slot 1's origin. The member's computer started and became ready.
4. Opened the computer view at 1280 and 390 px. Both showed desktop pixels.
   The existing viewer checks also passed controls, assistant replies and access removal.
5. Checked the installed Kubernetes policy with server dry runs. The real template
   pod was accepted. Changing the web folder from 8 MiB to 16 MiB was refused by
   the computer admission policy.
6. Ran `status.sh --id 1`: all processes were running and all health checks passed.
7. Copied both screenshots and the small result summary before teardown.
8. Ran `down.sh --id 1` successfully and released the slot.

The tested product commit is recorded in [results.json](results.json).
Startup output and policy replies are kept outside the repository as `startup.log`,
`policy-original.log` and `policy-changed.log`.

- [Computer view at 1280 px](computer-view-1280.png)
- [Computer view at 390 px](computer-view-390.png)

The folder-size refusal is checked by the automated test. A member cannot change
these Kubernetes folder limits through the website.
