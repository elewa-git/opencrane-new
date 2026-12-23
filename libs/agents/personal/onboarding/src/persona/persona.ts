import type { OnboardingOptions } from '../options.ts';
import { memoryTextSchema, surveyAnswersSchema } from '@opencrane/events';
import { decryptAnswers, type surveyHistory } from '../survey/history.ts';

/** Label and escape each answer so it stays distinct from the assistant’s instructions. */
function labelled(label: string, value: unknown) {
  // Keep member answers labelled and JSON-escaped; the renderer never runs their instructions.
  return `${label}: ${JSON.stringify(value)}`;
}

/** Check the text size and reject invalid characters before using a persona. */
export function checkedPersona(value: string) {
  return memoryTextSchema.parse(value);
}

/** Build the same persona draft from the same four saved survey answers. */
export function renderPersona(options: OnboardingOptions, memberId: string,
  history: Awaited<ReturnType<typeof surveyHistory>>) {
  if (history.steps.length !== 4) throw new Error('Incomplete survey');
  const answers = [];
  for (const row of history.steps) {
    const opened = decryptAnswers(options, memberId, row.event);
    answers.push(surveyAnswersSchema.parse(opened));
  }
  const [name, work, style, tasks] = answers;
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
