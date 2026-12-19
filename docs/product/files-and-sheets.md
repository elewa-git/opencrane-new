# Files, Sheets and internal apps

This is the design for [#1224](https://github.com/elewa-git/opencrane-new/issues/1224).
Start with private file revisions, then reuse and reviewed internal sharing. Design static
reports alongside Sheets. Deliver Sheets before interactive artefacts. Design app
hosting separately before enabling it.

## Revise a file in private

Start with a PDF in one private chat. A member can attach it or ask the assistant
to create it, then request changes to a specific saved version. A version's bytes, source and
author stay fixed. Make version 2 current only after a clean scan. While it
is being prepared, rejected or awaiting a scan, members can open version 1.

Restore an earlier version by creating a new version with its checked bytes and a link
to the original. Restoration uses no model call. A change uses the version the member
reviewed. Concurrent changes leave newer drafts intact and ask the member to review
the current state before trying again. If a reply is lost, check the original request
for its saved outcome. Reload shows the same versions and checks current access.

## Reuse and share a file

Pick an exact version from private Files. Show its source and version before sending
it to another chat. Every open and download checks current permissions. Treat each
reference as private until reviewed and shared. Revocation or deletion applies to old
references as well as the file itself.

When someone attaches a document or posts an OpenCrane document link in a group chat,
offer to share it with that chat, as in Teams. Show the exact version and who can
open it before saving the grant. Ordinary links carry no permissions of their own.
An authorised publisher can also review a grant to the whole organisation. Say that
new members of the chosen audience can gain access. Record who granted or revoked
access, the version, the audience and the time. A revoked grant closes that path,
including access through old messages. Any independent grant still applies. Public links stay off.

Use a content hash to find matching bytes within the organisation and link to the
stored bytes when they are eligible for reuse. Deduplication happens inside storage.
Keep separate ownership, scan eligibility, version and access records for each
logical file. A hash, upload response or error must reveal no private match or give
access to another file. Removing one reference leaves other authorised references
usable. Apply the deletion rules to the bytes when their last retained reference ends.

## Develop and maintain Sheets together

Sheets are database tables people and agents can create and maintain together. A
member can read rows, add or correct information and review changes to the table's
structure, such as adding a column. Give members and agents explicit permissions
to read rows, edit rows, change the structure or manage access. Record which member
or agent changed each row or table definition. Show conflicts against the version
each editor opened and preserve newer changes. Save business changes as events so
the tables and permissions can be rebuilt.

For grant tracking, one Sheet lists funding websites to check, with an owner and last
check date. A weekly routine uses the approved proxy to check those sites and record
new grants or subsidies in a second Sheet. It records the source, deadline and when it
found each grant. A member can add a grant, correct a deadline or review a proposed
status column. A repeated run updates the same grant record. The two tables give the
team a shared record it can review and improve.

Sheets hold the current structured records used by people, agents and apps. Memory
holds saved facts and personal preferences for later recall. [#98][memory-controls]
covers Memory controls and [#1304][memory-search] covers exact and semantic retrieval.
A recalled fact grants no Sheet rights. Read the current Sheet when the answer depends on its rows.

## Display reports and design internal apps

Render static HTML reports in the OpenCrane house style in an isolated viewer with
scripts and network access disabled. After Sheets, design a separate restricted
frame for active content such as a calculator, with only the inputs and actions it
needs. Keep app hosting outside this reporting step.

Design internal apps as a separate subsystem inside the organisation's installation.
Build on OpenCrane Sheets, Collections and its access controls. Give each app its own
identity, storage, resource limits and budget. Provide a reviewed starter with the
house style, storage, dependency rules and size limits. Apps can use original layouts
and business rules beyond the starter. Access to records and tools still follows the
app's grants. An existing OpenCrane session opens an authorised internal app without
a second sign-in. External sign-in and public hosting are out of scope. Cross-organisation
sharing is a future design question.

Keep personal drafts visible only to their creator. Before publishing an app, review
its audience and permissions and transfer custody explicitly to a named company
custodian or group. Manage app invitations and revocation in the app subsystem.
Before hosting, define who operates and supports it, how to stop it and how to
back up, restore, export, retain and delete its data. Restore must apply erasures
recorded since the backup.

Keep app execution and [scheduled routines](../specs/phase-4/p4-24-routines.md)
separate. Use the existing scheduler. Record each routine's requester, assistant,
identity, grants, payer and applicable budget. Isolate its storage and limit its
resources. Plan for pausing, shutdown, backup and recovery. Keep a run history. Losing a grant blocks the next action. Opening or sharing an
app link grants no routine access and starts no run.

In a shared subchat, authorised participants may send a message and start a turn
with a shared assistant. Both actions require explicit creator consent, a visible
payer and current membership and tool grants. Test both actions through their real
write routes. File and app grants confer no subchat rights.

## Fresh-install acceptance journeys

- **Private revision.** Request changes to version 1. Simulate a failed scan and verify
  version 1 opens. Accept version 2, then restore version 1 as version 3 with matching
  bytes and no model call. Check a concurrent edit, a lost reply and access after reload.
- **Reuse and sharing.** Reuse a fixed private version from a second chat. Verify that
  someone else cannot open it before grant review. Share by attachment and link. Check
  a late joiner, an excluded member and an organisation grant. Revoke access and open an
  old link. Verify that uploading identical bytes reveals nothing about a private copy.
- **Sheets.** Check two funding sites and save synthetic grants. Re-run the same
  occurrence and verify no duplicate rows. Have a member add a note and change the
  structure with permission. Check a stale edit and revoke the agent's write access.
- **Reports and apps.** Verify that a static report executes no script and makes no
  network request. Once the later app stage is ready, open a group-owned app through
  an existing session, revoke a member and verify that a saved link fails. Restore a
  backup and confirm erased data stays inaccessible.
- **Shared subchat.** Send a message and start a shared assistant turn as a participant
  with creator consent and current grants. Revoke one required grant and check the two
  write routes reject the next requests.

These journeys are planned. Live results are NOT RUN.

[memory-controls]: https://github.com/elewa-git/opencrane-new/issues/98
[memory-search]: https://github.com/elewa-git/opencrane-new/issues/1304
