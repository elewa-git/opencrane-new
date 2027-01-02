/** @file Select the screen and menu for a browser address after the store checks entry. */

import { ChangeDetectionStrategy, Component, inject,
  type OnDestroy, type OnInit } from '@angular/core';
import { PresentationState } from '../core/presentation.types';
import { ClaimComponent } from '../features/identity/claim/claim.component';
import { AuditComponent } from '../features/record/history/audit.component';
import { McpInstallComponent } from '../features/tools/installation/setup/mcp-install.component';
import { ModelRegistryComponent } from '../features/models/providers/model-registry.component';
import { SpendingComponent } from '../features/models/spending/spending.component';
import { IntegrationRegisterComponent } from '../features/tools/integrations/integration-register.component';
import { IntegrationDetailComponent } from '../features/tools/integrations/details/integration-detail.component';
import { ToolAccessExplanationComponent } from '../features/tools/integrations/explanation/tool-access-explanation.component';
import { ToolPolicyComponent } from '../features/tools/policy/rules/tool-policy.component';
import { WorkspaceComponent } from '../features/conversations/workspace/workspace.component';
import { DirectChatComponent } from '../features/conversations/direct/direct-chat.component';
import { ConversationsComponent } from '../features/conversations/conversations.component';
import { SignInComponent } from '../features/identity/sign-in/sign-in.component';
import { SharedStateComponent } from '../elements/status/shared-state.component';
import { StateSpecimenComponent } from '../features/organisation/states/state-specimen.component';
import { OrganisationShellComponent } from '../features/organisation/shell/organisation-shell.component';
import { OverviewComponent } from '../features/organisation/overview/overview.component';
import {
  newIntegrationAddress, organisationRoot, ownerAddress,
  assistantCreateGroupId, normalisePathname, organisationPage,
  organisationPageLabel, peopleGroupId, peopleMemberId, toolExplanationServerId,
} from '../../../state/navigation/organisation/organisation-pages';
import { OrganisationPage } from '../../../state/navigation/organisation/organisation-pages.types';
import { AccountScreenComponent } from '../features/account/profile/account-screen.component';
import { MyToolsComponent } from '../features/tools/personal/my-tools.component';
import { PersonalSettingsShellComponent } from '../features/account/personal-settings-shell.component';
import { PeopleScreenComponent } from '../features/people/directory/people-screen.component';
import { GroupDetailScreenComponent } from '../features/people/groups/group-detail-screen.component';
import { MemberDetailScreenComponent } from '../features/people/members/member-detail-screen.component';
import { SharedAssistantAdminComponent } from '../features/people/shared-assistants/shared-assistant-admin.component';
import { OwnershipScreenComponent } from '../features/people/ownership/ownership-screen.component';
import { InvitationJoinComponent, invitationLink } from '../features/people/invitations/invitation-join.component';
import { SharedAssistantPickerComponent } from '../features/conversations/shared/shared-assistant-picker.component';
import {
  accountAddress, personalSettingsPage, personalSettingsPageLabel,
} from '../../../state/navigation/personal-pages';
import { PersonalSettingsPage } from '../../../state/navigation/personal-pages.types';
import { SurveyComponent } from '../features/agents/welcome/survey/survey.component';
import { PersonaReviewComponent } from '../features/agents/welcome/persona/persona-review.component';
import { WelcomeChatComponent } from '../features/agents/welcome/chat/welcome-chat.component';
import { WorkspaceAddress } from '../../../state/navigation/workspace/workspace-addresses';
import { WorkspaceEntry } from '../../../state/navigation/workspace/workspace-entry.types';
import { entryPaths } from '../../../state/onboarding/entry';
import { AppPageStore } from '../../../state/navigation/workspace/app-page.store';
import { NAVIGATE } from '../core/navigate';
import { organisationName } from '../core/organisation-name';

const claimAddress = '/claim';
const statesAddress = '/org/states';
const noServer = '';
const defaultOrganisationName = 'Your organisation';
const missingPageTitle = 'Page not found';

/** Render the permitted page and its navigation after the browser checks this visit. */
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
  templateUrl: './app-page.component.html',
  styleUrl: './app-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.workspace-root]': 'workspacePage || directChatPage || conversationsPage',
    '[class.settings-root]': 'accountPath',
  },
})
export class AppPageComponent implements OnInit, OnDestroy
{
  private readonly pathname = normalisePathname(globalThis.location.pathname);
  private readonly workspacePath = this.pathname === entryPaths.workspace
    || this.pathname.startsWith(WorkspaceAddress.Assistant + '/');
  protected readonly claimPage = this.pathname === claimAddress;
  protected readonly invitation = invitationLink(this.pathname);
  /** Present loading, failed and unavailable pages with the shared state labels. */
  protected readonly pageStatus = PresentationState;
  /** Let the template follow the entry check without writing to it. */
  protected readonly workspaceEntry = WorkspaceEntry;
  protected readonly workspacePage = this.pathname === entryPaths.workspace;
  protected readonly directChatPage = this.pathname === WorkspaceAddress.Direct;
  protected readonly conversationsPage = this.pathname === WorkspaceAddress.Conversations;
  protected readonly sharedAssistantPickerPage = this.pathname === WorkspaceAddress.Shared;
  protected readonly orgPage = this.pathname === organisationRoot
    || this.pathname.startsWith(organisationRoot + '/');
  /** Use the page selected by the personal menu to open the corresponding screen. */
  protected readonly personalPage = PersonalSettingsPage;
  protected readonly settingsPage = personalSettingsPage(this.pathname);
  protected readonly personalToolsServerId = this.settingsPage === PersonalSettingsPage.Tools
    ? new URLSearchParams(globalThis.location.search).get('serverId') ?? noServer : noServer;
  protected readonly accountPath = this.pathname === accountAddress
    || this.pathname.startsWith(accountAddress + '/');
  protected readonly surveyPage = this.pathname === entryPaths.survey;
  protected readonly personaReviewPage = this.pathname === entryPaths.persona;
  protected readonly welcomeChatPage = this.pathname === entryPaths.welcome;
  /** Use the same page names when resolving an address and choosing what to display. */
  protected readonly organisationPage = OrganisationPage;
  protected readonly activePage = organisationPage(this.pathname);
  protected readonly peopleGroupId = peopleGroupId(this.pathname);
  protected readonly peopleMemberId = peopleMemberId(this.pathname);
  protected readonly ownershipPage = this.pathname === ownerAddress;
  protected readonly assistantCreateGroupId = assistantCreateGroupId(this.pathname);
  protected readonly installPage = this.pathname === newIntegrationAddress;
  protected readonly toolServer = /^\/org\/integrations\/([\w-]+)\/tools$/u.exec(this.pathname)?.[1];
  protected readonly explanationServer = toolExplanationServerId(this.pathname);
  protected readonly changesServer = /^\/org\/integrations\/([\w-]{1,200})\/changes$/u
    .exec(this.pathname)?.[1];
  protected readonly detailServer = this.installPage
    ? undefined
    : /^\/org\/integrations\/([\w-]+)$/u.exec(this.pathname)?.[1];
  protected readonly auditConversation = /^\/history\/([\w-]+)$/u.exec(this.pathname)?.[1];
  protected readonly statesPage = this.pathname === statesAddress;
  protected readonly organisation = organisationName() || defaultOrganisationName;
  protected readonly personalSettingsPageLabel = personalSettingsPageLabel;

  protected readonly store = new AppPageStore(
    inject(NAVIGATE), this.workspacePath, this.directChatPage,
  );

  /** Check welcome progress before opening a workspace address. */
  ngOnInit(): void
  {
    void this.store.start();
  }

  /** Stop checking progress when navigation replaces this page. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Keep the requested page name visible when the page has no content. */
  protected unavailableTitle(): string
  {
    return organisationPageLabel(this.activePage) ?? missingPageTitle;
  }
}
