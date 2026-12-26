/** @file Restore four reports written before journals separated their conversation sequences. */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { BridgeExample } from '../../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { computerChannel } from '../../../../computer/test/support/bridge/channel.ts';

const credentialLifetimeMs = 60_000;

/** Number reports across both conversations in the order in which the Computer wrote them. */
function journalLine(conversationId: string, index: number)
{
  const sequence = index + 1;
  const report = {
    sequence, conversationId, turnId: `message-${conversationId}`, assistantId: 'assistant',
    type: BridgeExample.MessageDelta, messageId: 'reply', text: `Report ${sequence}`,
  };
  return JSON.stringify(report);
}

/** Reject any new turn while Server restores the old reports and checks for duplicates. */
function refuseReplayTurn(): Promise<never>
{
  return Promise.reject(new Error('Replay must not execute a turn'));
}

function credential()
{
  return { value: 'test', expiresAt: Date.now() + credentialLifetimeMs };
}

function grant()
{
  return Promise.resolve();
}

/** Start a local Computer that only replays a saved journal. Remove its files after closing it. */
export async function legacyChannel()
{
  const directory = await mkdtemp(`${tmpdir()}/old-journal-`);
  const journal = `${directory}/reports`;
  const turns = ['alice', 'bob', 'alice', 'bob'];
  const reports = turns.map(journalLine);
  const text = reports.join('\n') + '\n';
  await writeFile(journal, text);
  const driver = { journal, credential, rpc: refuseReplayTurn, grant };
  const { channel, listen, server } = computerChannel(driver);
  const address = await listen();
  const url = `ws://127.0.0.1:${address.port}/bridge`;

  async function close()
  {
    await channel.close();
    server.close();
  }

  async function remove()
  {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }

  return { url, close, remove };
}
