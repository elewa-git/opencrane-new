import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { _WatchStartup } from '../../src/bootstrap/startup-error';
import { LiveViewComponent } from '../../src/app/features/computers/live-view/live-view.component';

// Let the browser check the computer viewer without opening the workspace.
@Component({ selector: 'app-root', imports: [LiveViewComponent],
  template: '<main style="max-width:1000px;margin:auto;padding:16px"><oc-live-view conversationId="chat" /></main>' })
class LiveViewHost
{}

const startup = bootstrapApplication(LiveViewHost);
void _WatchStartup(startup);
