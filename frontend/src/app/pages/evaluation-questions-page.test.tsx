import * as Tooltip from '@radix-ui/react-tooltip';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {describe, expect, it, vi} from 'vitest';
import {JobsContext} from '@/features/jobs/jobs-context';
import type {EvalJobOverview} from '@/lib/api/evaluations';
import {EvaluationQuestionsPage} from './evaluation-questions-page';

vi.mock('@/features/documents/documents-context', () => ({useDocuments: () => ({documents: []})}));
vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'org-1'}));
vi.mock('@/features/settings/use-app-settings', () => ({useAppSettings: () => ({state: {status: 'loading'}})}));

function renderQuestions(status: EvalJobOverview['status'], kind: EvalJobOverview['kind'] = 'generate') {
  const job: EvalJobOverview = {
    id: 'job-1', kind, status, target_id: 'target-1', document_id: 'doc-1', document_name: 'Policy',
    created_at: '2026-12-11T09:35:00Z', completed: 0, total: 5, attempts: 1, error: null,
  };
  return renderToStaticMarkup(
    <MemoryRouter>
      <Tooltip.Provider>
        <JobsContext.Provider value={{data: [job], loading: false, stale: false, refreshing: false, error: undefined, reload: () => {}, activeCount: 1}}>
          <EvaluationQuestionsPage />
        </JobsContext.Provider>
      </Tooltip.Provider>
    </MemoryRouter>,
  );
}

describe('Questions page generation', () => {
  it.each(['queued', 'running'] as const)('shows only the generation loader and disables the header actions while %s', (status) => {
    const html = renderQuestions(status);

    expect(html).toContain('Generating questions…');
    const [help, ...actions] = html.match(/<button\b[^>]*>.*?<\/button>/gs) ?? [];
    expect(help).toContain('About Questions');
    expect(help).not.toContain('disabled=""');
    expect(html).not.toContain('Only approved questions are run.');
    expect(actions.map(action => action.replace(/<[^>]*>/g, '').trim())).toEqual([
      'Add question', 'Run evaluation', 'Generate questions',
    ]);
    for (const action of actions) expect(action).toMatch(/^<button\b[^>]*\bdisabled=""/);
    expect(html).not.toContain('Search questions');
    expect(html).not.toContain('No questions yet');
  });

  it('restores the actions and shows Retry after a generation failure', () => {
    const html = renderQuestions('failed');

    expect(html).toContain('Question generation failed');
    expect(html).toContain('Retry');
    expect(html).toContain('Search questions');
    expect(html).not.toContain('disabled=""');
  });

  it('keeps actions available while an evaluation is running', () => {
    const html = renderQuestions('running', 'evaluate');

    expect(html).toContain('Search questions');
    expect(html).not.toContain('Generating questions…');
    expect(html).not.toContain('disabled=""');
  });
});
