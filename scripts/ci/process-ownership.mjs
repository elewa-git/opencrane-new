/** @file Find libraries acting as a Node entry point or launching a separate process. */
import ts from 'typescript';

import { declaration, importedBinding, original, propertyName } from './bindings.mjs';

const processModules = new Set(['process', 'node:process']);
const childModules = new Set(['child_process', 'node:child_process']);
const subscriptions = new Set(['on', 'once', 'addListener', 'prependListener', 'prependOnceListener']);
const controlEvents = new Set(['message', 'disconnect', 'beforeExit', 'exit']);

/** Follow imports and direct aliases without treating a parameter called process as Node. */
function isProcess(value, checker)
{
  const binding = importedBinding(value, checker);
  if (binding)
    return processModules.has(binding.path) && ['default', '*'].includes(binding.name);
  return ts.isIdentifier(value) && value.text === 'process' && !declaration(value, checker);
}

/** A program listening for its parent or for termination owns the process lifetime. */
function controlsProcess(call, checker)
{
  const target = original(call.expression, checker);
  if (!subscriptions.has(propertyName(target, checker)))
    return false;
  const receiver = original(target.expression, checker);
  const binding = importedBinding(receiver, checker);
  if (binding?.name === 'stdin' && processModules.has(binding.path))
    return true;
  if (propertyName(receiver, checker) === 'stdin')
    return isProcess(original(receiver.expression, checker), checker);
  if (!isProcess(receiver, checker) || !call.arguments.length)
    return false;
  const event = original(call.arguments[0], checker);
  if (!ts.isStringLiteralLike(event))
    return false;
  return controlEvents.has(event.text) || /^SIG[A-Z0-9]+$/u.test(event.text);
}

/** Report spawn separately because a subprocess can also be a short command such as kubectl. */
export function processRule(call, checker)
{
  const binding = importedBinding(call.expression, checker);
  if (binding && childModules.has(binding.path))
  {
    if (binding.name === 'fork')
      return 'service-entry';
    if (binding.name === 'spawn')
      return 'child-process';
  }
  if (controlsProcess(call, checker))
    return 'service-entry';
}
