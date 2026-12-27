# Welcome survey screen receipt

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Welcome survey screen receipt

**Completing the welcome survey**

Sign in for the first time → **Enter a name and pronouns** → Describe current work

New people begin the welcome survey by giving their name and, if they wish, their pronouns.
This record shows that first step, including a name error, a failed save and the choice
offered when saved steps return. The work step was captured in a later record.

Reviewers use the desktop and phone captures to check layout and displayed states with
simulated replies, while live server access and a fresh installation journey have not been
run.

These captures use intercepted API replies and reduced motion. They show the page
at 1280px and 390px, without a development stack. The capture checked that
visible controls are at least 44px, the Back link stays within the viewport,
and the page has no horizontal overflow.

| State | Result | What the capture shows |
| --- | --- | --- |
| ONB-10 | PASS | A new person's name and optional pronouns form. |
| ONB-11 | PASS | A linked name error with no save. |
| ONB-12 | PARTIAL | The work step is captured in the [next screen receipt](../screen-p4-19-survey2/README.md). |
| ONB-15 | PASS | Saving, known failure and unknown save outcome. |
| ONB-16 | PARTIAL | Two saved steps and the real time are captured in the [next screen receipt](../screen-p4-19-survey2/README.md). |
| ONB-17 | PASS | Loading, failed read with retry, and a choice when saved steps return. |

The captures check layout and displayed states. Live API access and a fresh-install
journey are NOT RUN. The work step, style and tasks are for a later part.
