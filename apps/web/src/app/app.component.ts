import { ChangeDetectionStrategy, Component, inject, signal,
  type OnDestroy, type OnInit } from '@angular/core';
import { ClaimComponent } from './features/identity/claim/claim.component';
import { AuditScreen } from './audit/audit';
import { McpInstall } from './mcp-install/mcp-install';
import { ModelsScreen } from './models/model-registry';
import { SpendingScreen } from './spending/spending';
import { IntegrationRegister } from './integrations/integration-register';
import { IntegrationDetail } from './integrations/integration-detail';
import { ToolAccessExplanation } from './integrations/tool-access-explanation';
import { ToolPolicyScreen } from './tool-policy/tool-policy';
import { Workspace } from './chat/workspace';
import { DirectChat } from './chat/direct-chat';
import { Conversations } from './chat/conversations';
import { SignInComponent } from './features/identity/sign-in/sign-in.component';
import { SharedState } from './shared-state/shared-state';
import { StateSpecimen } from './shared-state/state-specimen';
import { OrganisationShell } from './organisation/organisation-shell';
import { OverviewScreen } from './organisation/overview';
import { assistantCreateGroupId, normalisePathname, organisationPage,
  organisationPageLabel, peopleGroupId, peopleMemberId, toolExplanationServerId,
  type OrganisationPage }
  from './organisation/pages';
import { AccountScreen } from './settings/account-screen';
import { MyTools } from './settings/my-tools';
import { PersonalSettingsShell } from './settings/personal-settings-shell';
import { PeopleScreenComponent } from './features/people/directory/people-screen.component';
import { GroupDetailScreenComponent } from './features/people/groups/group-detail-screen.component';
import { MemberDetailScreenComponent } from './features/people/members/member-detail-screen.component';
import { SharedAssistantAdminComponent } from './features/people/shared-assistants/shared-assistant-admin.component';
import { OwnershipScreenComponent } from './features/people/ownership/ownership-screen.component';
import { InvitationJoinComponent, invitationLink } from './features/people/invitations/invitation-join.component';
import { SharedAssistantPicker } from './chat/shared-assistant-picker';
import { personalSettingsPage, personalSettingsPageLabel } from './settings/pages';
import { SurveyComponent } from './features/agents/welcome/survey.component';
import { PersonaReviewComponent } from './features/agents/welcome/persona-review.component';
import { WelcomeChatComponent } from './features/agents/welcome/welcome-chat.component';
import { onboardingEntry, reportEntryFailure } from '../../state/onboarding/entry';
import { NAVIGATE } from './core/navigate';
import { organisationName } from './core/organisation-name';

@Component({
  selector: 'oc-app-page',
  imports: [
    ClaimComponent, StateSpecimen, McpInstall, SharedState, SignInComponent, Workspace, DirectChat, Conversations,
    ToolPolicyScreen, ToolAccessExplanation,
    ModelsScreen, SpendingScreen, AuditScreen, IntegrationRegister, IntegrationDetail,
    OrganisationShell, OverviewScreen,
    AccountScreen, MyTools, PersonalSettingsShell, PeopleScreenComponent,
    GroupDetailScreenComponent, MemberDetailScreenComponent,
    SharedAssistantAdminComponent, SharedAssistantPicker, OwnershipScreenComponent, SurveyComponent,
    PersonaReviewComponent,
    WelcomeChatComponent, InvitationJoinComponent,
  ],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.workspace-root]': 'workspacePage || directChatPage || conversationsPage',
    '[class.settings-root]': 'accountPath',
  },
})
class AppPage implements OnInit, OnDestroy {
  protected readonly overviewAccessLost = signal(false);
  protected readonly overviewPages = signal<readonly OrganisationPage[]>([]);
  private readonly navigate = inject(NAVIGATE);
  private readonly entryRequest = new AbortController();
  private readonly pathname = normalisePathname(globalThis.location.pathname);
  private readonly workspacePath = this.pathname === '/workspace'
    || this.pathname.startsWith('/workspace/');
  protected readonly workspaceEntry = signal<'checking' | 'failed' | 'open'>(
    this.workspacePath ? 'checking' : 'open',
  );
  protected readonly claimPage = this.pathname === '/claim';
  protected readonly invitation = invitationLink(this.pathname);
  protected readonly workspacePage = this.pathname === '/workspace';
  protected readonly directChatPage = this.pathname === '/workspace/direct';
  protected readonly conversationsPage = this.pathname === '/workspace/conversations';
  protected readonly sharedAssistantPickerPage = this.pathname === '/workspace/shared';
  protected readonly orgPage = this.pathname === '/org' || this.pathname.startsWith('/org/');
  protected readonly settingsPage = personalSettingsPage(this.pathname);
  protected readonly personalToolsServerId = this.pathname === '/account/tools'
    ? new URLSearchParams(globalThis.location.search).get('serverId') ?? '' : '';
  protected readonly accountPath = this.pathname === '/account'
    || this.pathname.startsWith('/account/');
  protected readonly surveyPage = this.pathname === '/welcome/survey';
  protected readonly personaReviewPage = this.pathname === '/welcome/persona';
  protected readonly welcomeChatPage = this.pathname === '/welcome';
  protected readonly activePage = organisationPage(this.pathname);
  protected readonly peopleGroupId = peopleGroupId(this.pathname);
  protected readonly peopleMemberId = peopleMemberId(this.pathname);
  protected readonly ownershipPage = this.pathname === '/org/people/owners';
  protected readonly assistantCreateGroupId = assistantCreateGroupId(this.pathname);
  protected readonly installPage = this.pathname === '/org/integrations/new';
  protected readonly toolServer = /^\/org\/integrations\/([\w-]+)\/tools$/u.exec(this.pathname)?.[1];
  protected readonly explanationServer = toolExplanationServerId(this.pathname);
  protected readonly changesServer = /^\/org\/integrations\/([\w-]{1,200})\/changes$/u
    .exec(this.pathname)?.[1];
  protected readonly detailServer = this.installPage
    ? undefined
    : /^\/org\/integrations\/([\w-]+)$/u.exec(this.pathname)?.[1];
  protected readonly auditConversation = /^\/history\/([\w-]+)$/u.exec(this.pathname)?.[1];
  protected readonly statesPage = this.pathname === '/org/states';
  protected readonly organisation = organisationName() || 'Your organisation';
  protected readonly personalSettingsPageLabel = personalSettingsPageLabel;

  /** Check welcome progress before opening a workspace address. */
  ngOnInit(): void {
    if (this.workspacePath) {
      void this.checkWorkspaceEntry();
    }
  }

  /** Stop checking progress when navigation replaces this page. */
  ngOnDestroy(): void {
    this.entryRequest.abort();
  }

  /** Read the saved welcome step before opening a workspace page or returning to setup. */
  protected async checkWorkspaceEntry(): Promise<void> {
    this.workspaceEntry.set('checking');
    const signal = this.entryRequest.signal;
    try {
      const entry = await onboardingEntry(signal);
      if (signal.aborted) {
        return;
      }
      if (entry.kind === 'destination' && entry.path !== '/workspace') {
        // Keep the colleague link usable while a model is missing after persona approval.
        if (entry.path !== '/welcome' || !this.directChatPage) {
          this.navigate(entry.path);
          return;
        }
      }
      // Let each page handle sign-in and access refusals from its own requests.
      this.workspaceEntry.set('open');
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      reportEntryFailure(error, 'workspace');
      this.workspaceEntry.set('failed');
    }
  }

  /** Keep the requested page name visible when the page has no content. */
  protected unavailableTitle(): string {
    return organisationPageLabel(this.activePage) ?? 'Page not found';
  }
}

@Component({
  selector: 'app-root',
  imports: [AppPage],
  template: '@for (page of pages(); track page) { <oc-app-page /> }',
  styles: ':host { display: contents; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:popstate)': 'changePage()' },
})
export class App {
  protected readonly pages = signal([0]);

  /** Replace the current page to discard its private state when the address changes. */
  protected changePage(): void {
    // Recreate the page so its reads, live connections and private replies end on navigation.
    const nextPage = (this.pages()[0] ?? 0) + 1;
    this.pages.set([nextPage]);
  }
}
