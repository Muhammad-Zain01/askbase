import type {ReactElement} from 'react';
import {createBrowserRouter, Navigate} from 'react-router';
import {AssistantPage} from './pages/assistant-page';
import {ChatPage} from './pages/chat-page';
import {AccountPage} from './pages/account-page';
import {CreateOrganizationPage} from './pages/create-organization-page';
import {EvaluationQuestionsPage} from './pages/evaluation-questions-page';
import {EvaluationReportsPage} from './pages/evaluation-reports-page';
import {EvaluationSettingsPage} from './pages/evaluation-settings-page';
import {HostedAssistantPage} from './pages/hosted-assistant-page';
import {IngestionPage} from './pages/ingestion-page';
import {JobsPage} from './pages/jobs-page';
import {ReleasesPage} from './pages/releases-page';
import {VisitorsPage} from './pages/visitors-page';
import {VisitorConversationPage} from './pages/visitor-conversation-page';
import {SettingsPage} from './pages/settings-page';
import {TeamPage} from './pages/team-page';
import {WebsiteSourcePage} from './pages/website-source-page';
import {AuthGate} from '@/features/auth/auth-gate';
import {LoginPage} from './pages/login-page';
import {SetupPage} from './pages/setup-page';
import {AppShell} from './shell/app-shell';
import {CREATE_ORGANIZATION_PATH, DOCS_PATH, HOME_PATH, LOGIN_PATH, ROUTES, SETUP_PATH, type PagePath} from './routes';
import {AdminOnly} from './shell/admin-only';
import {Workspace} from './shell/workspace';

// One page per entry in routes.ts. Adding a route there without a page here is a compile error.
const PAGES: Record<PagePath, ReactElement> = {
  '/ingestion': <IngestionPage />,
  '/chat': <ChatPage />,
  '/releases': <ReleasesPage />,
  '/assistant': <AssistantPage />,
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
  // These routes don't load the account or organization, even on a fresh installation.
  {path: `${DOCS_PATH}/*`, lazy: () => import('./pages/documentation-page')},
  {path: '/a/:orgId', element: <HostedAssistantPage />},
  {
    element: <AuthGate />,
    children: [
      {path: LOGIN_PATH, element: <LoginPage />},
      {path: SETUP_PATH, element: <SetupPage />},
      {
        element: <Workspace />,
        children: [
          {path: CREATE_ORGANIZATION_PATH, element: <CreateOrganizationPage />},
          {
            element: <AppShell />,
            children: [
              {index: true, element: <Navigate to={HOME_PATH} replace />},
              // The old single Evaluations page now lives at /evaluations/questions.
              {path: '/evaluations', element: <Navigate to="/evaluations/questions" replace />},
              {path: '/ingestion/documents', element: <Navigate to="/ingestion" replace />},
              {path: '/ingestion/sources/:sourceId', element: <WebsiteSourcePage />},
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
