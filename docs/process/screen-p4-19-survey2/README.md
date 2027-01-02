# Welcome survey work step screen receipt

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Welcome survey work step screen receipt

**Completing the welcome survey**

Enter a name → **Describe work and check groups** → Resume at the third step

The second welcome step asks a new person about their work and shows their current group.
This record covers saving that answer, recovering from errors and warning that a change will
clear later answers. The style and task steps were unavailable at the time.

Reviewers use the captures and 35 passing test cases to check the step with simulated
replies, where a failure could mean later answers are cleared without confirmation. Live
membership changes and a fresh installation remain unproved.

These screens use intercepted replies and reduced motion. They do not use a
development stack. The capture checked both 1280px and 390px widths for horizontal
overflow, visible 44px controls and a Back link that stays in the viewport.

| State | Result | What it shows |
| --- | --- | --- |
| ONB-12 | PASS | Work text and one current group, read only. |
| ONB-12 byte error | PASS | A linked UTF-8 byte error. |
| ONB-12 groups failed | PASS | Continue is blocked until Try again reads groups. |
| ONB-12 later steps | PASS | Changing saved work warns that later answers will be cleared and asks for confirmation. |
| ONB-12 groups changed | PASS | Changed current groups are named before the saved group list can be replaced. |
| ONB-15 on step 2 | PASS | Saving, known failure and unknown outcome. |
| ONB-16 | PASS | Resume at step 3 with two saved steps and the real saved time. |

The screenshots show layout and intercepted browser states. A fresh-install
journey is NOT RUN. Style and task steps remain unavailable.

The focused survey tests passed 35 cases after the fix. They include late 401 and
403 group reads after Back, an older refused read after a newer successful read,
and a late successful read that leaves the previous step unchanged. They also
check that a step 2 change sends nothing before confirmation, then rereads
progress after saving. These tests use fixture replies and do not prove live
membership changes.
