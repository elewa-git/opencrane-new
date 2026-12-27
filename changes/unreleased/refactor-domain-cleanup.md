- Spend an MCP permit when the first tool upload starts. A second request
  cannot use it while that upload is incomplete or after a malformed or
  oversized request, even through another listener on the same Gateway.
  Reject a leading byte order mark that changes the
  approved request bytes.
- Stop accepting private commands if Budget loses its writer lease.
  Check the same database connection before changing the spending period
  and again before expiring reservations.
- Prevent a second MCP call when the event log returns an earlier start or
  cannot confirm which attempt saved it. Keep the first call open for its result.
- With a connection secret store configured, members can save and rotate personal
  MCP keys on Server. A verification agent requests the approved identity tool
  through Agent Gateway. Server checks access again before recording the account.
  Fresh packaged installations still lack this store and refuse to save a key.
- For personal MCP calls, the Gateway adapter waits for the approved destination
  to authenticate over HTTPS. If permission expires or the caller disconnects
  during setup, the adapter withholds the credential. Keys stay out of events
  and logs.
- Send signed budget, provider, personal plan and child start commands to
  Agent Gateway on a private port for each installation. Approver returns
  404 for those commands. Keep tool permits, settlement and Memory on
  their own listeners.
- Use a dedicated verification agent for a paid model test. It sends the fixed
  question through Agent Gateway with the signed command and budget reservation.
  A connection check still only lists models.
- Inspect large text uploads without holding a second copy of every character.
  The size limit and the checks for unsafe characters stay the same.
- Route nightly Memory preparation through a private Agent Gateway port.
  Only the dispatcher receives its address. Approver refuses this request.
- Tell members when a Memory request is invalid so they can correct it.
  Reserve the service outage message for requests that could not be checked.
- Run the catalogue installation agent inside Agent Gateway. Server records
  registrations and shows their status. The private route for reading tool
  descriptions no longer listens on the web server.
- Keep whole-stream read limits when source files move. Check renamed readers
  and the source of every application.
- Block new HTTP requests in Angular component files. Stores own new calls.
- Check event writers against the domain map and prevent new exceptions.
- Give Admin API its own private Service and replica count. Pause every replica
  during backup and leave writes stopped throughout recovery. Verify that
  a retry returns the same saved change and a demotion takes effect before
  the role lookup catches up. Installed traffic still goes to Server.
- Read full event histories through Event Store. Preserve the original order,
  deadlines and checks that events belong to the same silo.
- Use the Isolation library for network checks and Kubernetes computer operations.
- Keep existing provider key and credential storage together in the Secrets library.
- Give each library a domain guide. Server and Ops import only the assistant
  operations they need. Remove the forwarding package and both Agents indexes.
- Show existing problems and new failures separately in CI. Check library
  size, app folders, forwarded exports, process ownership, typed replies,
  domain values, Angular state, documentation and the saved dependency graph.
- Start file inspection and the private network listener in Server. Ignore
  late worker messages after shutdown and prevent reuse of a failed permit.
- Run supervised private Memory checks from Server. Validate the reply to
  each challenge and keep incomplete or changed installations unqualified.
- Give model usage, Computer report names and Memory read replies separate
  packages. Check every Protocol package and its tests as it joins the repository.
- Check nested workspaces in CI and show their application dependencies in
  the [workspace map](../../docs/architecture/workspaces.md).
- Check invitations, role changes, ownership and removals in People. Use
  Conversations to check access to a private chat or a group conversation.
- Put desktop access, connections and temporary control in Computers.
  Keep the switch for taking control off.
- Keep survey, persona review and welcome chat requests in Web stores.
  Use one progress reader and check each reply through Protocol.
- Check tool inventories and stop hosted tools through the Tools catalogue.
  After a lost start reply, verify the writer and current image approval before
  requesting any tool descriptions. Hosted discovery remains disabled in the package.
- Keep tool installation, review and publication requests in Web stores.
  Check each saved receipt against the request in Protocol.
- Show Open when a session status has no label, including a name inherited
  from a JavaScript object.
- Check explicit and inferred types in Web and Protocol during repository lint.
- Use the same personal assistant ID for onboarding, grant checks and
  computer startup. People derives it from the silo and member.
- Keep retired model prices available for late receipts while limiting new
  requests to active models.
- Check chat replies before clearing a draft. Look up the original command
  if the reply is lost or malformed. Reject malformed saved tool fields before
  showing a comparison for approval.
- Keep an upload or screenshot unconfirmed if its receipt lacks a valid file
  ID or saved position, or gives an invalid scan warning. Reuse the same
  request ID when retrying.
- Stop provider setup if a saved position or change receipt is invalid. Check
  the original command when a write reply is lost to avoid repeating paid work.
- Check for a viewing ticket and session id before opening a computer view.
  Ignore late replies after switching chats and validate each permission
  notice before passing image bytes to the viewer.
- Keep an approval unconfirmed when the reply lacks a saved decision. Stop
  pending approvals if the person leaves while saving a permission choice.
- Keep text from a mismatched Memory page or detail out of the current
  panel. Drop links when access to the source conversation is refused.
- Check the original edit or removal request if a Memory receipt names the
  wrong revision. Keep completed cleanup visible when an older reply arrives.
- Keep a Memory save open for a status check if the receipt belongs to
  another scope. A status check never resends the draft.
- Wait for access before loading Memory, including when switching people
  while access is still denied.
- Close the review when a fact is hidden. Return keyboard focus to the next
  fact or the Memory heading so the cleanup status is reachable.
- Keep private survey answers out of persona and welcome summaries. Reject
  repeated or missing steps before opening the next screen.
- Return the original survey receipt when a saved answer has the same
  fields in a different order. A changed answer still raises a conflict.
- Keep the original decision when a recovered model request cannot return
  its reply. A failed reply no longer records a second decision under a new ID.
- Send approved tool calls to Agent Gateway on a separate private port
  assigned to each installation.
  Approver can grant permission and cannot use the permit to send a call.
- Flag missing or obsolete OpenCrane packages before building the release image.
- Keep the [reviewed Computer image](../../infra/package/reviewed-images.json)
  tested on a fresh and resumed gVisor Pod. Its
  [licence list](../../apps/computer/licences.json) covers the 409 components
  in that image. A replacement requires its own installation and recovery checks.
- Send saved payment and Computer loss references to Budget on a separate
  private port. Configure the dispatcher with `BUDGET_SETTLEMENT_URL`.
  Approver now returns 404 for both settlement routes.
- Check private turns on the selected local test cluster, including interruption,
  reconnection and recovery after Pod replacement.
- Let guides use decision trees, state diagrams and sequences alongside
  architecture diagrams. Check guide presence, links, Mermaid syntax and
  example imports while leaving layout and wording to reviewers.
- Separate decision checks, spending limits, tool dispatch and credential handling.
  Keep the tool sender private to Agent Gateway and check its permit contract
  against Approver. Keep shared test fixtures out of runtime dependencies.
- Keep the code that sends a permitted tool call beside the other tool code. Only Agent
  Gateway can load it. A personal credential never leaves the package that delivers it.
- Keep saved routine records, dates and tables in their own packages. Earlier routines
  stay readable and new scheduling stays off.
- Let a library hold as many files as its purpose needs. Keep each data shape in its own model
  file, apart from the rules that change it and the tables that save it.
- Explain what every production file and function is for, starting with AI provider records.
