/** @file Explain who may use a model and which tasks or assistants depend on it. */

import type { ModelAccessResponse } from '@opencrane/protocol-models-access/types';
import { type TaskRouting } from '../requests/provider.types';
import { GrantState } from '../../../access/grant.types';

/** Count only grants that currently give access. */
export function isGranted(row: ModelAccessResponse['grants'][number]): boolean
{
  return row.state === GrantState.granted;
}

/** Keep the registry’s order and show the task names as words in the table and editor. */
export function taskNames(model: string, routing: TaskRouting): string
{
  const tasks: string[] = [];
  for (const [task, route] of Object.entries(routing))
  {
    if (route.model === model)
      tasks.push(task.replaceAll('_', ' '));
  }
  return tasks.join(', ');
}
