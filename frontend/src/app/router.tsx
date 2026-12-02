import type {ReactElement} from 'react';
import {createBrowserRouter, Navigate} from 'react-router';
import {ChatPage} from './pages/chat-page';
import {EvaluationQuestionsPage} from './pages/evaluation-questions-page';
import {EvaluationReportsPage} from './pages/evaluation-reports-page';
import {EvaluationSettingsPage} from './pages/evaluation-settings-page';
import {IngestionPage} from './pages/ingestion-page';
import {JobsPage} from './pages/jobs-page';
import {SettingsPage} from './pages/settings-page';
import {WebsiteSourcePage} from './pages/website-source-page';
import {HOME_PATH, ROUTES, SECTIONS, type PagePath} from './routes';
import {AppShell} from './shell/app-shell';

// One page per entry in routes.ts. Adding a route there without a page here is a compile error.
const PAGES: Record<PagePath, ReactElement> = {
  '/ingestion': <IngestionPage />,
  '/chat': <ChatPage />,
  '/evaluations/questions': <EvaluationQuestionsPage />,
  '/evaluations/reports': <EvaluationReportsPage />,
  '/evaluations/settings': <EvaluationSettingsPage />,
  '/jobs': <JobsPage />,
  '/settings': <SettingsPage />,
};

export const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      {index: true, element: <Navigate to={HOME_PATH} replace />},
      // The old single Evaluations page now lives at /evaluations/questions.
      {path: '/evaluations', element: <Navigate to={SECTIONS.Evaluations.home} replace />},
      {path: '/ingestion/documents', element: <Navigate to="/ingestion" replace />},
      {path: '/ingestion/sources/:sourceId', element: <WebsiteSourcePage />},
      ...ROUTES.map((route) => ({path: route.pattern ?? route.path, element: PAGES[route.path]})),
      {path: '*', element: <Navigate to={HOME_PATH} replace />},
    ],
  },
]);
