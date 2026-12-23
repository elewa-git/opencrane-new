# Populated pilot update and rollback

Latest journey on a fresh dev stack: PASS

## Current run

- Date: 28 November 2026.
- Product commit: `2d53dec824a0520981e14f91af01bc31f66187fd`.
- Environment: fresh packaged installation in `opencrane-package-1`, slot 1.
- Admission: slot 1 was claimed when available; the source checkout and package
  were tied to the expected branch and product commit. The stand-in model was used.
  The documented `OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` setting was
  used for package installation and update commands on this development host.
- PASS: the fresh CORE startup and separate journey completed. The chat stream
  produced a reply, member and access checks passed, and PDF upload and preview
  worked at 1280 px and 390 px. The earlier CORE cursor timeout was not repeated;
  no CORE retry was needed. The slot was cleaned up and reported free before package
  qualification began.
- PASS: installed previous main `86a33d13014cb72f785cfb1f3619573a70745961`,
  created a member and chat, sent a message, and shared a PDF. The member received
  a stand-in reply and downloaded the original PDF byte-for-byte at both widths.
- PASS: an operator package update from a fleet-marked shell was refused. Helm
  history and package state stayed unchanged.
- PASS: generated a new backup with deliberately changed bytes. The operator
  update refused before Helm changed. The saved chat and PDF stayed available, and
  new stand-in replies completed at 1280 px and 390 px.
- PASS: updated the populated installation to this PR head. The verified backup,
  namespace, volumes, setup job and sign-in state were checked. Sign-in, saved chat,
  original PDF download and a new stand-in reply passed at both widths.
- PASS: guarded manual rollback restored the recorded image pins and retained data.
- PASS: forced a readiness failure during another update. Automatic rollback
  restored Helm revision 4, the recorded images and original data. Before teardown,
  sign-in, saved chat, original PDF download and a new stand-in reply passed at
  1280 px and 390 px.
- PASS: saved screenshots and safe evidence logs, removed the temporary sign-in
  app, and tore down slot 1 after all post-rollback browser checks.

The fresh previous-main browser journey needed two operator retries after the first
Zitadel password refusal and an invalid claim-token harness input. A fresh private
one-time token was issued for the empty slot-1 installation; no product code changed.
The later previous-main journey passed. The package update path also rebuilt and
scanned its qualification computer image twice, which extended the run. Safe logs
remain outside the repository; credentials and raw private files are not included.

### Current screenshots

| Check | 1280 px | 390 px |
| --- | --- | --- |
| Fresh CORE workspace | [Workspace](screenshots/workspace-1280.png) | [Workspace](screenshots/workspace-390.png) |
| Previous-main member chat | [Chat](screenshots/member-chat-1280.png) | [Chat](screenshots/member-chat-390.png) |
| Fleet-marked refusal | [Refusal](screenshots/unsafe-refusal-1280.png) | [Refusal](screenshots/unsafe-refusal-390.png) |
| Corrupt-backup refusal and saved file | [File](screenshots/unsafe-refusal-file-1280.png) | [File](screenshots/unsafe-refusal-file-390.png) |
| New reply after refusal | [Reply](screenshots/unsafe-refusal-new-reply-1280.png) | [Reply](screenshots/unsafe-refusal-new-reply-390.png) |
| Updated saved chat | [Chat](screenshots/updated-1280.png) | [Chat](screenshots/updated-390.png) |
| Updated original PDF preview | [Preview](screenshots/updated-file-1280.png) | [Preview](screenshots/updated-file-390.png) |
| Updated new reply | [Reply](screenshots/updated-new-reply-1280.png) | [Reply](screenshots/updated-new-reply-390.png) |
| Chat after automatic rollback | [Chat](screenshots/automatic-rollback-1280.png) | [Chat](screenshots/automatic-rollback-390.png) |
| Original PDF after automatic rollback | [Preview](screenshots/automatic-rollback-file-1280.png) | [Preview](screenshots/automatic-rollback-file-390.png) |
| New reply after automatic rollback | [Reply](screenshots/automatic-rollback-new-reply-1280.png) | [Reply](screenshots/automatic-rollback-new-reply-390.png) |

### Current source checks and limits

- PASS: [CI](https://github.com/elewa-git/opencrane-new/actions/runs/46171667511),
  [application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46176463914)
  and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46176466834)
  passed for exact PR head `2d53dec824a0520981e14f91af01bc31f66187fd`. The approval
  artifacts were available for package preparation.
- NOT RUN: full local root test suite, as requested.
- NOT CLAIMED: independent review or a full production pilot cutover.

Only slot 1 was used. Slot 2's live pilot, its forwarder on `127.0.0.1:25206`,
port `44200`, the owner stack and Tailscale Serve were left alone. The PR worktree
was clean before the receipt update. Slot 1 was released after evidence capture.

## Previous run

The earlier interrupted attempt was repeated before these fixes. That run kept
slot 1 installed until every check below passed. Its result is historical evidence.

### Run details

- Date: 28 November 2026.
- Environment: fresh packaged installation in `opencrane-package-1`, claimed slot 1.
- Previous main: `86a33d13014cb72f785cfb1f3619573a70745961`.
- Approved PR product commit: `860daa5725ab8ca09bc380d42a810148ae88d2c8`.
- Journey: install the previous main, create a member, chat, message and shared PDF,
  update to the approved PR commit, then force an update failure and check automatic
  rollback in the browser before cleanup.
- The application and scanner approval artifacts were present and unexpired before
  both package preparations. The update used the approved product commit.
- The documented `OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` setting was
  used for this development host's package installation and update commands.
- The small [result summary](result.json) records the image digests and browser checks.
  Safe run logs are retained outside the repository as `source-run.log`,
  `upgrade-run.log`, `package-upgrade.log` and `expected-update-failure.log`.

### Steps and results

1. PASS: prepare and install the previous-main package on fresh slot-1 storage.
   Sign in as the first owner, connect the local stand-in, invite a member and enable
   member chats.
2. PASS: the invited member signs in, sends a message and receives a completed reply
   at 1280 px. The member downloads the shared PDF byte-for-byte. The saved chat and
   original PDF also work at 390 px.
3. PASS: update the populated package to the approved PR product commit. The copied
   backup verifies before the change. The namespace, volumes, sign-in Secret and
   completed setup job keep their identities. The updated release uses the recorded
   image pins. Sign-in, saved chat, original PDF and a new reply pass at 1280 and
   390 px.
4. PASS: guarded manual rollback returns to the recorded previous image pins and
   keeps the saved data and installation identities.
5. PASS: force the next update to fail by giving the disposable web deployment an
   unreachable readiness port. Automatic rollback restores the recorded image pins
   and data. Before teardown, the member signs in, reads the old chat, downloads the
   original PDF byte-for-byte and completes a new reply at both 1280 and 390 px.
6. PASS: save screenshots and the result summary, then remove the temporary sign-in
   app and tear down slot 1.

### Screenshots

| Check | 1280 px | 390 px |
| --- | --- | --- |
| Previous-main member chat | [Chat](screenshots/member-chat-1280.png) | [Chat](screenshots/member-chat-390.png) |
| Updated saved chat | [Chat](screenshots/updated-1280.png) | [Chat](screenshots/updated-390.png) |
| Updated original PDF preview | [Preview](screenshots/updated-file-1280.png) | [Preview](screenshots/updated-file-390.png) |
| Updated new reply | [Reply](screenshots/updated-new-reply-1280.png) | [Reply](screenshots/updated-new-reply-390.png) |
| Chat after automatic rollback | [Chat](screenshots/automatic-rollback-1280.png) | [Chat](screenshots/automatic-rollback-390.png) |
| Original PDF after automatic rollback | [Preview](screenshots/automatic-rollback-file-1280.png) | [Preview](screenshots/automatic-rollback-file-390.png) |
| New reply after automatic rollback | [Reply](screenshots/automatic-rollback-new-reply-1280.png) | [Reply](screenshots/automatic-rollback-new-reply-390.png) |

### Source checks

The package update ran at approved product commit `860daa5725ab8ca09bc380d42a810148ae88d2c8`.

- PASS: [CI](https://github.com/elewa-git/opencrane-new/actions/runs/46140906796),
  [application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46140903233)
  and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46140905289)
  passed for that exact commit, with artifacts available for this run.
- PASS: the previously recorded gateway, rollback, backup, image, typecheck,
  event-catalogue, Knip, changelog, Markdown and scoped ESLint checks remain as listed
  in the source receipt. No product source changed during this journey rerun.
- PASS: current Markdown lint, typecheck, `check:events` (175 event types), changelog,
  public privacy and secret scans. Knip completed with two existing configuration hints.
- NOT RUN: full root test suite, as requested.
- NOT CLAIMED: independent review.

### Safety and cleanup

Only slot 1 was used. Slot 2's live pilot, the owner stack, port 44200 and Tailscale
Serve were left alone. The temporary sign-in app was limited to the `OpenCrane 2 Dev`
organisation and removed after the browser checks. The stack was torn down only after
the post-rollback screenshots and result summary were saved. Raw logs and private
inputs remain outside the repository.
