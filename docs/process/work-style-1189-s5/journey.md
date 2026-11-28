# Website style check

Journey on a fresh dev stack: NOT RUN

Source checks are in progress. The fresh CORE journey will run on secondary
slot 1 after the checks pass. The live pilot uses slot 2 and is excluded.
No change to website behaviour is intended.

## Scope

The date window starts at `4ac3e85ea` and ends at
`2e24538b0e944935f9a3a613693b1b14bc41eec1`, the last main commit on
25 November. The [scope list](scope.json) records changed files, files shared
with open pull requests and files left for another part.

The cleanup names request inputs and upload callbacks, separates schema steps
and expands one-line branches. Existing schemas and upload state are reused.
It adds no dependency or public API. It changes no event, validation rule,
request order, timeout or retry. No size limit is raised.

Package responsibilities and processes are unchanged. The package README files
are also shared with open pull requests and remain unchanged.

## Tests before restructuring

The first baseline passed 46 tests in six files. It covers provider chat setup,
personal keys, assistant choices, upload delivery, assignment and key notices.
The integration-detail baseline passed 26 tests. Another baseline passed
144 tests in three files, including review changes, fast Enter and the workspace.

One intermediate build failed because a named callback did not retain the
TypeScript check that a file id exists. Capturing the checked id before defining
the callback fixed it. The next build passed. No assertion or timeout changed.

No test source changes. Existing tests pin the behaviour before this mechanical
cleanup; there is no new behaviour or bug fix requiring a failing regression test.
No independent review was run by this builder.
