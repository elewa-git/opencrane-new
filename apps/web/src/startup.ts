import { bootstrapApplication } from '@angular/platform-browser';

import { AppComponent } from './app/app.component';
import { appConfig } from './app/app.config';
import { _ReportStartupError } from './startup-error';

const application = bootstrapApplication(AppComponent, appConfig);
application.catch(_ReportStartupError);
