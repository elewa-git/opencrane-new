/** @file Restrict one NATS user to spending changes and remove that right from ordinary commands. */

import { nkeys } from '@nats-io/transport-node';

import { recordIdSchema } from '@opencrane/events-fields/ids';

import { wireSubject } from './contract.ts';

const privateReplies = '_INBOX.budget.>';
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

/** Preserve the installed stream management list, including snapshot and offline restore. */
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
  return { before, fields, after };
}

/**
 * Return a configuration builder for a single silo. It never changes a live broker.
 * The caller supplies an independent public user key and a clean installation template.
 */
export function budgetWriterRole(silo: string)
{
  const id = recordIdSchema.parse(silo);
  const subject = wireSubject('budget-' + id);
  const permissions = { publish: [subject, ...readServices], subscribe: [privateReplies] };

  /** Restrict normal command subscriptions while retaining the one-token snapshot inbox. */
  function configure(template: string, nkey: string)
  {
    requirePublicUser(nkey);
    const { before, fields, after } = commandPermissions(template);
    const writer = { nkey, permissions };
    // NATS can accept a wider wildcard that includes the snapshot inbox.
    // Deny each private reply even when the subscriber asks for all inboxes.
    const replies = { allow: [commandReplies, snapshotInbox], deny: [privateReplies] };
    const entries = [
      '    users: [',
      '      ' + JSON.stringify(writer) + ',',
      '      {',
      commandKey,
      '        permissions: {',
      '          publish: {',
      '            deny: ["' + spendingEvents + '"]',
      '            allow: [' + fields + '          ]',
      '          }',
      '          subscribe: ' + JSON.stringify(replies),
      '        }',
      '      }',
      '    ]',
    ];
    return before + entries.join('\n') + after;
  }

  return configure;
}
