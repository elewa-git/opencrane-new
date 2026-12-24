/** @file Distinguish HTML presentation from Angular inputs and domain decisions. */

import { expect, test } from 'vitest';

import { inspectTemplate } from './template-decisions.mjs';

function inspect(lines)
{
  const findings = [];
  inspectTemplate('member.component.html', lines.join('\n'), 1, findings);
  return findings;
}

function nativeAttributes()
{
  const findings = inspect([
    '<button type="button" role="tab">Member</button>',
    '<button (click)="headings[1] = \'First\'">Open</button>',
    '<input type="text" step="2">',
    '<p role="alert">Choose a team</p>',
    '<form action="/members"></form>',
    '<table><tr><th scope="col">Name</th></tr></table>',
    '<button [type]="\'submit\'" [attr.role]="\'tab\'">Join</button>',
    '<oc-member [attr.role]="\'dialog\'"></oc-member>',
    '<button [title]="open ? \'Hide\' : \'Show\'">Details</button>',
    '<span>{{ open ? "Hide" : "Show" }}</span>',
    '<button (click)="heading.title = \'Choose\'">Open</button>',
  ]);
  expect(findings).toEqual([]);
}
test('ignore native HTML fields, ARIA and choices rendered as ordinary text', nativeAttributes);

function applicationDecisions()
{
  const findings = inspect([
    '<oc-member role="admin" type="team"></oc-member>',
    '<oc-member [role]="\'admin\'" [type]="\'team\'"></oc-member>',
    '<button [reviewStatus]="\'waiting\'">Review</button>',
    '<button (click)="state = \'closed\'">Close</button>',
    '<button (click)="draft[\'action\'] = \'approve\'">Approve</button>',
    '<p>{{ row.status === "closed" ? "Reopen" : "Close" }}</p>',
    '<oc-member [status]="ready ? \'done\' : \'pending\'"></oc-member>',
    '<span>{{ labelFor(ready ? "done" : "pending") }}</span>',
    '<span>{{ status ?? "waiting" }}</span>',
    '<button [type]="kind === \'Save\' ? \'submit\' : \'button\'">Save</button>',
  ]);
  const checks = [];
  for (const finding of findings)
    checks.push([finding.line, finding.rule, finding.detail[1]]);
  expect(checks).toEqual([
    [1, 'template assignment', 'admin'], [1, 'template assignment', 'team'],
    [2, 'template assignment', 'admin'], [2, 'template assignment', 'team'],
    [3, 'template assignment', 'waiting'],
    [4, 'template assignment', 'closed'],
    [5, 'template assignment', 'approve'],
    [6, 'template comparison', 'closed'],
    [7, 'template choice', 'done'], [7, 'template choice', 'pending'],
    [8, 'template choice', 'done'], [8, 'template choice', 'pending'],
    [9, 'template default', 'waiting'],
    [10, 'template comparison', 'Save'],
  ]);
}
test('keep component inputs, comparisons and assigned domain choices visible', applicationDecisions);

function eventArguments()
{
  const findings = inspect([
    '<button (click)="store.start(\'assistant\')">Start</button>',
    '<button (click)="survey.choices.chooseTone(\'direct\')">Direct</button>',
    '<button (click)="survey.choices.toggleTask(\'draft_documents\')">Draft</button>',
    '<input type="radio" (change)="choose(\'personal\')" />',
    '<button (click)="store.add(\'member\')">Person</button>',
    '<button (click)="store?.chooseSource(\'catalogue\')">List</button>',
    '<button (click)="store.chooseMode(modes.Manual)">Manual</button>',
  ]);
  const choices = [];
  for (const finding of findings)
    choices.push([finding.line, finding.rule, finding.detail[1]]);
  expect(choices).toEqual([
    [1, 'template action', 'assistant'],
    [2, 'template action', 'direct'],
    [3, 'template action', 'draft_documents'],
    [4, 'template action', 'personal'],
    [5, 'template action', 'member'],
    [6, 'template action', 'catalogue'],
  ]);
}

function ordinaryActions()
{
  const findings = inspect([
    '<button (click)="log(\'ready\')">Open</button>',
    '<button (click)="button.classList.add(\'active\')">Choose</button>',
    '<button (click)="button.setAttribute(\'role\', \'tab\')">Choose</button>',
    '<button (click)="setTitle(\'Choose a member\')">Choose</button>',
    '<button (click)="store.add($event)">Add</button>',
    '<span>{{ choose(\'title\') }}</span>',
    '<button [attr.aria-describedby]="ready ? \'ok\' : \'help\'">Help</button>',
    '<button (click)="store.start(startMode)">Start</button>',
  ]);
  expect(findings).toEqual([]);
}

test('checks literal choices handed to actions in event handlers', eventArguments);
test('leaves ordinary calls, DOM updates and visible text alone', ordinaryActions);
