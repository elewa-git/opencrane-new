# Invitation sign-in on fresh installs

Journey on a fresh dev stack: NOT RUN. No package install or browser check started.
The application image approval failed on the approved source commit, so the required
reviewed application image was unavailable. The scanner approval succeeded.

Date: 11 December 2026. The approved source commit was
`8e1afc451f7fdc2af580a8561fab81aacab574d5` on `main`. The application approval job
failed its packaged-file allowlist test: `memory-tool-model.ts` was not listed among
the allowed development stack files. The job produced no application approval artifact.
The main branch CI run was still in progress when this receipt was written.

Package approval also checks the checked-out branch name as well as the commit. This
worktree is on `work/invite401-1239-run3`, while the available scanner approval belongs
to `main`. It therefore could not use that approval as if it belonged to this branch.
No package command was used to bypass either check.

Slot 1 was the permitted secondary slot. It remained free, with no package namespace
created. The live pilot in slot 2 was left alone. No model calls were made and no
screenshots were created.

## Requested checks

| Check | Width | Result |
| --- | ---: | --- |
| Invitation 401 message and return link | 1280 px | NOT RUN |
| Invitation 401 message and return link | 390 px | NOT RUN |
| Sign in on the second fresh install | 390 px | NOT RUN |
| Full teardown between fresh installs | Slot 1 | NOT RUN |

The expected result is an expired-session message and a link back to the same
invitation. Package preparation did not complete, so none of these results were
observed. No product behaviour was assessed.

## Result summary

- Journey: NOT RUN because the approved application image was unavailable.
- Application image approval: FAIL on the allowlist test described above.
- Scanner image approval: PASS; its artifact was present and unexpired.
- Package installation and browser checks: NOT RUN.
- Slot 1: free; no package namespace was created.
- Model spend: 0 cents.
