/** @file Exercise Angular ownership checks on isolated screens, stores and Git revisions. */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { commitBase } from '../test/support/git-repository.mjs';
import { inspectAngular } from './angular.mjs';
import { regressions } from './quality-files.mjs';

const feature = 'apps/web/src/app/features/people/';
const component = feature + 'members.component.ts';
const element = 'apps/web/src/app/elements/member.component.ts';
const store = 'apps/web/state/people/members.store.ts';
const modern = "changeDetection: ChangeDetectionStrategy.OnPush";
const imports = "import { Component as Screen, ChangeDetectionStrategy, signal as create } from '@angular/core';";

function screen(body = '', metadata = modern, name = 'MembersComponent')
{
  return imports + '\n@Screen({' + metadata + '}) export class ' + name + ' { ' + body + ' }';
}

function findings(path, source)
{
  return inspectAngular(new Map([[path, source]]));
}

function rejects(rule, path, source)
{
  const issues = findings(path, source);
  assert.ok(issues.some(issue => issue.rule === rule), JSON.stringify({ rule, issues }));
}

function goodScreen()
{
  const metadata = modern + ", templateUrl: './members.component.html', styleUrl: './members.component.css'";
  const view = "readonly store = inject(MembersStore); save() { this.store.save(); }";
  const tree = new Map([
    [component, screen(view, metadata)],
    [feature + 'members.component.html', '@if (store.ready()) { <button (click)="save()">Go</button> }'],
    [feature + 'members.component.css', 'button { color: blue }'],
    [element, screen('readonly label = input.required(); readonly chosen = output();', modern, 'MemberComponent')],
    [store, `import { memberSchema } from '@opencrane/protocol';
      export class MembersStore {
        private readonly value = signal('');
        readonly name = this.value.asReadonly();
        async save() {
          const response = await fetch('/people');
          this.value.set(memberSchema.parse(await response.json()));
        }
      }`],
    [feature + 'members.component.spec.ts', "class Example { view = signal(0); }"],
  ]);
  assert.deepEqual(inspectAngular(tree), []);
}
test('allow signal inputs, forwarded actions and a store validating replies', goodScreen);

function layout()
{
  rejects('component-path', 'apps/web/src/app/people/members.component.ts', screen());
  rejects('component-path', 'apps/web/src/app/features/members.component.ts', screen());
  rejects('component-name', feature + 'members.ts', screen());
  rejects('component-name', component, screen('', modern, 'Members'));
  rejects('component-resource', component, screen('', modern + ", templateUrl: './members.html'"));
  rejects('component-resource', component, screen('', modern + ", styleUrls: ['./members.css']"));
  rejects('store-path', feature + 'members.store.ts', 'export class MembersStore {}');
  rejects('store-name', 'apps/web/state/people/members.state.ts', 'export class MembersStore {}');
  rejects('store-name', store, 'export class MembersState {}');
  rejects('store-component', store, "import { Item } from './item.component'; class MembersStore {}");
  rejects('store-component', store, "import { MembersComponent as View } from './view';");
  rejects('element-feature', element, "import { Item } from '../features/people/item.component';" + screen());
}
test('keep screens, reusable elements and named stores in their own folders', layout);

function modernAngular()
{
  rejects('component-on-push', component, screen('', ''));
  rejects('component-standalone', component, screen('', modern + ', standalone: false'));
  rejects('component-input', component, screen('@Input() label: string;'));
  rejects('component-input', component, screen('@Output() action = new EventEmitter();'));
  rejects('component-inject', component, screen('constructor(private service: People) {}'));
  rejects('template-control', component, screen('', modern + ', template: `<p *ngIf="ready">Done</p>`'));
  rejects('template-state', feature + 'members.component.html', '<input [(ngModel)]="name" />');
  rejects('template-state', feature + 'members.component.html', '<button (click)="draft.set(1)">Go</button>');
  rejects('template-state', feature + 'members.component.html', '<button (click)="x = 1">Go</button>');
}
test('use standalone OnPush screens, signal inputs and built-in template control flow', modernAngular);

function componentState()
{
  rejects('component-state', component, screen('private readonly draft = create(0);'));
  rejects('component-state', component, screen('readonly draft = ng.signal(0);'));
  rejects('component-state', component, screen('readonly draft = linkedSignal(() => 1);'));
  rejects('component-state', component, screen('readonly draft = new BehaviorSubject(0);'));
  rejects('component-state', component, screen('count = 0;'));
  rejects('component-state', component, screen('edit() { this.store.draft.update(advance); }'));
  rejects('component-state', component, screen('edit() { this.draft.name = 2; }'));
  rejects('component-timer', component, screen('start() { window.setTimeout(load, 1); }'));
  rejects('store-private', store, 'class MembersStore { readonly draft = signal(0); }');
  const alias = 'const make = create; ' + screen('readonly draft = make(0);');
  rejects('component-state', component, alias);
  const rx = "import { Subject as Messages } from 'rxjs';" + screen('readonly out = new Messages();');
  rejects('component-state', component, rx);
  const safe = screen('readonly title = computed(() => this.people.name());');
  assert.deepEqual(findings(component, safe), []);
}
test('keep writable state, direct mutations and timers out of components', componentState);

function backendContracts()
{
  const imported = "import { memberSchema as checked } from '@opencrane/protocol/people';";
  rejects('component-validator', component, imported + screen());
  rejects('component-validator', component, screen('read(body) { return validator.safeParse(body); }'));
  rejects('component-validator', component, screen('read(response) { return response.json(); }'));
  rejects('component-validator', component, "import { z } from 'zod';" + screen());
  rejects('component-request', component, screen("load() { fetch('/people'); }"));
  rejects('component-request', component, screen("load() { const run = window.fetch; }"));
  const valid = "import { MemberStatus, type Member } from '@opencrane/protocol';\n";
  assert.deepEqual(findings(component, valid + screen()), []);
}
test('check replies in stores and share the existing HTTP detector', backendContracts);

function movedDebt()
{
  const writable = screen('readonly old = create(0);');
  const baseline = findings(component, writable);
  assert.deepEqual(regressions(baseline, findings(component, '\n' + writable)), []);
  const renamed = screen('readonly changed = create(0);');
  assert.equal(regressions(baseline, findings(component, renamed)).length, 1);
  const another = findings(feature + 'other.component.ts', screen('readonly old = create(0);', modern, 'OtherComponent'));
  assert.equal(regressions(baseline, another).length, 1);
  const twice = screen('readonly old = create(0); readonly newValue = create(0);');
  assert.equal(regressions(baseline, findings(component, twice)).length, 1);
}
test('an old issue cannot pay for a new field, second write or different component', movedDebt);

function realComparison()
{
  const cwd = mkdtempSync(join(tmpdir(), 'angular-boundary-'));
  const path = join(cwd, component);
  const checker = fileURLToPath(new URL('./angular.mjs', import.meta.url));
  try
  {
    execFileSync('git', ['init', '--quiet'], { cwd });
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, screen('readonly draft = create(0);'));
    const env = { ...process.env, QUALITY_BASE_SHA: commitBase(cwd) };
    const options = { cwd, env, encoding: 'utf8' };
    const unchanged = spawnSync(process.execPath, [checker], options);
    assert.equal(unchanged.status, 0, unchanged.stderr);
    const strict = spawnSync(process.execPath, [checker, '--strict'], options);
    assert.equal(strict.status, 1);
    assert.match(strict.stderr, /component-state/u);
    writeFileSync(join(cwd, feature, 'other.ts'), screen());
    const copy = spawnSync(process.execPath, [checker], options);
    assert.equal(copy.status, 1);
    assert.match(copy.stderr, /other\.ts/u);
  }
  finally
  {
    rmSync(cwd, { recursive: true, force: true });
  }
}
test('compare tracked and untracked changes with real Git blobs and audit all older issues', realComparison);

function replyBoundary()
{
  rejects('store-reply', store, 'class MembersStore { load() { return response.json(); } }');
  rejects('store-reply', store, 'class MembersStore { async load() { this.value.set(await res.json()); } }');
  rejects('store-name', 'apps/web/state/people/editor.ts', 'class Editor { private field = signal(0); }');
  const helper = 'class SaveFailure extends Error {} export class MembersStore {}';
  assert.deepEqual(findings(store, helper), []);

  const work = 'edit() { this.input.nativeElement.value = ""; this.store.clear(); Date.parse(text); }';
  const markdown = "import { parseMarkdown } from './markdown';";
  assert.deepEqual(findings(component, markdown + screen(work)), []);
}
test('reject unchecked replies but allow UI formatters, DOM updates and named store actions', replyBoundary);
