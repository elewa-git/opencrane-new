import { ChangeDetectionStrategy, Component, inject,
  type OnDestroy, type OnInit } from '@angular/core';
import { ClaimComponent } from './features/identity/claim/claim.component';
import { AuditComponent } from './features/record/history/audit.component';
import { McpInstallComponent } from './features/tools/installation/mcp-install.component';
import { ModelRegistryComponent } from './features/models/providers/model-registry.component';
import { SpendingComponent } from './features/models/spending/spending.component';
import { IntegrationRegisterComponent } from './features/tools/integrations/integration-register.component';
import { IntegrationDetailComponent } from './features/tools/integrations/integration-detail.component';
import { ToolAccessExplanationComponent } from './features/tools/integrations/tool-access-explanation.component';
import { ToolPolicyComponent } from './features/tools/policy/tool-policy.component';
import { WorkspaceComponent } from './features/conversations/workspace/workspace.component';
import { DirectChatComponent } from './features/conversations/direct/direct-chat.component';
import { ConversationsComponent } from './features/conversations/conversations.component';
import { SignInComponent } from './features/identity/sign-in/sign-in.component';
import { SharedStateComponent } from './elements/status/shared-state.component';
import { StateSpecimenComponent } from './elements/status/state-specimen.component';
import { OrganisationShellComponent } from './features/organisation/shell/organisation-shell.component';
import { OverviewComponent } from './features/organisation/overview/overview.component';
import { assistantCreateGroupId, normalisePathname, organisationPage, OrganisationPage,
  organisationPageLabel, peopleGroupId, peopleMemberId, toolExplanationServerId }
  from '../../state/navigation/organisation-pages';
import { AccountScreenComponent } from './features/account/account-screen.component';
import { MyToolsComponent } from './features/tools/personal/my-tools.component';
import { PersonalSettingsShellComponent } from './features/account/personal-settings-shell.component';
import { PeopleScreenComponent } from './features/people/directory/people-screen.component';
import { GroupDetailScreenComponent } from './features/people/groups/group-detail-screen.component';
import { MemberDetailScreenComponent } from './features/people/members/member-detail-screen.component';
import { SharedAssistantAdminComponent } from './features/people/shared-assistants/shared-assistant-admin.component';
import { OwnershipScreenComponent } from './features/people/ownership/ownership-screen.component';
import { InvitationJoinComponent, invitationLink } from './features/people/invitations/invitation-join.component';
import { SharedAssistantPickerComponent } from './features/conversations/shared/shared-assistant-picker.component';
import {
  accountAddress, personalSettingsPage, PersonalSettingsPage, personalSettingsPageLabel,
} from '../../state/navigation/personal-pages';
import { SurveyComponent } from './features/agents/welcome/survey.component';
import { PersonaReviewComponent } from './features/agents/welcome/persona-review.component';
import { WelcomeChatComponent } from './features/agents/welcome/welcome-chat.component';
import { AppPageStore } from '../../state/navigation/app-page.store';
import { NavigationStore } from '../../state/navigation/navigation.store';
import { NAVIGATE } from './core/navigate';
import { organisationName } from './core/organisation-name';

@Component({
  selector: 'oc-app-page',
  imports: [
    ClaimComponent, StateSpecimenComponent, McpInstallComponent, SharedStateComponent, SignInComponent, WorkspaceComponent, DirectChatComponent, ConversationsComponent,
    ToolPolicyComponent, ToolAccessExplanationComponent,
    ModelRegistryComponent, SpendingComponent, AuditComponent, IntegrationRegisterComponent, IntegrationDetailComponent,
    OrganisationShellComponent, OverviewComponent,
    AccountScreenComponent, MyToolsComponent, PersonalSettingsShellComponent, PeopleScreenComponent,
    GroupDetailScreenComponent, MemberDetailScreenComponent,
    SharedAssistantAdminComponent, SharedAssistantPickerComponent, OwnershipScreenComponent, SurveyComponent,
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
class AppPageComponent implements OnInit, OnDestroy {
  private readonly pathname = normalisePathname(globalThis.location.pathname);
  private readonly workspacePath = this.pathname === '/workspace'
    || this.pathname.startsWith('/workspace/');
  protected readonly claimPage = this.pathname === '/claim';
  protected readonly invitation = invitationLink(this.pathname);
  protected readonly workspacePage = this.pathname === '/workspace';
  protected readonly directChatPage = this.pathname === '/workspace/direct';
  protected readonly conversationsPage = this.pathname === '/workspace/conversations';
  protected readonly sharedAssistantPickerPage = this.pathname === '/workspace/shared';
  protected readonly orgPage = this.pathname === '/org' || this.pathname.startsWith('/org/');
  /** Use the page selected by the personal menu to open the corresponding screen. */
  protected readonly personalPage = PersonalSettingsPage;
  protected readonly settingsPage = personalSettingsPage(this.pathname);
  protected readonly personalToolsServerId = this.settingsPage === PersonalSettingsPage.Tools
    ? new URLSearchParams(globalThis.location.search).get('serverId') ?? '' : '';
  protected readonly accountPath = this.pathname === accountAddress
    || this.pathname.startsWith(accountAddress + '/');
  protected readonly surveyPage = this.pathname === '/welcome/survey';
  protected readonly personaReviewPage = this.pathname === '/welcome/persona';
  protected readonly welcomeChatPage = this.pathname === '/welcome';
  /** Use the same page names when resolving an address and choosing what to display. */
  protected readonly organisationPage = OrganisationPage;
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

  protected readonly store = new AppPageStore(
    inject(NAVIGATE), this.workspacePath, this.directChatPage,
  );

  /** Check welcome progress before opening a workspace address. */
  ngOnInit(): void {
    void this.store.start();
  }

  /** Stop checking progress when navigation replaces this page. */
  ngOnDestroy(): void {
    this.store.close();
  }

  /** Keep the requested page name visible when the page has no content. */
  protected unavailableTitle(): string {
    return organisationPageLabel(this.activePage) ?? 'Page not found';
  }
}

@Component({
  selector: 'app-root',
  imports: [AppPageComponent],
  template: '@for (page of navigation.pages(); track page) { <oc-app-page /> }',
  styles: ':host { display: contents; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:popstate)': 'navigation.changePage()' },
})
export class AppComponent {
  protected readonly navigation = new NavigationStore();
}
