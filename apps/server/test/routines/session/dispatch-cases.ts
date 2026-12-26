/** @file Check dispatch permission after Routine activation and when a grant changes. */

import assert from 'node:assert/strict';
import { once as onceEvent } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { expect, it, vi } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { z } from 'zod';

import { conversationHistoryFixture } from '@opencrane/models/testing';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { reviewToolPolicy } from '@opencrane/tools-review/policy';
import { startTestDecision } from '@opencrane/models/testing/decision';
import { losslessJson } from '@opencrane/events-json';
import { catalogueDigest, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { computerCredentials } from '@opencrane/auth/credentials';
import { tokenVerifier } from '@opencrane/auth/tokens';
import { createLogger } from '@opencrane/observability';
import type { AppendCommand } from '@opencrane/event-store/contract';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { grantStream } from '@opencrane/authz/members';

import { routineEvent as record } from '../../support/routines/history/routine-event.ts';
import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import {
  AccessRole, ActorId, SharedEvent, SessionFrame, WorkStatus, Execution, MessageField,
  GrantResource,
} from '../../conversations/examples.ts';
import { SessionExample } from './examples.ts';
import { RoutineRecord, RoutineExample } from '../examples.ts';
import {
  nats, binding, actor, selection, conversationId, subject, apply,
  prepare, stopRequest, prohibit,
} from './session-fixture.ts';

const readTool = 'Read fixture';
const allowedCall = 'allow';
const confirmationCase = 'confirmation';
const auditEvent = z.object({ type: z.string(), data: z.json() });
const savedType = z.object({ type: z.string() });
const decisionRecorded = 'decision.recorded';
const deniedCall = 'deny';
const lostAcknowledgement = 'lost acknowledgement';
const lostRead = 'lost read';
const dispatchAdmitted = 'mcp.dispatch_admitted';
const preparationCase = 'preparation';
const remoteTool = 'remote';
const requestRefused = 'request_refused';
const restartCase = 'restart';

/** Exercise tool calls and paid model requests under the prepared Routine budget. */
export function registerDispatchCases(checkDispatch: () => void)
{

  /** Start a local test tool and record requests that reach it. */
  async function routineTool()
  {
    await apply([joinedMember(AccessRole.Admin)]);
    const definition = { name: 'read', inputSchema: { type: SessionExample.ObjectValue },
      annotations: { readOnlyHint: true, destructiveHint: false } };
    const parsed = losslessJson(JSON.stringify(definition));
    const review = { action: readTool, consequence: 'Returns fixture data',
      targetArgument: 'id', fields: ['id'], stepUp: false };
    const tool = { name: 'read', revision: parsed.digest, definition: parsed.canonical,
      readOnly: true, reviewed: true, costCents: 0, review };
    const schemaDigest = catalogueDigest([tool]);
    const checkedAt = new Date().toISOString();
    const expiresAt = new Date(Date.parse(checkedAt) + 300_000).toISOString();
    const events = [
      record('register-tool', 'mcp-fixture', 'mcp.server_registered',
        { serverId: 'fixture', kind: remoteTool, locator: 'https://fixture.example.test/mcp',
          registeredBy: ActorId.Alice }),
      record('discover-tool', 'mcp-fixture', 'mcp.server_discovered',
        { serverId: 'fixture', connectionId: 'installed', accountMode: SessionExample.NoChanges,
          tools: [tool], toolCount: 1, schemaDigest, checkedAt, expiresAt }),
    ];
    await nats.seed(events);
    const policy = await readToolPolicy(nats.store, RoutineExample.Silo, 'fixture');
    const choice = { name: tool.name, revision: tool.revision,
      reviewDigest: toolReviewDigest(tool), mode: allowedCall } as const;
    const command = { commandId: 'review-tool', expectedSequence: policy.sequence,
      policyRevision: policy.policyRevision, catalogueDigest: schemaDigest,
      connectionId: 'installed', accountMode: SessionExample.NoChanges, tools: [choice] };
    const reviewed = await reviewToolPolicy(nats.store, binding, AccessRole.Admin, 'fixture', command);
    assert.equal(reviewed.status, WorkStatus.Appended);
    await nats.seed([record('publish-tool', 'mcp-fixture', 'mcp.server_published',
      { serverId: 'fixture', publishedBy: ActorId.Alice })]);
    for (const [granteeKind, granteeId] of [[SessionExample.Individual, ActorId.Alice],
      [SessionExample.Assistant, RoutineExample.AssistantId]]) {
      await apply([record(`tool-grant-${granteeKind}`, grantStream(GrantResource.ToolServer, 'fixture'),
        SharedEvent.GrantGiven, { resourceType: GrantResource.ToolServer, resourceId: 'fixture',
          granteeKind, granteeId, grantedBy: ActorId.Alice })]);
    }
    let bytes = 0;

    /** Record the incoming request or response for the later assertions. */
    function receive(request: IncomingMessage, response: ServerResponse)
    {

      /** Record each frame sent to the public subscriber. */
      function collect(chunk: Buffer)
      {
        bytes += chunk.length;
      }
      request.on('data', collect);
      response.end('{}');
    }
    const server = createServer(receive);
    server.listen(0, '127.0.0.1');
    await onceEvent(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Fixture address unavailable');
    const route = { serverId: 'fixture', connectionId: 'installed',
      upstream: `127.0.0.1:${address.port}`, generation: 'fixture',
      revisionHeader: 'x-opencrane-mcp-revision' as const };

    /** Keep the test worker in charge while it handles this call. */
    async function requireLeader()
    {}

    /** Return the number of calls received by the local tool. */
    function received()
    {
      return bytes;
    }

    /** Release the temporary services at the end of this case. */
    function close()
    {
      server.closeAllConnections(); server.close();
    }
    return { options: { routes: [route], requireLeader }, received, close };
  }

  /** Prepare a signed Computer request for the admitted occurrence. */
  async function dispatchFixture()
  {
    checkDispatch();
    await prepare();
    const fetchSpy = vi.mocked(globalThis.fetch);
    fetchSpy.mockRestore();
    const turnId = 'routine-turn-occurrence';
    const assistantId = RoutineExample.AssistantId;
    const claimed = record('dispatch-claim', `computer-${assistantId}`, SharedEvent.ComputerClaimed,
      { assistantId, computerId: 'computer', generation: 1, tokenId: 'token:dispatch' });
    const ready = record('dispatch-ready', `computer-${assistantId}`, SharedEvent.ComputerReady,
      { assistantId, computerId: 'computer', generation: 1 });
    const started = record('dispatch-start', `computer-${assistantId}`, SharedEvent.ComputerStarted,
      { assistantId, computerId: 'computer', conversationId, turnId,
        threadId: selection.threadId, requesterId: ActorId.Alice, task: 'chat_turn',
        payingGroupId: SessionExample.SalesGroup, rootId: actor.state.roots[0]!.rootId,
        messageId: 'routine-input-occurrence', executionMode: Execution.Restricted });
    await nats.seed([claimed, ready, started]);
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = { ...await exportJWK(publicKey), kid: 'dispatch' };
    const issuer = 'https://routine.test/';

    /** Issue short-lived credentials for the selected test audience. */
    async function sign(claims: z.infer<typeof savedEventFields>, audience: string)
    {
      const jwt = new SignJWT(claims);
      jwt.setProtectedHeader({ alg: 'ES256', kid: 'dispatch' });
      jwt.setIssuer(issuer);
      jwt.setAudience(audience);
      jwt.setIssuedAt();
      jwt.setExpirationTime('2m');
      return jwt.sign(privateKey);
    }
    const common = { silo: RoutineExample.Silo, assistant: assistantId };
    const computer = await sign({ ...common, typ: 'computer', computer: 'computer',
      generation: 1, jti: 'token:dispatch' }, 'agentgateway');
    const turn = await sign({ ...common, typ: SessionFrame.Turn, jti: 'routine-turn',
      conversation: conversationId,
      turn: turnId, thread: selection.threadId, task: 'chat_turn', model: SessionExample.PricedModel,
      requester: ActorId.Alice, computerTokenId: 'token:dispatch', delegation: [ActorId.Alice] },
    'decision-service');
    const conversationHistory = conversationHistoryFixture(nats.store, RoutineExample.Silo);
    const identity = { jwks: { keys: [jwk] }, issuer, conversationHistory };
    const upstream = await routineTool();
    const logger = createLogger('routine-decision-test', { level: 'silent' });
    const decision = await startTestDecision(actor, identity, binding,
      { dispatchOptions: upstream.options, logger });
    const headers = { authorization: `Bearer ${computer}`, 'x-turn-token': turn,
      'session-id': selection.threadId, 'content-type': 'application/json' };
    const credentials = computerCredentials(nats.store, tokenVerifier(identity.jwks, issuer),
      RoutineExample.Silo);
    await credentials.check(headers);

    /** Submit a model request for the admitted turn. */
    async function model()
    {
      const body = JSON.stringify({ model: SessionExample.PricedModel, input: 'Fixture input',
        max_output_tokens: 16, stream: true });
      return fetch(`${decision.url}/authorize`, { method: 'POST', headers, body });
    }
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'read', arguments: {}, _meta: { threadId: selection.threadId,
        callId: 'routine-call', 'io.modelcontextprotocol/protocolVersion': '2026-07-28',
        'io.modelcontextprotocol/clientCapabilities': {} } } });

    /** Request permission for the test tool on the same turn. */
    async function tool()
    {
      const toolHeaders = { ...headers, 'mcp-protocol-version': '2026-07-28',
        'mcp-method': 'tools/call', 'mcp-name': 'read' };
      const request = { method: 'POST', headers: toolHeaders, body };
      return fetch(`${decision.url}/authorize/mcp/fixture/installed`, request);
    }

    /** Use the issued permit to dispatch a tool request. */
    async function send(permit: string)
    {
      const request = { method: 'POST', headers: { 'x-opencrane-mcp-permit': permit }, body };
      return fetch(`${decision.dispatchUrl}/dispatch/mcp/fixture/installed`, request);
    }

    /** Release the temporary services at the end of this case. */
    async function close()
    {
      await decision.close();
      upstream.close();
    }
    return { model, tool, send, received: upstream.received, close };
  }

  /** Refuse a prohibited turn before the worker has applied cleanup. */
  async function refusesSavedProhibition(kind: string, route: string)
  {
    const fixture = await dispatchFixture();
    try {
      await prohibit(kind, await stopRequest());
      const response = route === GrantResource.Model ? await fixture.model() : await fixture.tool();
      assert.equal(response.status, 403, await response.text());
      assert.equal(response.headers.get('x-reservation-id'), null);
      assert.equal(response.headers.get('x-opencrane-mcp-permit'), null);
      const reservationsCheck = expect(actor.state.reservations);
      reservationsCheck.toEqual([]);
      const dispatchesCheck = expect(actor.state.dispatches);
      dispatchesCheck.toEqual([]);
      assert.equal(actor.state.roots[0]!.stop, undefined);
      assert.equal(fixture.received(), 0);
    } finally {
      await fixture.close();
    }
  }
  it.each([
    [SessionExample.StopRun, GrantResource.Model], [SessionExample.PauseRun, GrantResource.Model],
      [SessionExample.RetireRun, GrantResource.Model], [SessionExample.LostAuthority, GrantResource.Model],
    [SessionExample.ApprovalDenied, GrantResource.Model], [SessionExample.ApprovalExpired,
      GrantResource.Model], [SessionExample.LateDenial, GrantResource.Model],
    [SessionExample.ExpiredApproval, GrantResource.Model], [SessionExample.AdminChange,
      GrantResource.Model], [SessionExample.AdminChange, 'free tool'],
    [SessionExample.StopRun, 'free tool'], [SessionExample.PauseRun, 'free tool'],
      [SessionExample.RetireRun, 'free tool'], [SessionExample.LostAuthority, 'free tool'],
    [SessionExample.ApprovalDenied, 'free tool'], [SessionExample.ApprovalExpired, 'free tool'],
  ])('refuses routine dispatch after saved %s before cleanup: %s', refusesSavedProhibition);

  /** Keep a refusal in force when its audit event cannot be written. */
  async function preservesRefusalAfterAuditFailure(route: string)
  {
    const fixture = await dispatchFixture();
    try {
      await prohibit(SessionExample.StopRun, await stopRequest());
      const append = nats.store.append.bind(nats.store);
      let auditFailed = false;

      /** Reject the refusal record after checking that its reason is safe. */
      async function failDenyAudit(command: AppendCommand)
      {
        const event = auditEvent.parse(command.event);
        if (event.type === decisionRecorded) {
          const dataCheck = expect(event.data);
          dataCheck.toMatchObject({ outcome: deniedCall, reason: requestRefused });
          auditFailed = true;
          throw new Error('private-audit-canary');
        }
        return append(command);
      }
      const appendSpy = vi.spyOn(nats.store, 'append');
      appendSpy.mockImplementation(failDenyAudit);
      const response = route === GrantResource.Model ? await fixture.model() : await fixture.tool();
      const body = await response.text();
      assert.equal(auditFailed, true);
      assert.equal(response.status, 403, body);
      assert.equal(response.headers.get('x-opencrane-decision'), SessionFrame.Refused);
      const reply = savedEventFields.parse(JSON.parse(body));
      const parseCheck = expect(reply);
      parseCheck.toMatchObject({ error: 'Routine dispatch refused' });
      const bodyCheck = expect(body);
      bodyCheck.not.toContain('private-audit-canary');
      assert.equal(response.headers.get('x-reservation-id'), null);
      assert.equal(response.headers.get('x-opencrane-mcp-permit'), null);
      const reservationsCheck = expect(actor.state.reservations);
      reservationsCheck.toEqual([]);
      const dispatchesCheck = expect(actor.state.dispatches);
      dispatchesCheck.toEqual([]);
      assert.equal(actor.state.roots[0]!.stop, undefined);
      assert.equal(fixture.received(), 0);
    } finally {
      await fixture.close();
    }
  }
  it.each([GrantResource.Model, 'free tool'])(
    'preserves routine refusal when the deny audit fails: %s', preservesRefusalAfterAuditFailure);

  /** Require a bounded refusal while history is still loading. */
  async function refusesStalledRoutineHistory()
  {
    const fixture = await dispatchFixture();
    const release = Promise.withResolvers<void>();
    const read = nats.store.readStream.bind(nats.store);
    let readDeadline: number | undefined;
    let readFinished = false;

    /** Keep the Routine history unavailable until the caller gives up. */
    async function* stallHistory(target: string, from?: number, deadline?: number)
    {
      if (target === RoutineExample.RoutineStream) {
        readDeadline = deadline;
        await release.promise;
        readFinished = true;
        return;
      }
      yield* read(target, from, deadline);
    }
    const readStreamSpy = vi.spyOn(nats.store, 'readStream');
    readStreamSpy.mockImplementation(stallHistory);
    let response: Response | undefined;

    /** Record the incoming request or response for the later assertions. */
    function receive(result: Response)
    {
      response = result;
    }

    /** Observe the refusal before releasing the history read. */
    function refusedWithinDeadline()
    {
      assert.notEqual(response, undefined);
    }
    const pending = fixture.model();
    const request = pending.then(receive);
    try {
      await vi.waitFor(refusedWithinDeadline, { timeout: 11_000, interval: 20 });
      assert.notEqual(readDeadline, undefined);
      assert.ok(performance.now() < readDeadline! + 1000);
      assert.equal(readFinished, false);
      assert.equal(response!.status, 503);
      const reply = savedEventFields.parse(await response!.json());
      const jsonCheck = expect(reply);
      jsonCheck.toMatchObject({ error: 'Decision service unavailable' });
      assert.equal(response!.headers.get('x-opencrane-decision'), null);
      assert.equal(response!.headers.get('x-reservation-id'), null);
      const reservationsCheck = expect(actor.state.reservations);
      reservationsCheck.toEqual([]);
      const dispatchesCheck = expect(actor.state.dispatches);
      dispatchesCheck.toEqual([]);
      assert.equal(fixture.received(), 0);
    } finally {
      release.resolve();
      await fixture.close();
      await request;
    }
  }
  it('refuses a stalled routine history read within its deadline', refusesStalledRoutineHistory);

  /** Fail a Routine read during preparation or confirmation. */
  async function unavailableRoutineRead(stage: typeof preparationCase | typeof confirmationCase)
  {
    const fixture = await dispatchFixture();
    const head = nats.store.head.bind(nats.store);
    let routineReads = 0;
    let injected = false;

    /** Expire the selected stream read without affecting other lookups. */
    async function failedHead(...args: Parameters<typeof head>)
    {
      if (args[0] === RoutineExample.RoutineStream) {
        routineReads += 1;
        const selectedRead = stage === preparationCase ? 1 : 2;
        if (routineReads === selectedRead) {
          injected = true;
          return head(args[0], performance.now() - 1);
        }
      }
      return head(...args);
    }
    const headSpy = vi.spyOn(nats.store, 'head');
    headSpy.mockImplementation(failedHead);
    try {
      const response = await fixture.model();
      assert.equal(injected, true);
      assert.equal(response.status, 503);
      const reply = savedEventFields.parse(await response.json());
      const jsonCheck = expect(reply);
      jsonCheck.toMatchObject({ error: 'Decision service unavailable' });
      assert.equal(response.headers.get('x-opencrane-decision'), null);
      assert.equal(response.headers.get('x-reservation-id'), null);
      assert.equal(response.headers.get('x-opencrane-mcp-permit'), null);
      const reservationsCheck = expect(actor.state.reservations);
      reservationsCheck.toEqual([]);
      const dispatchesCheck = expect(actor.state.dispatches);
      dispatchesCheck.toEqual([]);
      assert.equal(fixture.received(), 0);
    } finally {
      await fixture.close();
    }
  }
  it.each([preparationCase, confirmationCase] as const)(
    'reports an unavailable routine read during %s', unavailableRoutineRead);

  /** Keep an authorised turn available while unrelated records are saved. */
  async function allowsSustainedUnrelatedActivity()
  {
    const fixture = await dispatchFixture();
    const timerOptions: Parameters<typeof vi.useFakeTimers>[0] = {
      toFake: ['Date', 'performance'],
    };
    vi.useFakeTimers(timerOptions);
    const head = nats.store.head.bind(nats.store);
    const append = nats.store.append.bind(nats.store);
    const encrypted = ({ utterance: 'Unrelated fixture input' });
    let batches = 0;
    let publishing = false;

    /** Record the write that determines when the competing change can run. */
    async function publish(command: AppendCommand)
    {
      // Keep activity between writes. Injecting inside every conditional append
      // would force a global write conflict on every retry.
      publishing = true;
      try {
        return await append(command);
      } finally {
        publishing = false;
      }
    }

    /** Save unrelated activity without changing the permission being checked. */
    async function addActivity(...args: Parameters<typeof head>)
    {
      if (args[0] === RoutineExample.RoutineStream && !publishing) {
        batches += 1;
        const otherId = `other-routine-${batches}`;
        const other = routine(RoutineRecord.Created, ActorId.Alice, otherId);
        const definition = savedEventFields.parse(other.data);
        const otherRoutine = { ...other, subject: `routine-${otherId}`,
          data: { ...definition, routineId: otherId } };
        const turn = { conversationId, turnId: `other-turn-${batches}`,
          assistantId: RoutineExample.AssistantId };
        const started = record(`other-start-${batches}`, subject, SharedEvent.TurnStarted, turn);
        const message = record(`other-message-${batches}`, subject, SharedEvent.MessagePosted,
          { conversationId, authorId: ActorId.Alice, authorKind: MessageField.Human,
            contentType: MessageField.Text,
            ...encrypted });
        const computer = record(`other-computer-${batches}`, 'computer-sales-assistant',
          SharedEvent.ComputerStarted, { ...turn, computerId: 'computer', threadId: 'other-thread',
            requesterId: ActorId.Alice, task: 'chat_turn', executionMode: Execution.Restricted });
        await nats.seed([otherRoutine, started, message, computer]);
      }
      return head(...args);
    }
    const appendSpy = vi.spyOn(nats.store, 'append');
    appendSpy.mockImplementation(publish);
    const headSpy = vi.spyOn(nats.store, 'head');
    headSpy.mockImplementation(addActivity);
    try {
      const model = await fixture.model();
      assert.equal(model.status, 200, await model.text());
      assert.equal(actor.state.dispatches.length, 1);
      assert.ok(batches >= 2);
      const afterModel = batches;
      const tool = await fixture.tool();
      assert.equal(tool.status, 200, await tool.text());
      assert.ok(batches - afterModel >= 2);
      const afterTool = batches;
      const sent = await fixture.send(tool.headers.get('x-opencrane-mcp-permit')!);
      assert.equal(sent.status, 200, await sent.text());
      assert.ok(batches - afterTool >= 2);
      assert.equal(actor.state.reservations.length, 1);
      assert.equal(actor.state.dispatches.length, 2);
      assert.ok(fixture.received() > 0);
    } finally {
      vi.useRealTimers();
      await fixture.close();
    }
  }
  it('allows routine dispatch through sustained unrelated activity', allowsSustainedUnrelatedActivity);

  /** Send a paid request with the exact grant for this occurrence. */
  async function allowsAdmittedRoutine()
  {
    const fixture = await dispatchFixture();
    try {
      const other = routine(RoutineRecord.Created, ActorId.Alice, 'other-routine');
      const definition = savedEventFields.parse(other.data);
      await nats.seed([{ ...other, subject: 'routine-other',
        data: { ...definition, routineId: RoutineExample.Other } }]);
      const unrelated = { conversationId, turnId: 'other-turn', assistantId: RoutineExample.AssistantId };
      await nats.seed([record('other-turn', subject, SharedEvent.TurnStarted, unrelated)]);
      const encrypted = ({ utterance: 'Unrelated fixture input' });
      await nats.seed([record('other-message', subject, SharedEvent.MessagePosted,
        { conversationId, authorId: ActorId.Alice, authorKind: MessageField.Human,
          contentType: MessageField.Text,
          ...encrypted })]);
      const response = await fixture.model();
      assert.equal(response.status, 200, await response.text());
      assert.equal(actor.state.reservations.length, 1);
      assert.equal(actor.state.dispatches.length, 1);
      const tool = await fixture.tool();
      assert.equal(tool.status, 200, await tool.text());
      const sent = await fixture.send(tool.headers.get('x-opencrane-mcp-permit')!);
      assert.equal(sent.status, 200, await sent.text());
      assert.ok(fixture.received() > 0);
    } finally {
      await fixture.close();
    }
  }
  it('allows paid routine dispatch with the exact admitted run', allowsAdmittedRoutine);

  /** Apply a stop or revocation while dispatch permission is being saved. */
  async function prohibitionDuringDispatch(kind: string, boundary: string)
  {
    const fixture = await dispatchFixture();
    try {
      const request = await stopRequest();
      const append = nats.store.append.bind(nats.store);
      let saved = false;

      /** Apply the selected prohibition once the chosen event has been written. */
      async function intercept(change: AppendCommand)
      {
        const result = await append(change);
        const event = savedType.parse(change.event);
        if (!saved && event.type === boundary) {
          saved = true;
          await prohibit(kind, request);
        }
        return result;
      }
      let permit: string | null = null;
      if (boundary === dispatchAdmitted) {
        const response = await fixture.tool();
        assert.equal(response.status, 200, await response.text());
        permit = response.headers.get('x-opencrane-mcp-permit');
      }
      const appendSpy = vi.spyOn(nats.store, 'append');
      appendSpy.mockImplementation(intercept);
      const response = permit ? await fixture.send(permit) : await fixture.model();
      assert.equal(saved, true);
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('x-opencrane-decision'), SessionFrame.Refused);
      assert.equal(response.headers.get('x-reservation-id'), null);
      assert.equal(fixture.received(), 0);
      assert.equal(actor.state.roots[0]!.stop, undefined);
    } finally {
      await fixture.close();
    }
  }
  it.each([
    [SessionExample.StopRun, decisionRecorded], [SessionExample.PauseRun, decisionRecorded],
    [SessionExample.RetireRun, decisionRecorded], [SessionExample.StopRun, dispatchAdmitted],
    [SessionExample.PauseRun, dispatchAdmitted], [SessionExample.RetireRun, dispatchAdmitted],
    [SessionExample.LostAuthority, decisionRecorded], [SessionExample.LostAuthority, dispatchAdmitted],
  ])('refuses routine dispatch when %s is saved after %s', prohibitionDuringDispatch);

  /** Refuse to dispatch with altered ownership, claim or run evidence. */
  async function changedDispatchEvidence(kind: string)
  {
    const fixture = await dispatchFixture();
    const read = nats.store.readStream.bind(nats.store);

    /** Return the changed record while leaving unrelated history intact. */
    async function* substitute(target: string, from?: number, deadline?: number)
    {
      if (target === RoutineExample.RoutineStream && kind === lostRead)
        throw new Error('private-canary');
      for await (const original of read(target, from, deadline)) {
        const row = structuredClone(original);
        const data = savedEventFields.parse(row.event.data);
        if (row.event.type === SharedEvent.ConversationCreated && kind === preparationCase) {
          row.event.source = 'untrusted';
        }
        if (row.event.type === RoutineRecord.Due) {
          if (kind === SessionExample.ClaimCase)
            row.event.id = 'forged-claim';
          if (kind === RoutineExample.Occurrence)
            data['occurrenceId'] = 'other-occurrence';
          const definition = savedEventFields.parse(data['definition']);
          if (kind === ActorId.Owner)
            definition['ownerId'] = ActorId.Bob;
          if (kind === SessionExample.PayerCase)
            definition['payingGroupId'] = SessionExample.BillingGroup;
          data['definition'] = definition;
        }
        row.event.data = data;
        yield row;
      }
    }
    const readStreamSpy = vi.spyOn(nats.store, 'readStream');
    readStreamSpy.mockImplementation(substitute);
    try {
      const response = await fixture.model();
      assert.equal(response.status, 403, await response.text());
      const tool = await fixture.tool();
      assert.equal(tool.status, 403, await tool.text());
      assert.equal(tool.headers.get('x-opencrane-mcp-permit'), null);
      const reservationsCheck = expect(actor.state.reservations);
      reservationsCheck.toEqual([]);
      const dispatchesCheck = expect(actor.state.dispatches);
      dispatchesCheck.toEqual([]);
      assert.equal(fixture.received(), 0);
    } finally {
      await fixture.close();
    }
  }
  it.each([preparationCase, SessionExample.ClaimCase, RoutineExample.Occurrence, ActorId.Owner,
    SessionExample.PayerCase, lostRead])(
    'refuses routine dispatch with changed %s evidence', changedDispatchEvidence);

  /** Reject a previously issued permit when recovery cannot confirm its authority. */
  async function oldPermit(kind: string)
  {
    const fixture = await dispatchFixture();
    try {
      const response = await fixture.tool();
      assert.equal(response.status, 200, await response.text());
      const permit = response.headers.get('x-opencrane-mcp-permit')!;
      if (kind === SessionExample.ReplacementCase) {
        await nats.seed([record(SessionExample.ReplacementCase, 'computer-sales-assistant',
          SharedEvent.ComputerReady,
          { assistantId: RoutineExample.AssistantId, computerId: SessionExample.ReplacementCase,
            generation: 2 })]);
      } else {
        const request = await stopRequest();
        if (kind === lostAcknowledgement) {
          const append = nats.store.append.bind(nats.store);

          /** Save the event before dropping its acknowledgement. */
          async function loseReply(change: AppendCommand): Promise<never>
          {
            await append(change);
            throw new Error('private-canary');
          }
          const appendSpy = vi.spyOn(nats.store, 'append');
          appendSpy.mockImplementationOnce(loseReply);
          await assert.rejects(prohibit(SessionExample.StopRun, request), /Routine Stop unavailable/u);
        } else {
          await prohibit(SessionExample.StopRun, request);
        }
        if (kind === restartCase) {
          await nats.stop();
          await nats.restart();
        }
      }
      const sent = await fixture.send(permit);
      assert.equal(sent.status, 403);
      const replay = await fixture.send(permit);
      assert.equal(replay.status, 403);
      const reservationsCheck = expect(actor.state.reservations);
      reservationsCheck.toEqual([]);
      const dispatchesCheck = expect(actor.state.dispatches);
      dispatchesCheck.toEqual([]);
      assert.equal(fixture.received(), 0);
    } finally {
      await fixture.close();
    }
  }
  it.each([SessionExample.StopRun, SessionExample.ReplacementCase, restartCase, lostAcknowledgement])(
    'refuses an old routine dispatch permit after %s', oldPermit);
}
