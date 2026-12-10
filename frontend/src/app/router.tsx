import type {ReactElement} from 'react';
import {createBrowserRouter, Navigate} from 'react-router';
import {AssistantPage} from './pages/assistant-page';
import {ChatPage} from './pages/chat-page';
import {DocumentationPage} from './pages/documentation-page';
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
import {HOME_PATH, ROUTES, SECTIONS, type PagePath} from './routes';
import {AdminOnly} from './shell/admin-only';
import {Workspace} from './shell/workspace';

// One page per entry in routes.ts. Adding a route there without a page here is a compile error.
const PAGES: Record<PagePath, ReactElement> = {
  '/ingestion': <IngestionPage />,
  '/chat': <ChatPage />,
  '/releases': <ReleasesPage />,
  '/assistant': <AssistantPage />,
  '/visitors': <VisitorsPage />,
  '/settings/documentation': <DocumentationPage />,
  '/account': <AccountPage />,
  '/organizations/new': <CreateOrganizationPage />,
  '/evaluations/questions': <EvaluationQuestionsPage />,
  '/evaluations/reports': <EvaluationReportsPage />,
  '/evaluations/settings': <EvaluationSettingsPage />,
  '/jobs': <JobsPage />,
  '/team': <TeamPage />,
  '/settings': <SettingsPage />,
};

export const router = createBrowserRouter([
  // The public assistant uses a separate layout and requires no sign-in.
  {path: '/a/:orgId', element: <HostedAssistantPage />},
  {
    element: <Workspace />,
    children: [
      {index: true, element: <Navigate to={HOME_PATH} replace />},
      // The old single Evaluations page now lives at /evaluations/questions.
      {path: '/evaluations', element: <Navigate to={SECTIONS.Evaluations.home} replace />},
      {path: '/ingestion/documents', element: <Navigate to="/ingestion" replace />},
      {path: '/ingestion/sources/:sourceId', element: <WebsiteSourcePage />},
      {path: '/visitors/conversations/:conversationId', element: <VisitorConversationPage />},
      ...ROUTES.map((route) => ({path: route.pattern ?? route.path, element: route.admin ? <AdminOnly>{PAGES[route.path]}</AdminOnly> : PAGES[route.path]})),
      {path: '*', element: <Navigate to={HOME_PATH} replace />},
    ],
  },
]);
