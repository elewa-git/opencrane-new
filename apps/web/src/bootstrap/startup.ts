/** @file Start the website with its root component and application settings. */

import { bootstrapApplication } from '@angular/platform-browser';

import { AppComponent } from '../app/app.component';
import { appConfig } from '../app/app.config';
import { _WatchStartup } from './startup-error';

const application = bootstrapApplication(AppComponent, appConfig);
void _WatchStartup(application);
