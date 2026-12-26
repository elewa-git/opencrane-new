# Membership and identity checks

## Invitation and survey

Use `@opencrane/events/parse` on `member.invited` and `member.joined`.
Keep examples with an omitted assistant choice as well as explicit choices.
The first owner cannot supply that invitation field. The survey example uses a
synthetic ciphertext and matching digest. Check its member, actor, subject,
generation and step before accepting the saved answers.
Only the system worker can save a welcome completion. Reject another worker,
the member's identity or a mismatched personal subject. Reject a survey step
if it claims to come from the completion worker.

## Group membership and identifiers

Compare the group command with saved conversations and assistant records.
A new group leaves room for the access entries that the command still needs.
An older group with 100 members must remain readable.

The ID cases pin the two earlier patterns independently. The legacy receipt check
can still read earlier references that a new record ID would reject.
A model ID can contain a dot. The server ID on a grant cannot.

## Verification

Use `nice -n 10 npx vitest run --maxWorkers=1 tests/events/people/test`.
The package has development dependencies only. No external identity provider is involved.
