/** @file Render a private draft from the saved survey answers and validate its length and text. */
import type { OnboardingOptions } from '@opencrane/agents-personal-onboarding/options';
import { memoryTextSchema } from '@opencrane/events-memory-text';
import { decryptAnswers, type surveyHistory } from '@opencrane/agents-personal-onboarding/history';

/** Label and escape each answer so it stays distinct from the assistant’s instructions. */
function labelled(label: string, value: ReturnType<typeof decryptAnswers>)
{
  // Keep member answers labelled and JSON-escaped; the renderer never runs their instructions.
  return `${label}: ${JSON.stringify(value)}`;
}

/** Check the text size and reject invalid characters before using a persona. */
export function checkedPersona(value: string)
{
  return memoryTextSchema.parse(value);
}

/** Build the same persona draft from the same four saved survey answers. */
export function renderPersona(options: OnboardingOptions, memberId: string,
  history: Awaited<ReturnType<typeof surveyHistory>>)
{
  const [nameRow, workRow, styleRow, tasksRow] = history.steps;
  if (!nameRow || !workRow || !styleRow || !tasksRow || history.steps.length !== 4)
    throw new Error('Incomplete survey');
  const name = decryptAnswers(options, memberId, nameRow.event);
  const work = decryptAnswers(options, memberId, workRow.event);
  const style = decryptAnswers(options, memberId, styleRow.event);
  const tasks = decryptAnswers(options, memberId, tasksRow.event);
  const lines = [
    '# Personal assistant persona',
    labelled('Preferred name', name),
    labelled('Work', work),
    labelled('Style', style),
    labelled('Desired tasks', tasks),
    'Language: follow the member\'s language unless they ask otherwise.',
    'Challenge: ask when a request is unclear.',
    'Initiative: suggest the next useful step, then wait for permission to act.',
    'Habits: none specified.',
    'Memory: remember only through the authorised memory process.',
    'Risk: access, tool and spending rules always apply.',
  ];
  return checkedPersona(lines.join('\n'));
}
