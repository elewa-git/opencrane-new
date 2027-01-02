/** @file Run the chat transfer proof inside a disposable Git checkout. */
import { readFileSync } from 'node:fs';

import ts from 'typescript';

import { consumesReviewedChatMove } from '../../whole-stream-history.mjs';

/** The examples use direct calls so that changing a stream or deadline changes the expression. */
function isRead(node)
{
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression))
    return false;
  return node.expression.text === 'history';
}

const [, , base, reviewed, previous, file] = process.argv;
const ledger = 'scripts/whole-stream-reads.json';
const count = 1;
const options = { types: [], noLib: true, noResolve: true };
const program = ts.createProgram([file], options);
const content = readFileSync('original.txt', 'utf8');
const removed = new Map([[previous, { count, content }]]);
const request = { count, ledger, file, program, isRead, removed };
const accepted = consumesReviewedChatMove(request, base, reviewed);
if (accepted !== !removed.has(previous))
  throw new Error('Acceptance must consume exactly one recorded reader');
process.stdout.write(accepted ? 'accepted' : 'refused');
