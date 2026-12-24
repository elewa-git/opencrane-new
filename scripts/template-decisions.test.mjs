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
