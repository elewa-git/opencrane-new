/** @file Separate spending changes, ordinary commands and offline restore on one test broker. */

import { nkeys } from '@nats-io/transport-node';

import { recordIdSchema } from '@opencrane/events-fields/ids';

import { wireSubject } from './contract.ts';

const privateReplies = '_INBOX.budget.>';
const administratorReplies = '_INBOX.administrator.>';
const commandReplies = '_INBOX.command.>';
const snapshotInbox = '_INBOX.*';
const spendingEvents = 'ev.budget.>';
const userKey = /^U[A-Z2-7]{55}$/u;
const invalidKey = 'Expected a public NATS user key';
const invalidTemplate = 'Expected the unmodified NATS command role';
const readServices = [
  '$JS.API.INFO',
  '$JS.API.STREAM.INFO.EVENTS',
  '$JS.API.STREAM.MSG.GET.EVENTS',
];
const streamAdministration = {
  publish: [
    ...readServices,
    '$JS.API.STREAM.CREATE.EVENTS',
    '$JS.API.STREAM.RESTORE.EVENTS',
    '$JS.SNAPSHOT.RESTORE.EVENTS.>',
  ],
  subscribe: [administratorReplies],
};
const commandPublish = {
  allow: [
    'ev.>',
    ...readServices,
    '$JS.API.STREAM.SNAPSHOT.EVENTS',
    '$JS.SNAPSHOT.ACK.EVENTS.>',
  ],
  deny: [spendingEvents],
};
// NATS can accept a wildcard subscription that includes the one-token snapshot inbox.
// Deny each private reply even when the subscriber asks for all inboxes.
const commandSubscribe = {
  allow: [commandReplies, snapshotInbox],
  deny: [privateReplies, administratorReplies],
};
const commandKey = '        nkey: $NATS_COMMAND_NKEY';
const commandStart = [
  '    users: [',
  '      {',
  commandKey,
  '        permissions: {',
  '          publish: [',
].join('\n');
const commandEnd = [
  '          ]',
  '          subscribe: ["_INBOX.>"]',
  '        }',
  '      }',
  '    ]',
].join('\n');

/** Require a user key with a valid NKey checksum. Never accept a seed or account key. */
function requirePublicUser(value: string)
{
  if (!userKey.test(value))
    throw new Error(invalidKey);
  const user = nkeys.fromPublic(value);
  user.clear();
}

/** Find the installed role once. Never copy its administrative permissions into the new roles. */
function commandPermissions(template: string)
{
  const start = template.indexOf(commandStart);
  const end = template.indexOf(commandEnd);
  if (start < 0 || end <= start ||
      template.indexOf(commandKey) !== template.lastIndexOf(commandKey) ||
      end !== template.lastIndexOf(commandEnd))
    throw new Error(invalidTemplate);
  const fields = template.slice(start + commandStart.length, end);
  if (!fields.includes('"ev.>"') || /[[\]{}]/u.test(fields))
    throw new Error(invalidTemplate);
  const before = template.slice(0, start);
  const after = template.slice(end + commandEnd.length);
  return { before, after };
}

/**
 * Return a configuration builder for a single silo. It never changes a live broker.
 * The caller supplies distinct public user keys and a clean installation template.
 */
export function budgetWriterRole(silo: string)
{
  const id = recordIdSchema.parse(silo);
  const subject = wireSubject('budget-' + id);
  const permissions = { publish: [subject, ...readServices], subscribe: [privateReplies] };

  /** Give the writer and administrator distinct identities with private reply addresses. */
  function configure(template: string, nkey: string, administratorKey: string)
  {
    requirePublicUser(nkey);
    requirePublicUser(administratorKey);
    if (nkey === administratorKey)
      throw new Error('Budget and stream administration require separate NATS users');
    const { before, after } = commandPermissions(template);
    const writer = { nkey, permissions };
    const administrator = { nkey: administratorKey, permissions: streamAdministration };
    const entries = [
      '    users: [',
      '      ' + JSON.stringify(writer) + ',',
      '      ' + JSON.stringify(administrator) + ',',
      '      {',
      commandKey,
      '        permissions: {',
      '          publish: ' + JSON.stringify(commandPublish),
      '          subscribe: ' + JSON.stringify(commandSubscribe),
      '        }',
      '      }',
      '    ]',
    ];
    return before + entries.join('\n') + after;
  }

  return configure;
}
