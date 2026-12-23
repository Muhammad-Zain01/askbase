import type {ReactElement} from 'react';
import {createBrowserRouter, Navigate} from 'react-router';
import {DashboardPage} from './pages/dashboard-page';
import {ToolsPage} from './pages/tools-page';
import {ConnectorPage} from './pages/connector-page';
import {KnowledgeRetrievalPage} from './pages/knowledge-retrieval-page';
import {AppPage, WebSearchRedirect} from './pages/app-page';
import {ToolNotFound, ToolPage} from '@/features/tools/tool-page';
import {ChannelPage} from './pages/channel-page';
import {WidgetTestPage} from './pages/widget-test-page';
import {ChannelsPage} from './pages/channels-page';
import {ChatPage} from './pages/chat-page';
import {AccountPage} from './pages/account-page';
import {CreateOrganizationPage} from './pages/create-organization-page';
import {EvaluationQuestionsPage} from './pages/evaluation-questions-page';
import {EvaluationReportsPage} from './pages/evaluation-reports-page';
import {EvaluationSettingsPage} from './pages/evaluation-settings-page';
import {HostedAssistantPage} from './pages/hosted-assistant-page';
import {KnowledgePage} from './pages/knowledge-page';
import {JobsPage} from './pages/jobs-page';
import {VersionPage} from './pages/version-page';
import {VersionsPage} from './pages/versions-page';
import {VisitorsPage} from './pages/visitors-page';
import {VisitorConversationPage} from './pages/visitor-conversation-page';
import {SettingsPage} from './pages/settings-page';
import {TeamPage} from './pages/team-page';
import {WebsiteSourcePage} from './pages/website-source-page';
import {AuthGate} from '@/features/auth/auth-gate';
import {LoginPage} from './pages/login-page';
import {SetupPage} from './pages/setup-page';
import {AppShell} from './shell/app-shell';
import {CREATE_ORGANIZATION_PATH, HOME_PATH, LOGIN_PATH, ROUTES, SETUP_PATH, type PagePath} from './routes';
import {AdminOnly} from './shell/admin-only';
import {Workspace} from './shell/workspace';

// One page per entry in routes.ts. Adding a route there without a page here is a compile error.
const PAGES: Record<PagePath, ReactElement> = {
  '/dashboard': <DashboardPage />,
  '/knowledge': <KnowledgePage />,
  '/chat': <ChatPage />,
  '/versions': <VersionsPage />,
  '/tools': <ToolsPage />,
  '/channels': <ChannelsPage />,
  '/visitors': <VisitorsPage />,
  '/account': <AccountPage />,
  '/evaluations/questions': <EvaluationQuestionsPage />,
  '/evaluations/reports': <EvaluationReportsPage />,
  '/evaluations/settings': <EvaluationSettingsPage />,
  '/jobs': <JobsPage />,
  '/team': <TeamPage />,
  '/settings': <SettingsPage />,
};

export const router = createBrowserRouter([
  // The hosted assistant is public and never loads a workspace session.
  {path: '/a/:channelId', element: <HostedAssistantPage />},
  {
    element: <AuthGate />,
    children: [
      {path: LOGIN_PATH, element: <LoginPage />},
      {path: SETUP_PATH, element: <SetupPage />},
      {
        element: <Workspace />,
        children: [
          {path: CREATE_ORGANIZATION_PATH, element: <CreateOrganizationPage />},
          // Outside the shell, so nothing but the website and its widget is on the page.
          {path: '/channels/:channelId/test', element: <AdminOnly><WidgetTestPage /></AdminOnly>},
          {
            element: <AppShell />,
            children: [
              {index: true, element: <Navigate to={HOME_PATH} replace />},
              {path: '/knowledge/sources/:sourceId', element: <WebsiteSourcePage />},
              {path: '/versions/:number', element: <VersionPage />},
              {path: '/channels/:channelId', element: <AdminOnly><ChannelPage /></AdminOnly>},
              {path: '/tools/knowledge-retrieval', element: <AdminOnly><KnowledgeRetrievalPage /></AdminOnly>},
              {path: '/tools/apps/:app', element: <AdminOnly><AppPage /></AdminOnly>},
              // The address of the single Web search tool, before its tools were grouped by app.
              {path: '/tools/web-search', element: <WebSearchRedirect />},
              {path: '/tools/custom-api/:id', element: <AdminOnly><ConnectorPage kind="api" /></AdminOnly>},
              {path: '/tools/*', element: <AdminOnly><ToolPage>{() => <ToolNotFound />}</ToolPage></AdminOnly>},
              {path: '/visitors/conversations/:conversationId', element: <VisitorConversationPage />},
              ...ROUTES.map((route) => ({path: route.pattern ?? route.path, element: route.admin ? <AdminOnly>{PAGES[route.path]}</AdminOnly> : PAGES[route.path]})),
              {path: '*', element: <Navigate to={HOME_PATH} replace />},
            ],
          },
        ],
      },
    ],
  },
]);
