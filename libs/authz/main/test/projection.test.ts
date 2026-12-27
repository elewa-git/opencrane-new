import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { once } from "node:events";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OpenFgaClient, ConsistencyPreference } from "@openfga/sdk";
import { transformer } from "@openfga/syntax-transformer";
import type { EventPayload } from '@opencrane/events-definitions/types';
import { event, natsFixture } from "@opencrane/nats-broker-fixture";
import { parseEventByType } from "@opencrane/events/parse";
import type { EventEnvelope } from "@opencrane/events-envelope/types";
import { createLogger } from "@opencrane/observability";
import { pgDb } from "@opencrane/projections-database/postgres";
import { HandlerRuntime } from "@opencrane/handlers/queue";
import { dispatch, provisionDispatcher } from "@opencrane/handlers/dispatcher";
import { createStore, type Binding } from "../src/client.ts";
import { grantStream, memberAuthorisation } from "../src/members.ts";
import { rebuildMembers } from "../src/rebuild.ts";
import { objectId } from "../src/client.ts";
import model from "../model/v1.json" with { type: "json" };
import { databases, openfga, until } from "@opencrane/authz-fixture";

let dbs: Awaited<ReturnType<typeof databases>>;
let fga: Awaited<ReturnType<typeof openfga>>;
beforeAll(async () => {
  dbs = await databases();
  fga = await openfga();
}, 120_000);
afterAll(async () => {
  await fga?.close();
  await dbs?.close();
});
const noSql = { query: () => Promise.reject(new Error("Unexpected SQL")) };

function member(
  id: string,
  type = "member.joined",
  memberId = "alice",
  data = {},
) {
  const raw = event(id, `member-${memberId}`, type);
  const parsed = parseEventByType({ ...raw, data: { ...raw.data, ...data } });
  if (!parsed.success) {
    throw new Error("Invalid test event");
  }
  return parsed.event;
}
async function snapshot(binding: Binding) {
  const client = new OpenFgaClient(binding);
  const rows: string[] = [];
  let token = "";
  do {
    const response = await client.read(
      {},
      {
        continuationToken: token,
        pageSize: 100,
        consistency: ConsistencyPreference.HigherConsistency,
      },
    );
    rows.push(...response.tuples.map(({ key }) => JSON.stringify(key)));
    token = response.continuation_token;
  } while (token);
  return rows.sort();
}
async function apply(
  projection: ReturnType<typeof memberAuthorisation>,
  events: EventEnvelope[],
) {
  for (const event of events) {
    await projection.handler.handle(event, noSql);
  }
}

it("keeps the versioned DSL and installed model identical", async () => {
  const dsl = await readFile(
    new URL("../model/v1.fga", import.meta.url),
    "utf8",
  );
  expect(transformer.transformDSLToJSONObject(dsl)).toEqual(model);
});

it("projects membership, promotions, demotions and removal; refuses other people and silos", async () => {
  const p = memberAuthorisation(await createStore(fga.apiUrl, "test"));
  await apply(p, [member("join", "member.joined", "alice", { role: "owner" })]);
  expect(await p.check("alice", "owner")).toMatchObject({ allowed: true });
  expect(await p.check("alice", "admin")).toMatchObject({ allowed: true });
  expect(await p.check("bob", "member")).toMatchObject({ allowed: false });
  const foreign = memberAuthorisation({ ...p.binding, silo: "other" });
  expect(await foreign.check("alice", "member")).toMatchObject({
    allowed: false,
  });
  await expect(
    foreign.handler.handle(member("bad-silo"), noSql),
  ).rejects.toThrow("silo");
  await apply(p, [
    member("demote", "member.role_changed", "alice", {
      previousRole: "owner",
      newRole: "admin",
    }),
  ]);
  expect(await p.check("alice", "owner")).toMatchObject({ allowed: false });
  expect(await p.check("alice", "admin")).toMatchObject({ allowed: true });
  await apply(p, [
    member("basic", "member.role_changed", "alice", {
      previousRole: "admin",
      newRole: "member",
    }),
  ]);
  expect(await p.check("alice", "admin")).toMatchObject({ allowed: false });
  expect(await p.check("alice", "member")).toMatchObject({ allowed: true });
  await apply(p, [member("remove", "member.removed")]);
  expect(await p.check("alice", "member")).toMatchObject({ allowed: false });
  await expect(
    apply(p, [member("late-role", "member.role_changed")]),
  ).rejects.toThrow("existing member");
  await expect(
    apply(p, [{ ...member("bad-subject"), subject: "member-bob" }]),
  ).rejects.toThrow("subject");
  await expect(
    apply(p, [
      { ...member("bad-role"), data: { memberId: "alice", role: "superuser" } },
    ]),
  ).rejects.toThrow("Invalid");
  const future = parseEventByType({
    ...event("future", "team-t", "team.created"),
    data: { teamId: "t", name: "T", createdBy: "alice" },
  });
  if (!future.success) {
    throw new Error("Invalid future fixture");
  }
  await apply(p, [future.event]);
  expect(await p.applied(future.event.id)).toBe(true);
});

it("survives a committed write with a lost reply, redelivery and complete replay without restoring old roles", async () => {
  const binding = await createStore(fga.apiUrl, "test");
  let loseReply = true;
  // Forward a real transaction, then lose only its reply at the HTTP boundary.
  const proxy = createServer((request, response) => {
    void (async () => {
      const chunks = [];
      for await (const chunk of request) {
        chunks.push(Buffer.from(chunk));
      }
      const upstream = await fetch(`${fga.apiUrl}${request.url ?? ""}`, {
        method: request.method ?? "POST",
        headers: { "content-type": "application/json" },
        body: Buffer.concat(chunks),
      });
      const body = await upstream.text();
      if (request.url?.endsWith("/write") && loseReply) {
        loseReply = false;
        response.destroy();
      } else {
        response.writeHead(upstream.status, {
          "content-type": "application/json",
        });
        response.end(body);
      }
    })().catch(() => response.destroy());
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  if (!address || typeof address === "string") {
    throw new Error("No proxy port");
  }
  const p = memberAuthorisation({
    ...binding,
    apiUrl: `http://127.0.0.1:${address.port}`,
  });
  const events = [
    member("join"),
    member("role", "member.role_changed"),
    member("remove", "member.removed"),
  ];
  try {
    await expect(apply(p, [events[0]!])).rejects.toThrow();
    expect(await p.check("alice", "member")).toMatchObject({ allowed: true });
    await apply(p, events);
    const before = await snapshot(binding);
    await apply(p, [...events, ...events].reverse());
    expect(await snapshot(binding)).toEqual(before);
    expect(await p.check("alice", "admin")).toMatchObject({ allowed: false });
  } finally {
    proxy.closeAllConnections();
    await new Promise<void>((resolve) => proxy.close(() => resolve()));
  }
});

it("dispatches real NATS events through pg-boss, revokes under 2 seconds and rebuilds the exact tuple set", async () => {
  const nats = await natsFixture();
  const p = memberAuthorisation(await createStore(fga.apiUrl, "test"));
  const db = pgDb(dbs.queue);
  const runtime = new HandlerRuntime({
    db,
    silo: "test",
    handlers: [p.handler],
    logger: createLogger("authz-test", { level: "silent" }),
    retryLimit: 1,
  });
  const controller = new AbortController();
  let task: Promise<void> | undefined;
  async function append(e: EventEnvelope) {
    const history = [];
    for await (const stored of nats.store.readStream(e.subject)) {
      history.push(stored);
    }
    expect(
      (
        await nats.store.append({
          event: e,
          expectedSequence: history.at(-1)?.sequence ?? 0,
        })
      ).status,
    ).toBe("appended");
  }
  try {
    await runtime.start();
    await provisionDispatcher(nats.connection);
    task = dispatch(nats.dispatcherConnection, runtime, controller.signal);
    void task.catch(() => undefined);
    await runtime.work();
    await append(member("j1"));
    await until(async () => (await p.check("alice", "member")).allowed);
    await append(member("r1", "member.role_changed"));
    await until(async () => (await p.check("alice", "admin")).allowed);
    const start = performance.now();
    await append(member("d1", "member.removed"));
    await until(async () => {
      const result = await p.check("alice", "member");
      return result.status === "ok" && !result.allowed;
    }, 2000);
    const latency = performance.now() - start;
    console.log(
      `OpenFGA append-to-denied removal latency: ${latency.toFixed(1)} ms`,
    );
    expect(latency).toBeLessThan(2000);
    await append(member("j2", "member.joined", "bob"));
    await until(async () => (await p.check("bob", "member")).allowed);

    await fga.pause();
    expect(await p.check("bob", "member")).toMatchObject({
      allowed: false,
      status: "unavailable",
    });
    await append(member("d2", "member.removed", "bob"));
    await append(member("j3", "member.joined", "bob"));
    await until(
      async () => (await runtime.deadLetters("update-openfga")).length === 1,
    );
    expect(await runtime.boss.getBlockedKeys("update-openfga")).toEqual([
      "member-bob",
    ]);
    const receipts = await db.query(
      "SELECT event_id FROM handler_receipts WHERE event_id IN ('d2', 'j3')",
    );
    expect(receipts.rows).toEqual([]);
    await fga.resume();
    const head = (await runtime.deadLetters("update-openfga"))[0]!;
    expect(head.retryCount).toBe(1);
    await runtime.replay("update-openfga", head.id);
    await until(
      async () =>
        (
          await db.query(
            "SELECT event_id FROM handler_receipts WHERE event_id = 'j3'",
          )
        ).rows.length === 1,
    );
    expect(await p.check("bob", "member")).toMatchObject({ allowed: true });
    const before = await snapshot(p.binding);
    // Remove local receipts and run every original event through the handler again.
    await db.query(
      "DELETE FROM handler_receipts WHERE handler = 'update-openfga'",
    );
    const all = [];
    const last = await nats.store.head();
    for await (const stored of nats.reader.subscribe(1)) {
      all.push(stored.event);
      if (stored.sequence === last) {
        break;
      }
    }
    await apply(p, all);
    expect(await snapshot(p.binding)).toEqual(before);
    const rebuilt = await rebuildMembers(fga.apiUrl, "test", nats.reader, {
      verifyAgainst: p.binding,
    });
    expect(rebuilt.sequence).toBe(last);
    expect(rebuilt.verified).toBe(true);
    expect(await snapshot(rebuilt.binding)).toEqual(before);
    expect(await rebuilt.check("alice", "member")).toMatchObject({
      allowed: false,
    });
    expect(await rebuilt.check("bob", "member")).toMatchObject({
      allowed: true,
    });
  } finally {
    controller.abort();
    const result = await task?.catch((error: unknown) => error);
    await runtime.stop();
    await nats.close();
    expect(
      result === undefined ||
        (result instanceof Error && result.name === "AbortError"),
    ).toBe(true);
  }
}, 45_000);

it("persists model, tuples and event receipts in PostgreSQL across an OpenFGA restart", async () => {
  const service = await openfga(await dbs.postgres());
  try {
    const p = memberAuthorisation(await createStore(service.apiUrl, "test"));
    const events = [member("join"), member("role", "member.role_changed")];
    await apply(p, events);
    expect(await p.check("alice", "admin")).toMatchObject({ allowed: true });
    const before = await snapshot(p.binding);
    await service.restart();
    expect(await snapshot(p.binding)).toEqual(before);
    await apply(p, events);
    expect(await snapshot(p.binding)).toEqual(before);
    await apply(p, [member("remove", "member.removed")]);
    expect(await p.check("alice", "member")).toMatchObject({ allowed: false });
    await apply(p, events);
    expect(await p.check("alice", "admin")).toMatchObject({ allowed: false });
  } finally {
    await service.close();
  }
}, 45_000);

it("deletes the fresh OpenFGA store when replay fails", async () => {
  const client = new OpenFgaClient({ apiUrl: fga.apiUrl });
  const before = await client.listStores({ pageSize: 100 });
  const source = {
    head: () => Promise.resolve(2),
    async *subscribe() {
      await Promise.resolve();
      yield { sequence: 1, event: member("only") };
      throw new Error("injected replay failure");
    },
  };
  await expect(rebuildMembers(fga.apiUrl, "test", source)).rejects.toThrow(
    "injected replay failure",
  );
  const after = await client.listStores({ pageSize: 100 });
  expect(after.stores.map(({ id }) => id).sort()).toEqual(
    before.stores.map(({ id }) => id).sort(),
  );
});

it("hands events appended during an OpenFGA rebuild to the rebuilt projection", async () => {
  const nats = await natsFixture();
  const live = memberAuthorisation(await createStore(fga.apiUrl, "test"));
  const first = member("arrive-a");
  const second = member("arrive-b", "member.joined", "bob");
  const later = member("arrive-c", "member.joined", "carol");
  async function appendFixture(event: EventEnvelope) {
    const result = await nats.store.append({ event, expectedSequence: 0 });
    if (result.status !== "appended") throw new Error("Fixture append failed");
  }
  try {
    await appendFixture(first);
    await appendFixture(second);
    await apply(live, [first, second]);
    let appended = false;
    const arriving = {
      head: () => nats.reader.head(),
      async *subscribe(fromSequence: number, signal?: AbortSignal) {
        for await (const stored of nats.reader.subscribe(fromSequence, signal)) {
          yield stored;
          if (!appended) {
            appended = true;
            await appendFixture(later);
          }
        }
      },
    };
    const rebuilt = await rebuildMembers(fga.apiUrl, "test", arriving, {
      verifyAgainst: live.binding,
    });
    expect(rebuilt.sequence).toBe(2);
    expect(await nats.store.head()).toBe(3);
    await apply(rebuilt, [later]);
    await apply(live, [later]);
    expect(await snapshot(rebuilt.binding)).toEqual(await snapshot(live.binding));
  } finally {
    await nats.close();
  }
});

it("deletes the fresh OpenFGA store when model creation fails", async () => {
  const client = new OpenFgaClient({ apiUrl: fga.apiUrl });
  const before = await client.listStores({ pageSize: 100 });
  const proxy = createServer((request, response) => {
    void (async () => {
      const chunks = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      if (request.url?.endsWith("/authorization-models")) {
        response.writeHead(500, { "content-type": "application/json" });
        response.end('{"message":"injected model failure"}');
        return;
      }
      const upstream = await fetch(`${fga.apiUrl}${request.url ?? ""}`, {
        method: request.method ?? "POST",
        headers: { "content-type": "application/json" },
        ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
      });
      response.writeHead(upstream.status, { "content-type": "application/json" });
      response.end(await upstream.text());
    })().catch(() => response.destroy());
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  if (!address || typeof address === "string") throw new Error("No proxy port");
  try {
    await expect(createStore(`http://127.0.0.1:${address.port}`, "test"))
      .rejects.toThrow();
    const after = await client.listStores({ pageSize: 100 });
    expect(after.stores.map(({ id }) => id).sort()).toEqual(
      before.stores.map(({ id }) => id).sort(),
    );
  } finally {
    proxy.closeAllConnections();
    await new Promise<void>((resolve) => proxy.close(() => resolve()));
  }
});

describe("PostgreSQL-backed rebuild cleanup", () => {
  let service: Awaited<ReturnType<typeof openfga>>;
  beforeAll(async () => {
    service = await openfga(await dbs.postgres());
  }, 120_000);
  afterAll(async () => {
    await service?.close();
  });

  it("cleans a rebuild store when the create response is lost at the HTTP boundary", async () => {
    const client = new OpenFgaClient({ apiUrl: service.apiUrl });
    const before = await client.listStores({ pageSize: 100 });
    let releaseCreate: () => void = () => undefined;
    const allowCreate = new Promise<void>((resolve) => {
      releaseCreate = resolve;
    });
    let markCreateCommitted: () => void = () => undefined;
    const createCommitted = new Promise<void>((resolve) => {
      markCreateCommitted = resolve;
    });
    let firstListCompleted = false;
    let createCommittedAfterFirstList = false;
    function proxyRequest(request: IncomingMessage, response: ServerResponse) {
      void handleProxyRequest(request, response);
    }
    async function handleProxyRequest(request: IncomingMessage, response: ServerResponse) {
      try {
        const chunks = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const isStoreList = request.method === "GET" && request.url?.startsWith("/stores");
        if (isStoreList && firstListCompleted) {
          // The retry list must wait until the lost create response is known to have committed.
          await createCommitted;
        }
        const isStoreCreate = request.method === "POST" && request.url === "/stores";
        if (isStoreCreate) {
          await allowCreate;
        }
        const upstream = await fetch(`${service.apiUrl}${request.url ?? ""}`, {
          method: request.method ?? "POST",
          headers: { "content-type": "application/json" },
          ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
        });
        const body = await upstream.text();
        if (isStoreCreate) {
          createCommittedAfterFirstList = firstListCompleted;
          markCreateCommitted();
          response.destroy();
          return;
        }
        response.writeHead(upstream.status, { "content-type": "application/json" });
        response.end(body);
        if (isStoreList) {
          firstListCompleted = true;
          releaseCreate();
        }
      } catch {
        response.destroy();
      }
    }
    const proxy = createServer(proxyRequest);
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    const address = proxy.address();
    if (!address || typeof address === "string") throw new Error("No proxy port");
    const empty = {
      head: () => Promise.resolve(0),
      async *subscribe() {
        await Promise.resolve();
        yield { sequence: 1, event: member("unused") };
      },
    };
    try {
      await expect(
        rebuildMembers(`http://127.0.0.1:${address.port}`, "lost", empty),
      ).rejects.toThrow();
      const after = await client.listStores({ pageSize: 100 });
      expect(createCommittedAfterFirstList).toBe(true);
      expect(after.stores.map(({ id }) => id).sort()).toEqual(
        before.stores.map(({ id }) => id).sort(),
      );
    } finally {
      await stopProxy();
    }

    async function stopProxy() {
      proxy.closeAllConnections();
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
    }
  });
});

it("preserves a rebuild store created by an earlier run", async () => {
  const client = new OpenFgaClient({ apiUrl: fga.apiUrl });
  const retained = await client.createStore({ name: "members-recovery-rebuild-retained" });
  const empty = { head: () => Promise.resolve(0), async *subscribe() {
    await Promise.resolve();
    yield { sequence: 1, event: member("unused") };
  } };
  const rebuilt = await rebuildMembers(fga.apiUrl, "recovery", empty);
  try {
    const stores = await client.listStores({ pageSize: 100 });
    expect(stores.stores.some(({ id }) => id === retained.id)).toBe(true);
    expect(stores.stores.some(({ id }) => id === rebuilt.binding.storeId)).toBe(true);
  } finally {
    await client.deleteStore({ storeId: retained.id });
    await new OpenFgaClient(rebuilt.binding).deleteStore();
  }
});

it('rejects alternate grant streams and keeps grant then revoke denied through the real ordered worker and replay', async () => {
  const p = memberAuthorisation(await createStore(fga.apiUrl, 'test'));
  const subject = `grant-${Buffer.from(JSON.stringify(['model', 'gpt-6-luna'])).toString('base64url')}`;
  const given: EventEnvelope = { ...event('resource-given', subject, 'grant.given'), principal: { kind: 'human', id: 'alice' }, correlation: {}, data: {
    resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice', granteeKind: 'member', grantedBy: 'alice' } };
  const revoked: EventEnvelope = { ...event('resource-revoked', subject, 'grant.revoked'), principal: { kind: 'human', id: 'alice' }, correlation: {}, data: {
    resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice', revokedBy: 'alice' } };
  await expect(apply(p, [{ ...given, subject: 'grant-alternate' }])).rejects.toThrow('Grant subject mismatch');
  expect(await p.applied(given.id)).toBe(false);
  const nats = await natsFixture(), controller = new AbortController();
  const isolated = await databases();
  const runtime = new HandlerRuntime({ db: pgDb(isolated.queue), silo: 'test', handlers: [p.handler], logger: createLogger('grant-order', { level: 'silent' }) });
  let task: Promise<void> | undefined;
  try {
    expect((await nats.store.append({ event: given, expectedSequence: 0 })).status).toBe('appended');
    expect((await nats.store.append({ event: revoked, expectedSequence: 1 })).status).toBe('appended');
    await runtime.start(); await provisionDispatcher(nats.connection);
    task = dispatch(nats.dispatcherConnection, runtime, controller.signal); void task.catch(() => undefined);
    await runtime.work();
    await until(() => p.applied(revoked.id));
    expect(await p.applied(given.id)).toBe(true);
    expect((await p.use('person', 'alice', 'model', 'gpt-6-luna')).allowed).toBe(false);
    await apply(p, [given]); // A late redelivery cannot restore the old grant.
    expect((await p.use('person', 'alice', 'model', 'gpt-6-luna')).allowed).toBe(false);
    const rebuilt = await rebuildMembers(fga.apiUrl, 'test', nats.reader, { verifyAgainst: p.binding });
    expect((await rebuilt.use('person', 'alice', 'model', 'gpt-6-luna')).allowed).toBe(false);
  } finally {
    controller.abort(); await task?.catch(() => undefined); await runtime.stop(); await nats.close(); await isolated.close();
  }
}, 40_000);


async function oldMemberEventAfterRemoval(type: string) {
  const nats = await natsFixture();
  try {
        const memberId = type === 'silo.owner_bootstrapped' ? 'bootstrap-owner' : 'alice';
    const old = member(`old-${type}`, type, memberId);
    const joined = member('first-join', 'member.joined', memberId);
    const removal = member('later-removal', 'member.removed', memberId);
    await nats.seed([joined, old, removal]);
    const projection = memberAuthorisation(await createStore(fga.apiUrl, 'test'), nats.store);
    await apply(projection, [joined, removal]);
    await apply(projection, [old]);
    expect(await projection.check(memberId, 'member')).toMatchObject({ allowed: false });
    expect(await projection.applied(old.id)).toBe(true);
  } finally {
    await nats.close();
  }
}
it.each(['member.joined', 'silo.owner_bootstrapped', 'member.role_changed'])(
  'receipts an old %s after removal without restoring access', oldMemberEventAfterRemoval);

interface OldPermissionCase {
  type: string;
  subject: string;
  data: EventPayload;
  laterType: string;
  laterData: EventPayload;
}
function savedPermission(id: string, type: string, subject: string,
  data: EventPayload): EventEnvelope {
  const raw = event(id, subject, type);
  return { ...raw, data };
}
const oldPermissionCases: OldPermissionCase[] = [
  { type: 'member.removed', subject: 'member-alice', data: { memberId: 'alice', removedBy: 'bob' },
    laterType: 'member.joined', laterData: { memberId: 'alice', email: 'alice@example.test',
      displayName: 'Alice', role: 'admin' } },
  { type: 'team.member_added', subject: 'team-sales', data: { teamId: 'sales', memberId: 'alice',
    addedBy: 'bob' }, laterType: 'team.member_removed', laterData: { teamId: 'sales',
    memberId: 'alice', removedBy: 'bob' } },
  { type: 'team.member_removed', subject: 'team-sales', data: { teamId: 'sales', memberId: 'alice',
    removedBy: 'bob' }, laterType: 'team.member_added', laterData: { teamId: 'sales',
    memberId: 'alice', addedBy: 'bob' } },
  { type: 'grant.given', subject: grantStream('model', 'gpt-6-luna'), data: {
    resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice', granteeKind: 'member',
    grantedBy: 'bob' }, laterType: 'grant.revoked', laterData: { resourceType: 'model',
    resourceId: 'gpt-6-luna', granteeId: 'alice', granteeKind: 'member', revokedBy: 'bob' } },
  { type: 'grant.revoked', subject: grantStream('model', 'gpt-6-luna'), data: {
    resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice', granteeKind: 'member',
    revokedBy: 'bob' }, laterType: 'grant.given', laterData: { resourceType: 'model',
    resourceId: 'gpt-6-luna', granteeId: 'alice', granteeKind: 'member', grantedBy: 'bob' } },
  { type: 'participant.added', subject: 'conversation-chat', data: { conversationId: 'chat',
    participantId: 'alice', addedBy: 'bob' }, laterType: 'participant.removed', laterData: {
    conversationId: 'chat', participantId: 'alice', removedBy: 'bob' } },
  { type: 'participant.removed', subject: 'conversation-chat', data: { conversationId: 'chat',
    participantId: 'alice', removedBy: 'bob' }, laterType: 'participant.added', laterData: {
    conversationId: 'chat', participantId: 'alice', addedBy: 'bob' } },
  { type: 'conversation.created', subject: 'conversation-chat', data: { conversationId: 'chat',
    assistantId: 'assistant', createdBy: 'alice', mode: 'agent_session' },
    laterType: 'participant.removed', laterData: { conversationId: 'chat',
      participantId: 'alice', removedBy: 'bob' } },
  { type: 'ownership.seeded', subject: 'ownership-test', data: { ownerIds: ['alice'] },
    laterType: 'ownership.transferred', laterData: { memberId: 'bob', transferredBy: 'alice' } },
  { type: 'ownership.transferred', subject: 'ownership-test', data: {
    memberId: 'bob', transferredBy: 'alice' }, laterType: 'ownership.stepped_down',
    laterData: { memberId: 'bob' } },
  { type: 'ownership.stepped_down', subject: 'ownership-test', data: { memberId: 'alice' },
    laterType: 'ownership.transferred', laterData: { memberId: 'alice', transferredBy: 'bob' } },
];
function permissionOnly(row: string) {
  return !row.includes('"relation":"applied"');
}
async function oldPermissionKeepsLaterChange(test: OldPermissionCase) {
  const nats = await natsFixture();
  try {
    const old = savedPermission('old-permission', test.type, test.subject, test.data);
    const later = savedPermission('later-permission', test.laterType, test.subject, test.laterData);
    const events = [old, later];
    if (test.type.startsWith('ownership.') && test.type !== 'ownership.seeded') {
      const seed = savedPermission('earlier-ownership-seed', 'ownership.seeded', 'ownership-test',
        { ownerIds: ['alice', 'bob'] });
      events.unshift(seed);
    }
    await nats.seed(events);
    const projection = memberAuthorisation(await createStore(fga.apiUrl, 'test'), nats.store);
    if (test.type.startsWith('ownership.')) {
      await apply(projection, [member('owner-alice', 'member.joined', 'alice', { role: 'owner' }),
        member('owner-bob', 'member.joined', 'bob', { role: 'owner' })]);
    }
    await apply(projection, [later]);
    const before = await snapshot(projection.binding);
    await apply(projection, [old, old]);
    const after = await snapshot(projection.binding);
    // Allow the conversation's missing silo link, while keeping the removed participant absent.
    if (test.type === 'conversation.created') {
      const client = new OpenFgaClient(projection.binding);
      const participants = await client.read({ object: objectId('conversation', 'test', 'chat'),
        relation: 'participant' });
      expect(participants.tuples).toEqual([]);
    } else {
      expect(after.filter(permissionOnly)).toEqual(before.filter(permissionOnly));
    }
    expect(await projection.applied(old.id)).toBe(true);
  } finally {
    await nats.close();
  }
}
it.each(oldPermissionCases)('old $type preserves later applied permissions',
  oldPermissionKeepsLaterChange);

const crossStreamParticipantCases = [
  { oldType: 'conversation.created', laterType: 'participant.removed' },
  { oldType: 'participant.added', laterType: 'participant.removed' },
  { oldType: 'participant.removed', laterType: 'participant.added' },
];

function participantChange(id: string, type: string, subject: string) {
  let data: EventPayload;
  if (type === 'participant.added') {
    data = { conversationId: 'chat', participantId: 'bob', addedBy: 'alice' };
  } else {
    data = { conversationId: 'chat', participantId: 'bob', removedBy: 'alice' };
  }
  return savedPermission(id, type, subject, data);
}

async function preservesParticipantChangeAcrossStreams(
  test: typeof crossStreamParticipantCases[number],
) {
  const nats = await natsFixture();
  try {
    const alice = member('alice', 'member.joined', 'alice');
    const bob = member('bob', 'member.joined', 'bob');
    const creationData = { conversationId: 'chat', createdBy: 'alice', mode: 'group',
      participantIds: ['alice', 'bob'] };
    const created = savedPermission('created', 'conversation.created', 'conversation-chat',
      creationData);
    let old = created;
    const history = [alice, bob, created];
    const initial = [alice, bob];
    if (test.oldType !== 'conversation.created') {
      old = participantChange('old-participant', test.oldType, created.subject);
      history.push(old);
      initial.push(created);
    }
    const later = participantChange('later-participant', test.laterType, 'participation-chat');
    history.push(later);
    await nats.seed(history);
    const binding = await createStore(fga.apiUrl, 'test');
    const projection = memberAuthorisation(binding, nats.store);
    await apply(projection, initial);
    await apply(projection, [later, old, old]);
    const allowed = test.laterType === 'participant.added';
    expect((await projection.conversation('bob', 'chat', 'read')).allowed).toBe(allowed);
    expect((await projection.conversation('bob', 'chat', 'post')).allowed).toBe(allowed);
    expect((await projection.conversation('bob', 'chat', 'manage_participants')).allowed)
      .toBe(false);
    expect((await projection.conversation('alice', 'chat', 'manage_participants')).allowed)
      .toBe(true);
    const rebuildOptions = { verifyAgainst: projection.binding };
    const rebuilt = await rebuildMembers(fga.apiUrl, 'test', nats.reader, rebuildOptions);
    expect(rebuilt.verified).toBe(true);

    const removed = member('bob-removed', 'member.removed', 'bob');
    const rejoined = member('bob-rejoined', 'member.joined', 'bob');
    await nats.seed([removed, rejoined]);
    await apply(projection, [removed, rejoined]);
    expect((await projection.conversation('bob', 'chat', 'read')).allowed).toBe(allowed);
    const rejoinedRebuild = await rebuildMembers(fga.apiUrl, 'test', nats.reader, rebuildOptions);
    expect(rejoinedRebuild.verified).toBe(true);
  } finally {
    await nats.close();
  }
}
it.each(crossStreamParticipantCases)(
  'old $oldType keeps a later $laterType on the participation stream',
  preservesParticipantChangeAcrossStreams,
);

async function stableCreation(type: string) {
  const projection = memberAuthorisation(await createStore(fga.apiUrl, 'test'));
  let data: EventPayload;
  let subject: string;
  if (type === 'team.created') {
    subject = 'team-sales';
    data = { teamId: 'sales', name: 'Sales', createdBy: 'alice' };
  } else if (type === 'provider.created') {
    subject = 'provider-primary';
    data = { providerId: 'primary', provider: 'openai', name: 'Primary',
      revision: 1, changedBy: 'alice' };
  } else {
    subject = 'assistant-personal';
    data = { assistantId: 'personal', ownerId: 'alice', kind: 'personal' };
  }
  const created = savedPermission('stable-created', type, subject, data);
  await apply(projection, [created, member('joined-later'), member('removed-later', 'member.removed')]);
  const before = await snapshot(projection.binding);
  await apply(projection, [created]);
  expect(await snapshot(projection.binding)).toEqual(before);
  expect(await projection.applied(created.id)).toBe(true);
}
it.each(['team.created', 'provider.created', 'assistant.created'])(
  'repeating an old %s keeps its saved result', stableCreation);

async function oldOwnershipAfterMemberRemoval(type: string) {
  const nats = await natsFixture();
  try {
    let data: EventPayload = { memberId: 'alice' };
    if (type === 'ownership.seeded') {
      data = { ownerIds: ['alice'] };
    } else if (type === 'ownership.transferred') {
      data = { memberId: 'alice', transferredBy: 'bob' };
    }
    const old = savedPermission('old-owner-change', type, 'ownership-test', data);
    const removal = member('removed-owner-member', 'member.removed');
    await nats.seed([old, removal]);
    const projection = memberAuthorisation(await createStore(fga.apiUrl, 'test'), nats.store);
    await apply(projection, [member('join-owner-member'), removal, old]);
    expect(await projection.applied(old.id)).toBe(true);
    expect(await projection.check('alice', 'owner')).toMatchObject({ allowed: false });
  } finally {
    await nats.close();
  }
}
it.each(['ownership.seeded', 'ownership.transferred', 'ownership.stepped_down'])(
  'receipts old %s after its member removal was applied', oldOwnershipAfterMemberRemoval);

async function grantAfterRejoinWaitsForCurrentMembership() {
  const nats = await natsFixture();
  try {
    const joined = member('first-membership');
    const removed = member('old-removal', 'member.removed');
    const rejoined = member('current-membership');
    const given = savedPermission('current-grant', 'grant.given',
      grantStream('model', 'gpt-6-luna'), { resourceType: 'model', resourceId: 'gpt-6-luna',
        granteeId: 'alice', granteeKind: 'member', grantedBy: 'bob' });
    await nats.seed([joined, removed, rejoined, given]);
    const projection = memberAuthorisation(await createStore(fga.apiUrl, 'test'), nats.store);
    await apply(projection, [joined, removed, given]);
    // Keep the new grant even when the separate member queue has not applied the rejoin yet.
    expect(await projection.use('person', 'alice', 'model', 'gpt-6-luna'))
      .toMatchObject({ allowed: true });
    expect(await projection.check('alice', 'member')).toMatchObject({ allowed: false });
    await apply(projection, [rejoined]);
    expect(await projection.check('alice', 'member')).toMatchObject({ allowed: true });
  } finally {
    await nats.close();
  }
}
it('keeps a current grant when membership projection is still catching up after a rejoin',
  grantAfterRejoinWaitsForCurrentMembership);

async function legacyRemovalKeepsOnlyLaterGrant() {
  const nats = await natsFixture();
  try {
    const subject = grantStream('model', 'gpt-6-luna');
    const assistant = savedPermission('earlier-assistant-grant', 'grant.given', subject, {
      resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice',
      granteeKind: 'assistant', grantedBy: 'bob' });
    const removed = savedPermission('old-legacy-removal', 'grant.revoked', subject, {
      resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice', revokedBy: 'bob' });
    const person = savedPermission('later-person-grant', 'grant.given', subject, {
      resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice',
      granteeKind: 'member', grantedBy: 'bob' });
    await nats.seed([assistant, removed, person]);
    const projection = memberAuthorisation(await createStore(fga.apiUrl, 'test'), nats.store);
    await apply(projection, [assistant, person, removed]);
    expect(await projection.use('person', 'alice', 'model', 'gpt-6-luna'))
      .toMatchObject({ allowed: true });
    expect(await projection.use('assistant', 'alice', 'model', 'gpt-6-luna'))
      .toMatchObject({ allowed: false });
    expect(await projection.applied(removed.id)).toBe(true);
  } finally {
    await nats.close();
  }
}
it('an old grant removal without a kind keeps a later grant and removes earlier grants',
  legacyRemovalKeepsOnlyLaterGrant);

async function oldTransferAfterActorStepdown(removed: boolean) {
  const nats = await natsFixture();
  try {
    const alice = member('original-alice-owner', 'member.joined', 'alice', { role: 'owner' });
    const charlie = member('original-charlie-owner', 'member.joined', 'charlie', { role: 'owner' });
    const bob = member('original-bob-member', 'member.joined', 'bob');
    const seed = savedPermission('original-owners', 'ownership.seeded', 'ownership-test', {
      ownerIds: ['alice', 'charlie'] });
    const transfer = savedPermission('old-bob-transfer', 'ownership.transferred', 'ownership-test', {
      memberId: 'bob', transferredBy: 'alice' });
    const stepdown = savedPermission('later-alice-stepdown', 'ownership.stepped_down',
      'ownership-test', { memberId: 'alice' });
    const removal = member('later-alice-removal', 'member.removed');
    const history = [alice, charlie, bob, seed, transfer, stepdown];
    if (removed) {
      history.push(removal);
    }
    await nats.seed(history);
    const projection = memberAuthorisation(await createStore(fga.apiUrl, 'test'), nats.store);
    await apply(projection, [alice, charlie, bob, seed, stepdown]);
    if (removed) {
      await apply(projection, [removal]);
    }
    await apply(projection, [transfer]);
    expect(await projection.check('bob', 'owner')).toMatchObject({ allowed: true });
    expect(await projection.check('alice', 'owner')).toMatchObject({ allowed: false });
    expect(await projection.applied(transfer.id)).toBe(true);
  } finally {
    await nats.close();
  }
}
it.each([false, true])(
  'keeps a valid old ownership transfer after its actor steps down (removed: %s)',
  oldTransferAfterActorStepdown);

async function oldMemberRoleBeforeOwnershipSeed(promoted: boolean) {
  const nats = await natsFixture();
  try {
    const alice = member('legacy-alice', 'member.joined', 'alice', { role: 'owner' });
    const bob = member('legacy-bob', 'member.joined', 'bob', { role: 'owner' });
    const oldRole = member('legacy-role-change', 'member.role_changed', 'alice', {
      previousRole: promoted ? 'admin' : 'owner', newRole: promoted ? 'owner' : 'member' });
    const earlierDemotion = member('legacy-admin', 'member.role_changed', 'alice', {
      previousRole: 'owner', newRole: 'admin' });
    const ownerIds = promoted ? ['alice', 'bob'] : ['bob'];
    const seed = savedPermission('ownership-seed-test', 'ownership.seeded', 'ownership-test', {
      ownerIds });
    const stepdown = savedPermission('current-alice-stepdown', 'ownership.stepped_down',
      'ownership-test', { memberId: 'alice' });
    const events = [alice, bob];
    if (promoted) {
      events.push(earlierDemotion);
    }
    events.push(oldRole, seed);
    if (promoted) {
      events.push(stepdown);
    }
    await nats.seed(events);
    const projection = memberAuthorisation(await createStore(fga.apiUrl, 'test'), nats.store);
    await apply(projection, [alice, bob, seed]);
    if (promoted) {
      await apply(projection, [stepdown]);
    }
    await apply(projection, [oldRole]);
    expect(await projection.check('alice', 'owner')).toMatchObject({ allowed: false });
    expect(await projection.check('alice', 'admin')).toMatchObject({ allowed: promoted });
    expect(await projection.applied(oldRole.id)).toBe(true);
  } finally {
    await nats.close();
  }
}
it.each([false, true])(
  'an old member role keeps ownership changes that followed it (old owner role: %s)',
  oldMemberRoleBeforeOwnershipSeed);

const retainedRelationships = [
  { type: 'grant.given', subject: grantStream('model', 'gpt-6-luna'), data: {
    resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice',
    granteeKind: 'member', grantedBy: 'bob' } },
  { type: 'team.member_added', subject: 'team-sales', data: {
    teamId: 'sales', memberId: 'alice', addedBy: 'bob' } },
  { type: 'participant.added', subject: 'conversation-chat', data: {
    conversationId: 'chat', participantId: 'alice', addedBy: 'bob' } },
  { type: 'conversation.created', subject: 'conversation-chat', data: {
    conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice',
    mode: 'agent_session' } },
  { type: 'assistant.created', subject: 'assistant-personal', data: {
    assistantId: 'personal', ownerId: 'alice', kind: 'personal' } },
];

async function relationshipAfterRemovalAndRejoin(test: typeof retainedRelationships[number]) {
  const nats = await natsFixture();
  try {
    const joined = member('relationship-join');
    const old = savedPermission('recorded-relationship', test.type, test.subject, test.data);
    const removed = member('relationship-removal', 'member.removed');
    const history = [joined];
    if (test.type === 'participant.added') {
      history.push(savedPermission('conversation-for-participant', 'conversation.created',
        'conversation-chat', { conversationId: 'chat', assistantId: 'assistant',
          createdBy: 'bob', mode: 'agent_session' }));
    }
    const initial = [...history];
    history.push(old, removed);
    await nats.seed(history);
    const projection = memberAuthorisation(await createStore(fga.apiUrl, 'test'), nats.store);
    await apply(projection, initial);
    await apply(projection, [removed, old]);
    expect(await projection.check('alice', 'member')).toMatchObject({ allowed: false });
    expect(await projection.applied(old.id)).toBe(true);
    if (test.type.startsWith('participant.') || test.type === 'conversation.created') {
      expect(await projection.conversation('alice', 'chat', 'read'))
        .toMatchObject({ allowed: false });
    }
    const rejoined = member('relationship-rejoin');
    await nats.seed([rejoined]);
    await apply(projection, [rejoined]);
    expect(await projection.check('alice', 'member')).toMatchObject({ allowed: true });
    let restored;
    if (test.type === 'grant.given') {
      restored = await projection.use('person', 'alice', 'model', 'gpt-6-luna');
    } else if (test.type === 'team.member_added') {
      restored = await projection.team('alice', 'sales');
    } else if (test.type === 'assistant.created') {
      restored = await projection.actsFor('alice', 'personal');
    } else {
      restored = await projection.conversation('alice', 'chat', 'read');
    }
    expect(restored).toMatchObject({ allowed: true });
    const rebuilt = await rebuildMembers(fga.apiUrl, 'test', nats.reader);
    expect(await snapshot(projection.binding)).toEqual(await snapshot(rebuilt.binding));
  } finally {
    await nats.close();
  }
}
it.each(retainedRelationships)(
  'backfilled $type survives member removal and rejoin exactly as a clean rebuild',
  relationshipAfterRemovalAndRejoin);
