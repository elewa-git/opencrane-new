# Memory

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Memory

**Helping an assistant remember**

Person saves a fact → **Check and recall it** → Correct or forget it

A person may want an assistant to remember a preference, then correct it later or have it
forgotten. People manage those facts here, and a configured personal assistant can use
permitted ones in a chat with Memory enabled. Personal information stays separate from group
facts and assistant notes.

## What it is responsible for

- Lists and searches memories the person may read. Search puts whole words and identifiers
  before prefixes, so `INV-12` comes before a pinned `INV-12-001`. Opening a fact shows its
  available sources.
- Saves human facts, corrections and forget requests, with checks for lost replies.
- Checks current access before reading private text or saving a change.
- Matches each agent request to the [signed turn](../../../../libs/memory/tools/README.robot.md#signed-tool-requests)
  before checking current permissions.
- Uses [Memory operations](../../../../libs/memory/operations/src/operations.ts) to
  report refusal reasons without logging private facts or tokens.
- Checks the facts behind each Recall result, including links saved before a correction.
- Records which facts an assistant loaded before returning their text.
- Allows an assistant to save or correct a personal fact only when all loaded facts are recorded.
- Previews eligible facts for a saved private turn without sending text to a computer.
- Records initial personal references in two checked steps and supplies the selected text once.
- Records choices, safe refusals and one checked spending allowance for a saved
  personal nightly scope. It does not start a computer or send a call.
  If a root was saved but its reply was lost, preparation finds that same root
  before checking whether a new night could start.
- Shows permitted readers a page of saved nightly choices and a safe detail for
  one choice. A private scope does not reveal itself through a bad request.
  Money stays unavailable until a saved spending record proves it.

When a loaded fact changes, expires or loses access, the saved withdrawal stops the
computer and asks the original browser to clear its completed reply. The reply identity
keeps this separate from later work in the same chat.

A memory fact is one saved piece of information. Its scope says whose memory it belongs to: a person, a group or an assistant's notes. [Grants](../../../../GLOSSARY.md#grant) say who may read and write it. Reads return unavailable while the [read table](../../../../GLOSSARY.md#read-table-projection), a database copy built from saved changes, is behind. A later request can succeed after the memory worker catches up. They need the memory worker and its existing private key directory. Destroyed or quarantined facts return status without text.

**Reading sources.** Each source is checked separately. Denied references stay hidden. A chat source requires current access and the latest join before the server looks up that message. A member statement is described without naming its author. Write permission is checked before inspecting a fact. Slow permission checks leave database connections free.

**Saving and correcting.** The server shares a small number of write places between members. Each member can have one active write and one waiting write across their scopes and browser sessions, leaving room for other people. Busy writers receive a prompt reply. A member can correct their own fact while its supporting facts and keys remain available. Saved command information repairs interrupted corrections and releases finished write reservations after a lost reply or forget. A fact's key stays available while a delayed write might still be saved.

**Forgetting.** A person can forget their own fact through HTTP. Group members can forget group facts and their group's assistant notes with both read and write grants. Personal assistant notes also require the assistant's owner and both grants. The fact is hidden immediately; the result says whether cleanup is pending, unavailable or finished. After a lost reply or restart, the person can check the original result with current rights without saving another change.

Forget can wait up to one second for each database lock when the database is slow.
Each wait also stops at the end of the original two-second access check. The server
checks access again after taking the locks and before saving the forget request.

**Assistant access.** A turn is one message and the assistant's reply. The memory tool server checks the AI gateway's signed [access token](../../../../GLOSSARY.md#access-token), a short-lived pass, alongside saved grants, current permissions, the bound assistant and recorded turn mode. It can return personal facts and permitted group facts or assistant notes. Every call checks the previously loaded references. The memory tool server checks each signed description of the turn once. It also checks whose memory the call may use and the proof required for a write.

The Memory part of a personal chat’s tool list accepts only the fixed Recall, Remember,
Correct and Forget definitions. Other reviewed tools can share that list.
Changed definitions and Ask or Block choices cannot enter those lists. Public discovery
still lists recall alone. Preparing a tool definition reads no facts and saves
nothing. Personal chats offer these tools on the member’s own assistant thread.
Remember allows ten seconds to prepare and five seconds to save and confirm its
result. It can wait up to one second for its database lock within that write limit.
It checks access, Stop and loaded facts before saving and before returning the result.
Each call still needs current grants and a signed pass from the AI gateway.

Recall, Remember, Correct and Forget load history before the gateway signs the short pass. The server keeps that data for one use and checks current access again. Correct saves one replacement with every other loaded fact as a dependency and preserves the original sources. Its receipt contains no text. A separate read checks the original agent receipt after a lost reply, without saving again. The next dispatch refuses the old loaded revision. Forget hides the exact loaded personal revision and returns its saved status. Personal writes check the same private key directory as the initial Memory load.
Initial Memory reads give busy services time to finish every check before returning facts.
Saving a change and using a signed tool pass keep their existing short limits.
Shared and routine chats keep their existing rules.

Recall saves its references before returning fact text or signed proof of what was read. Failed or uncertain saves return neither. A lost reply keeps the references and cannot send the same recall again. If the conversation closes during saving, the references remain readable but the ended context returns no text or proof. References keep personal and shared facts separate and cannot restart a turn or grant access. Chat summaries rebuild them using the models library's shared memory reader without loading fact text.

An assistant's personal write must name every loaded fact as a dependency. Any loaded group fact or assistant note prevents that write. Removed write access or a disabled assistant refuses the save within the original access deadline. The server checks again after reading the latest references, including when a grant was removed and restored during the write. The agent's own built-in memory stays disabled.

Before renewing a turn pass, the server checks every loaded fact and its current access. It checks after the last memory read and again after signing, within the original time limit. Correction, forgetting, expiry or lost access found by the final check returns no pass.
A correction or forget saved after that check is enforced at the next confirmation.
Renewing a pass releases no memory text. An invalid older memory record does not block ordinary message sending or stopping, but memory operations still refuse it. Facts with expired or unusable supporting facts are left out of private-turn previews. [Private turns](../../../../GLOSSARY.md#private-turn) on shared computers keep memory off until disk isolation has been proven live.

**Nightly choices.** A member can choose an assistant and paying group and explicitly accept a cost limit. The server checks their access and returns the saved choice. Only the person who set it up can read its blocked or missed history. The history contains dates and fact references rather than memory text, and reading it starts no work. Status shows whether facts are waiting and the next 02:00 UTC boundary. Execution is still disabled.

A saved invalidation can send Stop to the matching connected private turn. This internal
reaction confirms the saved event and the current turn identity before sending.
The bridge keeps the exact turn tracked after completion until the computer confirms
that its reply buffer is clear. A replacement turn keeps its own identity and access.
It does not require the former user to retain read access. Existing polling detects personal
corrections, forgets and expiry. Expiry checks the revisions saved at each load and every
supporting fact. An unrelated expired fact does not stop the turn. Polling checks the
saved requester’s membership and the requester’s and assistant’s required grants.
Confirmed loss clears the exact private reply, including after completion.
A saved Stop also tells the original browser to clear its delivered reply, even if
the computer finishes before the next check. Repeated checks send no duplicate notice.
A saved member removal, confirmed denial or saved assistant deactivation clears the reply
even when another permission check is unavailable. Unavailable checks alone leave the check pending.
An addition saved at expiry cannot block clearing output from an earlier loaded fact.
Recall saves the time used to check its facts and checks access after the last database
read, immediately before returning text. A Stop, removal, closure or replacement saved
during that read refuses the result, even before the computer receives the withdrawal.
It saves the loaded references before returning a result through the gateway. If saving
fails or its outcome is unknown, the caller receives no fact text. An uncertain result
is never sent again automatically.
Reasoning and tool reports saved during Recall's final query update its append position.
Changed Memory records, ended turns and lost access still refuse the result.
Refused tool calls log a fixed reason without facts, credentials or raw errors.

## Main files

| File | What it does |
| --- | --- |
| [http-failure.ts](http-failure.ts) | Return the same safe response when a read or write loses access. |
| [routes.ts](routes.ts) | Check access and request [saved facts](../../../../libs/memory/history/README.md) or an [earlier nightly choice](../../../../libs/memory/maintenance-history/README.md). |
| [Memory access](../../../../libs/memory/main/README.md), [Write admission](../../../../libs/memory/write-admission/README.md) | Check scope permissions and share capacity between writers. |
| [Agent evidence](../../../../libs/memory/agent-evidence/README.md) | Match the assistant’s turn and the facts it saw. |
| [commands-routes.ts](commands-routes.ts) | Check the session, pass writes to [Memory changes](../../../../libs/memory/changes/src/README.md) and return the result. |
| [Command recovery](../../../../libs/memory/changes/src/README.md) | Track unfinished writes so recovery keeps the right keys. |
| [mcp.ts](mcp.ts), [mcp.types.ts](mcp.types.ts), [Tool writes](../../../../libs/memory/tool-writes/README.md), [Recall](../../../../libs/memory/recall/README.md) | Serve assistant recall, remember and personal correction tools with proof of loaded facts. |
| [Revision checks](../../../../libs/memory/turn-privacy/src/watch-revisions.ts) | Watch changes to the facts a private turn received. |
| [Withdrawal](../../../../libs/memory/turn-privacy/src/README.md), [Private turns](turns/README.md) | Ask Turn privacy to confirm the saved withdrawal. Send Stop to the matching computer. |
| [Initial delivery](../../../../libs/memory/initial-delivery/src/README.md) | Check membership and private keys before releasing personal facts for a turn. |
| [Turn preview](../../../../libs/memory/initial-delivery/src/preview.ts), [Nightly settings and allowance](../../../../libs/memory/maintenance/README.md) | Preview private-turn memories and check one nightly allowance. |

## How it connects

People manage facts through the website, and assistants request them through signed calls
that are checked each time.

```mermaid
flowchart LR
  server["Server"] -->|handles checked memory and maintenance requests| memory["Memory"]
  memory -->|reports timing and safe reasons| logs["Memory operations"]
  memory -->|checks access to saved facts| rights["Memory access"]
  chat["Chat"] -->|supplies saved turn facts| memory
  memory -.->|checks private keys| isolation["Isolation"]
  gateway["AI gateway"] -->|passes checked recall, remember, correct and forget calls| memory
  memory -->|clears withdrawn or stopped private replies| chat
  memory -->|checks access, facts, nightly records and allowance| models["Models library"]
  memory -->|saves changes and checks revisions| changes["Memory changes"]
  memory -->|prepares reads and records the returned revisions| recall["Memory Recall"]
  memory -->|confirms a withdrawal before sending Stop| privacy["Memory turn privacy"]
  memory -->|requests one authorised page| history["Memory history"]
  history -->|reads saved facts| database["PostgreSQL"]
  memory -->|supplies initial input once| computer["Computer input renderer"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is access still current?"} -->|Yes| yesPath["Return the permitted fact"]
  decision -->|No| noPath["Withhold its text"]
```

- Current access is checked before private text is shown or a change is saved.
- Forgetting a fact hides it but does not erase the chat history, and clean-up status is
  reported separately.
- An assistant cannot save a personal fact after loading group facts or assistant notes.
- Nightly choices can be recorded and reviewed, but they start no computer.
- Private turns on shared computers keep memory off until disk isolation is proven live.

<details>
<summary>Technical details</summary>

The [server](../../README.md) registers requests for the [website](../../../web/README.md) and the memory [tool server](../../../../GLOSSARY.md#mcp-server-tool-server). [Members](../members/README.md) and [chat](../chat/README.md) supply current access and turn facts. [Integrations](../integrations/README.md) and the [models library](../../../../libs/models/README.md) apply the same final tool-call checks as other tools. [Background workers](../../../ops/README.md) maintain the encrypted memory read tables and keys.

[Initial personal records](README.robot.md) describe the separate preparation and load commands.

Initial personal loading reads the deployment collector's protected results. It refuses
missing or stale results and checks saved membership before other dependencies.
Preparation and loading each keep their original access positions and permission decisions.
Each confirmation reads the latest change number for each access history together.
It checks membership results first so another failed read cannot hide a saved removal.
A successful check of the same tool catalogue keeps access valid. A failed check,
expired catalogue or changed tool rule still refuses the turn, even after a later renewal.
Loading returns status only. A separate internal consumer receives the selected text once,
after checking current facts, access and deployment results. It includes changes found
in the final event reads before delivery. Other conversations can keep
writing during these checks. A failed check keeps the same block for a fresh check; a lost
consumer reply never permits another delivery. Qualified private starts use this consumer
before receiving credentials. Personal chats use the ordinary member-owned thread.
The isolated-thread helper keeps its separate deployment checks.

The [memory contracts](README.robot.md) describe personal
write receipts and status reads after a lost reply. Remember, Correct and Forget check the current turn,
Stop requests, computer generation and access again before saving. A Stop or computer
replacement saved while the call waits for its database lock prevents the write,
even if the computer has not yet removed the caller. Correct keeps every other loaded
reference and excludes the replaced fact from its dependencies. After saving, Correct and Forget check
access, the current turn and the original time limit again before returning the receipt.
The isolated-thread helper keeps its separate deployment checks.

Remember reuses the tool policy checked for that call. It still checks current
permissions, changed tool rules and the original time limit at each confirmation.
It reads later chat changes before its final full access check. The same checks run
before saving, at the append and before returning the receipt.
Safe timing logs show which check or saving step refused a call.

A Forget receipt confirms that the fact is hidden. Cleanup stays pending until a saved
cleanup result confirms completion. Checking the original receipt creates no keys and
never decrypts the forgotten value.

Browse [all server entry points and request handlers](../README.md).

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/memory/{facts,changes,maintenance}
```
