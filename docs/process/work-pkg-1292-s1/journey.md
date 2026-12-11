# Package allowlist repair

Journey on a fresh dev stack: NOT RUN.

The repair request explicitly uses source tests as proof and needs no dev stack,
application image build or packaged installation. No slot was claimed.
The next Approved application package run on main remains the orchestrator's check
after merge.

## Source checks

1. Read issue #1292 and traced the packaged model files. The chart starts
   `infra/dev-stack/secondary-models.ts`. Its model stub loads `memory-tool-model.ts`
   when handling Recall and Remember requests. The root `.dockerignore` already
   includes that file, so the image needs the allowlist entry.
2. Added the source check before changing the allowlist. Ran
   `nice -n 10 python3 infra/package/image-layers.test.py SourceReviewTests`.
   FAIL: the image allowlist refused `memory-tool-model.ts`, as reported on main.
   Committed the failing test first.
3. Added the Memory helper to the existing image allowlist with a comment explaining
   why it ships. The source check calls the saved-image test's existing assertion;
   it has no separate allowlist.
4. Ran the eight source checks twice after the repair. PASS: the real Docker context
   exceptions pass, while an unknown helper, a broad exception and a missing folder
   exclusion are refused. Each run took less than one second and used no Docker.
5. Added the source suite to pull request CI's image approval checks. It needs no
   image archive or application build. The saved-image suite still checks the real
   image during package approval.

## Limits

The saved-image suite and main's application package approval were NOT RUN locally.
Their result must not be inferred from the passing source checks.
No browser journey or screenshots apply to this source-only repair.
