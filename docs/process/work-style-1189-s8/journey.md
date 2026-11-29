# Journey receipt cleanup

## Scope and outcome

PASS: removed 688 raw receipt files, 125,925 lines and 20,213,063 bytes.
The selection uses files added under `docs/process/` between
`4ac3e85ea769de242a76e064f96a634c3e193656` and
`2e24538b0e944935f9a3a613693b1b14bc41eec1`, the last main commit on
25 November 2026. The count is larger than the card's approximate 89,000 lines.
No receipts added outside this window were removed. All removed files were
unchanged between the cutoff and this branch baseline.

Removed `.log`, `.csv`, `.txt` and `.jsonl` files and six JSON captures larger
than 20,000 bytes. Copied their contents to private storage on the build box
before deletion. Raw files stay on the build box only; former links give file
names without private paths. Kept all Markdown reports, small JSON results,
screenshots, small extensionless result files and executable helpers.

Kept `licence-baseline.json` in `p5-4-images4`: `check-candidate.py` reads it to
check image licences. It is a tooling input, not a disposable journey capture.
Kept `benchmarks.jsonl`: it existed before the window. Its older records are
outside this slice. No tests, scripts, lint baselines or CI steps read any of the
removed files. Checked tracked consumers, relative file names and the four
baseline readers. Generic evidence and privacy scans enumerate tracked files;
staged deletions remove these files from their inputs.

## Journey evidence

PASS (accepted existing evidence): the latest fresh CORE PASS on this checkout's
main baseline is the [shared library and worker journey](../work-style-1189-s6/journey.md),
with [result counts](../work-style-1189-s6/result.json). It checked product commit
`10f378883f1d3a4c654b4ccd05475f2c34f3e0a1` on 29 November 2026:
37 passing checkpoints at 1280 and 390 px. Its enclosing runner was PARTIAL after
signal 143; the completed CORE checks passed and separate cleanup checks passed.
The receipt is on main at `f950d0124`.

Product code is unchanged. As authorised for this documents-only slice, this
existing fresh CORE PASS is the journey evidence. A new journey is NOT RUN.
No dev stack was claimed or changed. Optional journeys and packaged installation
remain NOT RUN as recorded in the linked receipt.

## Own checks

| Check | Result |
| --- | --- |
| Clean dependency installation | PASS: `npm ci`; no dependency changes |
| Deletion scope and unchanged cutoff contents | PASS: all 688 files |
| Markdownlint, without file arguments | PASS: 619 files, zero issues |
| Repository Lychee script, offline with fragments | PASS: 4,732 links, zero errors; 582 excluded |
| Process evidence, ledger and qualification index | PASS: 59 ledger rows; index consistency only |
| README baseline | PASS |
| Whole-stream read baseline | PASS: 305 known reads and five rebuild reads |
| Lint debt and dependency baselines | PASS |
| Knip | PASS: two existing configuration hints |
| Event catalogue | PASS: 175 event types agree |
| Changelog check | PASS |
| Public privacy and secret scans | PASS |
| Staged diff whitespace check | PASS |
| Typecheck | PASS: all workspaces, package and dev-stack |
| Operator document contract tests | PASS: two tests |

Full ESLint, root tests, web build and web tests are NOT RUN: no code
changed. Independent review and hosted CI are NOT RUN by this builder.

## Work log

- Read the card, owner decisions, builder instructions and engineering standard.
- Installed dependencies with `npm ci` and linked the existing local tools.
- Inventoried the commit window, checked consumers and copied raw files privately.
- Removed raw receipts and replaced their Markdown links with build-box notices.
