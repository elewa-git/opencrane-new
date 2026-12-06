import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

async function declaresCallbacksBeforeCalls() {
  const text = await readFile(new URL('./qualification-signin.mjs', import.meta.url), 'utf8');
  const source = ts.createSourceFile('qualification-signin.mjs', text,
    ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const violations = [];
  function visit(node) {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      for (const argument of node.arguments ?? []) {
        if (ts.isFunctionExpression(argument) || ts.isArrowFunction(argument)) {
          const position = source.getLineAndCharacterOfPosition(argument.getStart(source));
          violations.push(position.line + 1);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.deepEqual(violations, [], 'Declare callbacks before Promise and function calls');
}
test('the sign-in runner declares callbacks before their calls', declaresCallbacksBeforeCalls);

async function requiresTheServerReplyBeforeDroppingTheBrowserReply() {
  const text = await readFile(new URL('./capture.mjs', import.meta.url), 'utf8');
  const savedResponse = text.indexOf('const response = await route.fetch()');
  const droppedResponse = text.indexOf("await route.abort('failed')", savedResponse);
  assert(savedResponse >= 0, 'The journey must send the message to the real server');
  assert(droppedResponse > savedResponse,
    'The journey must drop the reply only after the server answers');
  assert.match(text, /firstSend\.commandId/u, 'Retry must check the original command id');
  assert.match(text, /firstSend\.postCount\(\), 1/u,
    'Retry must not send another message command');
  assert.match(text, /messagesAfterReload, 1/u,
    'Reload must show the saved message once');
}
test('the lost-reply journey sends first and checks one saved message after Retry',
  requiresTheServerReplyBeforeDroppingTheBrowserReply);
