import unittest
from importlib.metadata import version
from threading import Event, Thread
from types import SimpleNamespace
from unittest.mock import patch

import httpx
from kombu.exceptions import OperationalError
from openai import APIStatusError

import test_pipeline as pipeline
from app.core.errors import ServiceError
from app.models.evaluation import EvaluationCase as Case, EvaluationDataset as Dataset, EvaluationJob as Job, EvaluationResult as Result, EvaluationRun as Run
from app.services.ragas_service import RagasService


class EvaluationHarness(unittest.TestCase):
    """Run the API with one ingested document and capture published jobs without Redis."""
    setUpClass = classmethod(pipeline.PipelineTests.setUpClass.__func__)
    tearDownClass = classmethod(pipeline.PipelineTests.tearDownClass.__func__)
    upload = pipeline.PipelineTests.upload

    def setUp(self):
        self.publish_patch = patch('app.application.publish_evaluation')
        self.publish = self.publish_patch.start()
        self.addCleanup(self.publish_patch.stop)
        pipeline.PipelineTests.setUp(self)
        self.service = self.app.state.evaluation_controller.service
        self.repo = self.service.repository
        self.upload()
        self.doc = self.client.get('/api/documents').json()[0]

    def tearDown(self):
        pipeline.PipelineTests.tearDown(self)

    def generate(self):
        response = self.client.post('/api/evaluations/datasets', json={'document_id':self.doc['id'], 'question_count':2})
        self.assertEqual(response.status_code,202,response.text)
        ids = response.json()
        candidates = [dict(question='How long?', reference_answer='30 days.',
            evidence=[dict(text='Returns are accepted within 30 days.',page=None,chunk=1)],kind='answer',review_status='pending')]
        with patch.object(self.service.adapter, 'generate', return_value=candidates):
            self.service.process(self.repo.claim())
        return ids

    def approve(self, dataset_id):
        case = self.client.get(f'/api/evaluations/datasets/{dataset_id}/cases').json()[0]
        body = {k:v for k,v in case.items() if k not in ('id','dataset_id')}
        body['review_status']='approved'
        response=self.client.patch(f'/api/evaluations/cases/{case["id"]}',json=body)
        self.assertEqual(response.status_code,200,response.text)
        return case,body

    def run_dataset(self, dataset_id, scope='library'):
        response=self.client.post('/api/evaluations/runs',json={'dataset_id':dataset_id,'scope':scope})
        self.assertEqual(response.status_code,202,response.text)
        return response.json()



class EvaluationTests(EvaluationHarness):
    def test_published_job_id_is_claimed_once(self):
        response = self.client.post('/api/evaluations/datasets', json={'document_id': self.doc['id']})
        queued = response.json()
        self.assertEqual(response.status_code, 202, response.text)
        self.assertEqual(self.publish.call_args.args[1], queued['job_id'])
        claimed = self.repo.claim(queued['job_id'])
        self.assertEqual((claimed['status'], claimed['attempts']), ('running', 1))
        self.assertIsNone(self.repo.claim(queued['job_id']))

    def test_broker_failure_is_visible_and_job_can_be_dispatched_again(self):
        self.publish.side_effect = OperationalError('internal Redis connection information')
        response = self.client.post('/api/evaluations/datasets', json={'document_id': self.doc['id']})
        self.assertEqual(response.status_code, 202, response.text)
        queued = response.json()
        failed = self.repo.get(Job, queued['job_id'])
        self.assertEqual(failed['status'], 'failed')
        self.assertNotIn('internal', failed['error'])
        self.assertEqual(self.repo.get(Dataset, queued['dataset_id'])['status'], 'failed')

        self.publish.side_effect = None
        retried = self.client.post(f"/api/evaluations/jobs/{queued['job_id']}/retry")
        self.assertEqual(retried.json()['status'], 'queued')
        self.assertEqual(self.publish.call_args.args[1], queued['job_id'])

    def test_job_overview_keeps_active_jobs_outside_history_limit(self):
        completed = self.generate()
        self.approve(completed['dataset_id'])
        running = self.run_dataset(completed['dataset_id'])
        self.repo.claim(running['job_id'])
        self.repo.update(Job, running['job_id'], created_at='2000-01-01T00:00:00+00:00')
        queued = self.client.post('/api/evaluations/datasets', json={'document_id': self.doc['id']}).json()
        failed = self.client.post('/api/evaluations/datasets', json={'document_id': self.doc['id']}).json()
        self.repo.fail_queued(failed['job_id'], 'Generation failed.')
        self.repo.update(Job, failed['job_id'], finished_at='2030-01-01T00:00:00+00:00')

        response = self.client.get('/api/evaluations/jobs/overview?history_limit=1')
        self.assertEqual(response.status_code, 200, response.text)
        jobs = response.json()
        self.assertEqual([job['id'] for job in jobs], [running['job_id'], queued['job_id'], failed['job_id']])
        self.assertEqual([job['status'] for job in jobs], ['running', 'queued', 'failed'])
        self.assertTrue(all(job['document_id'] == self.doc['id'] and job['document_name'] == self.doc['filename'] for job in jobs))
        self.assertEqual(jobs[-1]['error'], 'Generation failed.')

    def test_deleting_question_excludes_future_runs_and_preserves_queued_snapshot(self):
        dataset_id = self.generate()["dataset_id"]
        case, _ = self.approve(dataset_id)
        run_id = self.run_dataset(dataset_id)["run_id"]
        previous_revision = self.repo.get(Dataset, dataset_id)["revision"]

        case_path = f'/api/evaluations/cases/{case["id"]}'
        response = self.client.delete(case_path)
        self.assertEqual((response.status_code, response.content), (204, b""))
        self.assertEqual(self.client.delete(case_path).status_code, 404)
        self.assertEqual(self.repo.get(Dataset, dataset_id)["revision"], previous_revision + 1)
        self.assertEqual(self.client.get('/api/evaluations/cases').json()["counts"]["approved"], 0)
        self.assertEqual(self.client.post('/api/evaluations/runs', json={"dataset_id": dataset_id}).status_code, 422)

        with patch.object(self.service.adapter, 'score', return_value={}):
            self.service.process(self.repo.claim())
        saved = self.client.get(f'/api/evaluations/runs/{run_id}/results').json()
        self.assertEqual([result["data"]["case"]["question"] for result in saved], [case["question"]])

    def test_deleting_report_protects_active_job_and_cleans_up_results(self):
        dataset_id = self.generate()["dataset_id"]
        self.approve(dataset_id)
        run = self.run_dataset(dataset_id)
        path = f'/api/evaluations/runs/{run["run_id"]}'
        self.assertEqual(self.client.delete(path).status_code, 409)

        job = self.repo.claim()
        # The run and its job complete in separate writes. Protect the report until both are done.
        self.repo.update(Run, run["run_id"], status="completed")
        self.assertEqual(self.client.delete(path).status_code, 409)
        with patch.object(self.service.adapter, 'score', return_value={}):
            self.service.process(job)
        self.assertEqual(len(self.repo.list(Result, {"run_id": run["run_id"]})), 1)

        response = self.client.delete(path)
        self.assertEqual((response.status_code, response.content), (204, b""))
        self.assertEqual(self.client.get(path).status_code, 404)
        self.assertEqual(self.client.get(f'/api/evaluations/jobs/{job["id"]}').status_code, 404)
        self.assertEqual(self.repo.list(Result, {"run_id": run["run_id"]}), [])
        self.assertEqual(len(self.client.get(f'/api/evaluations/datasets/{dataset_id}/cases').json()), 1)

    def test_generate_review_run_and_report_snapshot(self):
        ids=self.generate(); dataset_id=ids['dataset_id']
        dataset=self.client.get(f'/api/evaluations/datasets/{dataset_id}').json()
        self.assertEqual(dataset['status'],'ready')
        self.assertEqual(len(dataset['source']['passages']),1)
        self.assertEqual(self.client.post('/api/evaluations/runs',json={'dataset_id':dataset_id}).status_code,422)
        case,body=self.approve(dataset_id)
        run=self.run_dataset(dataset_id)
        body['reference_answer']='Within 30 days of purchase.'
        self.client.patch(f'/api/evaluations/cases/{case["id"]}',json=body)
        scores={'faithfulness':{'value':1.0,'status':'scored','reason':'Supported'}}
        with patch.object(self.service.adapter,'score',return_value=scores):
            self.service.process(self.repo.claim())
        report=self.client.get(f'/api/evaluations/runs/{run["run_id"]}').json()
        result=self.client.get(f'/api/evaluations/runs/{run["run_id"]}/results').json()[0]
        self.assertEqual(report['status'],'completed')
        self.assertEqual(report['summary']['metrics']['faithfulness']['mean'],1)
        self.assertEqual(result['data']['case']['reference_answer'],'30 days.')
        self.assertEqual(result['data']['execution']['answer'],'30 days. [1]')
        self.assertEqual(len(result['data']['execution']['retrieved_contexts']),1)
        self.assertEqual(result['data']['execution']['usage']['total_tokens'],60)
        self.assertEqual(self.client.get('/api/sessions').json(),[])
        from app.repositories.evaluation_repository import EvaluationRepository
        self.assertEqual(EvaluationRepository(self.repo.engine).get(Run,run['run_id'])['summary'],report['summary'])

    def test_document_scope_excludes_other_documents(self):
        self.upload('other.md',b'Another document with unrelated information.')
        ids=self.generate(); self.approve(ids['dataset_id']); run=self.run_dataset(ids['dataset_id'],'document')
        with patch.object(self.service.adapter,'score',return_value={}):
            self.service.process(self.repo.claim())
        result=self.client.get(f'/api/evaluations/runs/{run["run_id"]}/results').json()[0]
        self.assertEqual({p['document_id'] for p in result['data']['execution']['retrieved_contexts']},{self.doc['id']})

    def test_evidence_and_settings_validation(self):
        ids=self.generate(); case,body=self.approve(ids['dataset_id'])
        body['evidence'][0]['text']='An invented refund policy.'
        self.assertEqual(self.client.patch(f'/api/evaluations/cases/{case["id"]}',json=body).status_code,422)
        config=self.client.get('/api/evaluations/settings').json(); config['question_count']=51
        self.assertEqual(self.client.patch('/api/evaluations/settings',json=config).status_code,422)
        self.assertEqual(self.client.post('/api/evaluations/datasets',json={'document_id':'missing'}).status_code,404)
        self.assertEqual(self.client.get('/api/evaluations/runs/missing/results').status_code,404)

    def test_judge_error_is_not_a_zero_score(self):
        ids=self.generate();self.approve(ids['dataset_id']);run=self.run_dataset(ids['dataset_id'])
        with patch.object(self.service.adapter,'score',return_value={'faithfulness':{'value':None,'status':'error','reason':'Timeout'}}):
            self.service.process(self.repo.claim())
        report=self.client.get(f'/api/evaluations/runs/{run["run_id"]}').json()
        self.assertEqual(report['status'],'completed_with_errors')
        self.assertIsNone(report['summary']['metrics']['faithfulness']['mean'])
        self.assertEqual(report['summary']['metrics']['faithfulness']['errors'],1)

    def test_generation_failure_retry_and_restart_recovery(self):
        ids=self.client.post('/api/evaluations/datasets',json={'document_id':self.doc['id']}).json()
        with patch.object(self.service.adapter,'generate',side_effect=RuntimeError('private provider response')):
            self.service.process(self.repo.claim())
        job=self.client.get(f'/api/evaluations/jobs/{ids["job_id"]}').json()
        self.assertEqual(job['status'],'failed');self.assertNotIn('private',job['error'])
        self.assertEqual(self.client.post(f'/api/evaluations/jobs/{job["id"]}/retry').status_code,202)
        self.repo.claim();self.repo.recover()
        self.assertEqual(self.repo.get(Job,job['id'])['status'],'failed')
        self.assertEqual(self.repo.get(Job,job['id'])['attempts'],2)

    def test_upload_is_queued_while_evaluation_holds_corpus(self):
        acquired, release=Event(), Event()
        def hold():
            with self.service.rag.vectors.corpus_lock:
                acquired.set();release.wait(5)
        thread=Thread(target=hold);thread.start();acquired.wait(5)
        try:
            response = self.upload('new.txt', execute=False)
            self.assertEqual(response.status_code, 202)
            job = self.app.state.jobs_controller.ingestion.repository.get(response.json()['job_id'])
            self.assertEqual(job['status'], 'queued')
        finally:
            release.set();thread.join()

    def test_run_freezes_model_and_records_fallback(self):
        ids=self.generate();self.approve(ids['dataset_id'])
        self.client.patch('/api/settings',json={'chat_model':'test/missing-model'})
        run=self.run_dataset(ids['dataset_id'])
        self.client.patch('/api/settings',json={'chat_model':'test/different-model'})
        with patch.object(self.service.adapter,'score',return_value={}):
            self.service.process(self.repo.claim())
        result=self.client.get(f'/api/evaluations/runs/{run["run_id"]}/results').json()[0]['data']['execution']
        self.assertEqual(result['requested_model'],'test/missing-model')
        self.assertTrue(result['fallback']);self.assertEqual(result['model'],self.settings.chat_model)

    def test_behavior_cases_do_not_use_document_metrics(self):
        config=self.client.get('/api/evaluations/settings').json()
        scores=RagasService(self.settings).score({'kind':'greeting'}, {'kind':'conversation','citations':[]},config)
        self.assertEqual(scores['expected_behavior']['value'],1)
        self.assertIsNone(scores['faithfulness']['value'])

    def test_interrupted_run_resumes_without_repeating_completed_questions(self):
        ids=self.generate(); case,body=self.approve(ids['dataset_id'])
        body['question']='How long is the return window?'
        self.client.post(f'/api/evaluations/datasets/{ids["dataset_id"]}/cases', json=body)
        run=self.run_dataset(ids['dataset_id'])
        def score_and_interrupt(*args, **kwargs):
            self.service.stop_event.set()
            return {'faithfulness':{'value':1.0,'status':'scored','reason':None}}
        with patch.object(self.service.adapter,'score',side_effect=score_and_interrupt):
            self.service.process(self.repo.claim())
        self.assertEqual(self.repo.get(Job,run['job_id'])['status'],'failed')
        self.assertEqual(len(self.client.get(f'/api/evaluations/runs/{run["run_id"]}/results').json()),1)
        self.service.stop_event.clear()
        self.client.post(f'/api/evaluations/jobs/{run["job_id"]}/retry')
        with patch.object(self.service.adapter,'score',return_value={}) as score:
            self.service.process(self.repo.claim())
            self.assertEqual(score.call_count,1)
        self.assertEqual(len(self.client.get(f'/api/evaluations/runs/{run["run_id"]}/results').json()),2)
        self.assertEqual(self.repo.get(Run,run['run_id'])['status'],'completed')

    def test_retry_refuses_changed_index(self):
        ids=self.generate();self.approve(ids['dataset_id']);run=self.run_dataset(ids['dataset_id'])
        self.service.stop_event.set()
        self.service.process(self.repo.claim())
        self.service.stop_event.clear()
        self.upload()
        self.client.post(f'/api/evaluations/jobs/{run["job_id"]}/retry')
        with patch.object(self.service.adapter,'score') as score:
            self.service.process(self.repo.claim())
            score.assert_not_called()
        self.assertIn('Index changed',self.repo.get(Job,run['job_id'])['error'])


def provider_error(status):
    request = httpx.Request("POST", "https://provider.test/chat/completions")
    return APIStatusError("secret provider text", response=httpx.Response(status, request=request), body=None)


class ErrorMessageTests(unittest.TestCase):
    def test_a_wrapped_provider_error_is_described_by_its_cause(self):
        from app.core.errors import is_provider_outage, safe_error_message
        try:
            try:
                raise provider_error(429)
            except APIStatusError as inner:
                raise RuntimeError('library wrapper with private text') from inner
        except RuntimeError as wrapped:
            self.assertIn('rate limited', safe_error_message(wrapped))
            self.assertNotIn('private', safe_error_message(wrapped))
            self.assertFalse(is_provider_outage(wrapped))

    def test_an_unknown_error_gets_a_generic_message_without_its_text(self):
        from app.core.errors import safe_error_message
        message = safe_error_message(ValueError('private text'))
        self.assertIn('ValueError', message)
        self.assertNotIn('private', message)


class EvaluationReviewTests(EvaluationHarness):
    """Bugs found while reviewing the first evaluation release. Each test failed before its fix."""

    def add_case(self, dataset_id, question, **changes):
        body = dict(question=question, reference_answer='An answer.', evidence=[], kind='greeting', review_status='pending')
        body.update(changes)
        response = self.client.post(f'/api/evaluations/datasets/{dataset_id}/cases', json=body)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_cases_and_results_keep_the_order_questions_were_added(self):
        ids = self.generate(); dataset_id = ids['dataset_id']
        questions = [f'Question {n}' for n in range(8)]
        for question in questions:
            self.add_case(dataset_id, question, review_status='approved')
        listed = [c['question'] for c in self.client.get(f'/api/evaluations/datasets/{dataset_id}/cases').json()]
        self.assertEqual(listed, ['How long?'] + questions)
        run = self.run_dataset(dataset_id)
        with patch.object(self.service.adapter, 'score', return_value={}):
            self.service.process(self.repo.claim())
        report = [r['data']['case']['question'] for r in self.client.get(f'/api/evaluations/runs/{run["run_id"]}/results').json()]
        self.assertEqual(report, questions)

    def test_saving_an_unchanged_case_does_not_create_a_new_revision(self):
        ids = self.generate(); dataset_id = ids['dataset_id']
        case = self.client.get(f'/api/evaluations/datasets/{dataset_id}/cases').json()[0]
        body = {k: v for k, v in case.items() if k not in ('id', 'dataset_id')}
        before = self.client.get(f'/api/evaluations/datasets/{dataset_id}').json()['revision']
        self.assertEqual(self.client.patch(f'/api/evaluations/cases/{case["id"]}', json=body).status_code, 200)
        self.assertEqual(self.client.get(f'/api/evaluations/datasets/{dataset_id}').json()['revision'], before)
        body['reference_answer'] = 'A better answer.'
        self.client.patch(f'/api/evaluations/cases/{case["id"]}', json=body)
        self.assertEqual(self.client.get(f'/api/evaluations/datasets/{dataset_id}').json()['revision'], before + 1)

    def test_runs_share_a_fingerprint_while_the_approved_questions_are_unchanged(self):
        ids = self.generate(); dataset_id = ids['dataset_id']
        self.approve(dataset_id)
        first = self.run_dataset(dataset_id)
        extra = self.add_case(dataset_id, 'Hello')                       # a pending case is not part of any run
        second = self.run_dataset(dataset_id)
        body = {k: v for k, v in extra.items() if k not in ('id', 'dataset_id')}
        body['review_status'] = 'rejected'
        self.client.patch(f'/api/evaluations/cases/{extra["id"]}', json=body)
        third = self.run_dataset(dataset_id)
        prints = [self.repo.get(Run, r['run_id'])['config']['dataset_fingerprint'] for r in (first, second, third)]
        self.assertEqual(len(set(prints)), 1)
        revisions = [self.repo.get(Run, r['run_id'])['revision'] for r in (first, second, third)]
        self.assertGreater(revisions[2], revisions[0])                   # revisions moved, the questions run did not
        body['review_status'] = 'approved'
        self.client.patch(f'/api/evaluations/cases/{extra["id"]}', json=body)
        fourth = self.run_dataset(dataset_id)
        self.assertNotEqual(self.repo.get(Run, fourth['run_id'])['config']['dataset_fingerprint'], prints[0])

    def test_generation_does_not_block_uploads_while_the_model_works(self):
        ids = self.client.post('/api/evaluations/datasets', json={'document_id': self.doc['id'], 'question_count': 1}).json()
        outcome = {}
        candidates = [dict(question='How long?', reference_answer='30 days.',
                           evidence=[dict(text='Returns are accepted within 30 days.', page=None, chunk=1)], kind='answer', review_status='pending')]
        def generate_while_uploading(*args, **kwargs):
            thread = Thread(target=lambda: outcome.update(status=self.upload('during.md', b'Uploaded during generation.').status_code))
            thread.start(); thread.join(10)
            return candidates
        with patch.object(self.service.adapter, 'generate', side_effect=generate_while_uploading):
            self.service.process(self.repo.claim())
        self.assertEqual(outcome.get('status'), 202)
        self.assertEqual(self.repo.get(Dataset, ids['dataset_id'])['status'], 'ready')

    def test_report_records_the_real_ragas_version(self):
        ids = self.generate(); self.approve(ids['dataset_id'])
        run = self.run_dataset(ids['dataset_id'])
        self.assertEqual(self.repo.get(Run, run['run_id'])['config']['ragas_version'], version('ragas'))

    def test_provider_outage_fails_the_job_instead_of_filling_the_report_with_errors(self):
        ids = self.generate(); self.approve(ids['dataset_id']); run = self.run_dataset(ids['dataset_id'])
        with patch.object(self.service.rag, 'evaluate', side_effect=provider_error(402)):
            self.service.process(self.repo.claim())
        job = self.repo.get(Job, run['job_id'])
        self.assertEqual(job['status'], 'failed')
        self.assertIn('credits', job['error'])
        self.assertNotIn('secret', job['error'])
        self.assertEqual(self.client.get(f'/api/evaluations/runs/{run["run_id"]}/results').json(), [])
        self.client.post(f'/api/evaluations/jobs/{run["job_id"]}/retry')
        with patch.object(self.service.adapter, 'score', return_value={}):
            self.service.process(self.repo.claim())
        self.assertEqual(self.repo.get(Run, run['run_id'])['status'], 'completed')

    def test_one_bad_question_is_recorded_with_a_readable_reason(self):
        ids = self.generate(); self.approve(ids['dataset_id']); run = self.run_dataset(ids['dataset_id'])
        with patch.object(self.service.rag, 'evaluate', side_effect=provider_error(429)):
            self.service.process(self.repo.claim())
        result = self.client.get(f'/api/evaluations/runs/{run["run_id"]}/results').json()[0]
        self.assertEqual(result['status'], 'error')
        self.assertIn('rate limited', result['data']['error'])
        self.assertNotIn('secret', result['data']['error'])

    def test_judge_errors_carry_a_machine_readable_type(self):
        class Boom(Exception):
            pass

        class BrokenMetric:
            def __init__(self, **kwargs):
                pass

            async def ascore(self, **kwargs):
                raise Boom('private text')

        config = self.client.get('/api/evaluations/settings').json(); config['metrics'] = ['faithfulness']
        execution = {'kind': 'answer', 'answer': 'A', 'citations': [], 'retrieved_contexts': [{'text': 'T'}]}
        names = ['ContextPrecision', 'ContextRecall', 'Faithfulness', 'FactualCorrectness']
        patches = [patch(f'ragas.metrics.collections.{name}', BrokenMetric) for name in names]
        patches.append(patch('ragas.llms.llm_factory', return_value=SimpleNamespace(client=SimpleNamespace(on=lambda *args: None))))
        for item in patches:
            item.start(); self.addCleanup(item.stop)
        scores = RagasService(self.settings).score({'kind': 'answer', 'question': 'Q', 'reference_answer': 'R'}, execution, config)
        self.assertEqual(scores['faithfulness']['status'], 'error')
        self.assertEqual(scores['faithfulness']['error_type'], 'Boom')
        self.assertNotIn('private', scores['faithfulness']['reason'])

    def test_generation_failures_inside_ragas_become_an_actionable_message(self):
        class BrokenGenerator:
            def __init__(self, **kwargs):
                pass

            def generate_with_chunks(self, *args, **kwargs):
                raise RuntimeError('private model reply')

        config = self.client.get('/api/evaluations/settings').json()
        with patch('ragas.testset.TestsetGenerator', BrokenGenerator):
            with self.assertRaises(ServiceError) as caught:
                RagasService(self.settings).generate([{'text': 'T', 'chunk': 1}], config)
        self.assertIn('generator model', caught.exception.detail)
        self.assertNotIn('private', caught.exception.detail)
        # A provider error keeps its own message instead of being replaced.
        class RateLimited(BrokenGenerator):
            def generate_with_chunks(self, *args, **kwargs):
                raise provider_error(429)
        with patch('ragas.testset.TestsetGenerator', RateLimited):
            with self.assertRaises(APIStatusError):
                RagasService(self.settings).generate([{'text': 'T', 'chunk': 1}], config)

    def test_index_info_reports_the_real_chunk_settings_not_the_saved_ones(self):
        self.client.patch('/api/settings', json={'chunk_size': 400, 'chunk_overlap': 50})
        info = self.client.get(f'/api/evaluations/index?document_id={self.doc["id"]}').json()
        self.assertEqual(info['chunks'], 1)
        self.assertEqual(info['chunk_settings'], [{'chunk_size': 1000, 'chunk_overlap': 150, 'chunks': 1}])
        self.assertFalse(info['legacy'])
        self.assertEqual(self.client.get('/api/evaluations/index?document_id=missing').status_code, 404)

    def test_restart_recovery_ignores_jobs_whose_target_is_gone(self):
        self.repo.update(Job, self.generate()['job_id'], status='running', error=None)
        with self.repo.write() as session:
            session.add(Job(id='orphan', kind='evaluate', target_id='gone', status='running', completed=0, total=1, attempts=1, created_at='now'))
        self.repo.recover()
        self.assertEqual(self.repo.get(Job, 'orphan')['status'], 'failed')


class QuestionTableTests(EvaluationHarness):
    """The Questions page lists every question with its document, can add one by hand, and runs by document."""

    def other_document(self):
        self.upload('other.md', b'The warranty lasts for two years.')
        return next(d for d in self.client.get('/api/documents').json() if d['filename'] == 'other.md')

    def approve_all(self, dataset_id):
        for case in self.client.get(f'/api/evaluations/datasets/{dataset_id}/cases').json():
            body = {k: v for k, v in case.items() if k not in ('id', 'dataset_id')}
            body['review_status'] = 'approved'
            self.assertEqual(self.client.patch(f'/api/evaluations/cases/{case["id"]}', json=body).status_code, 200)

    def test_the_question_list_spans_datasets_and_names_each_document(self):
        first = self.generate()['dataset_id']
        other = self.other_document()
        second = self.client.post('/api/evaluations/datasets', json={'document_id': other['id'], 'question_count': 1}).json()
        candidate = [dict(question='How long is the warranty?', reference_answer='Two years.',
                          evidence=[dict(text='The warranty lasts for two years.', page=None, chunk=1)], kind='answer', review_status='pending')]
        with patch.object(self.service.adapter, 'generate', return_value=candidate):
            self.service.process(self.repo.claim())
        self.approve_all(first)
        everything = self.client.get('/api/evaluations/cases').json()
        self.assertEqual(everything['total'], 2)
        self.assertEqual({q['document_name'] for q in everything['items']}, {'policy.md', 'other.md'})
        self.assertEqual(everything['counts'], {'pending': 1, 'approved': 1, 'rejected': 0})
        self.assertEqual({d['document_name']: (d['total'], d['approved']) for d in everything['documents']}, {'policy.md': (1, 1), 'other.md': (1, 0)})
        one = self.client.get(f'/api/evaluations/cases?document_id={other["id"]}').json()
        self.assertEqual([q['question'] for q in one['items']], ['How long is the warranty?'])
        self.assertEqual(one['counts']['approved'], 0)
        self.assertEqual(len(one['documents']), 2)                       # the document filter list is never narrowed
        self.assertEqual(self.client.get('/api/evaluations/cases?review_status=approved').json()['total'], 1)
        self.assertEqual(self.client.get('/api/evaluations/cases?q=WARRANTY').json()['total'], 1)
        self.assertEqual(self.client.get('/api/evaluations/cases?q=100%25').json()['total'], 0)   # a % is text, not a wildcard
        paged = self.client.get('/api/evaluations/cases?limit=1&offset=1').json()
        self.assertEqual((paged['total'], len(paged['items'])), (2, 1))
        self.assertEqual(self.client.get('/api/evaluations/cases?review_status=bogus').status_code, 422)
        self.assertNotIn('position', everything['items'][0])
        self.assertTrue(second['dataset_id'])

    def test_a_manual_question_needs_no_generated_set(self):
        passages = self.client.get(f'/api/evaluations/passages?document_id={self.doc["id"]}').json()
        self.assertEqual(passages[0]['text'], 'Returns are accepted within 30 days.')
        body = dict(document_id=self.doc['id'], question='Can I return an item?', reference_answer='Yes, within 30 days.',
                    evidence=[dict(text='Returns are accepted within 30 days.', page=None, chunk=1)], kind='answer', review_status='approved')
        created = self.client.post('/api/evaluations/cases', json=body)
        self.assertEqual(created.status_code, 201, created.text)
        datasets = self.client.get('/api/evaluations/datasets').json()
        self.assertEqual(len(datasets), 1)
        self.assertEqual(datasets[0]['status'], 'ready')
        self.assertEqual(self.client.get('/api/evaluations/cases').json()['items'][0]['document_name'], 'policy.md')
        # A second manual question joins the same set instead of creating another.
        self.client.post('/api/evaluations/cases', json={**body, 'question': 'Another?', 'review_status': 'pending'})
        self.assertEqual(len(self.client.get('/api/evaluations/datasets').json()), 1)
        self.assertEqual(self.client.get('/api/evaluations/cases').json()['total'], 2)

    def test_a_manual_question_is_held_to_the_same_evidence_rule(self):
        body = dict(document_id=self.doc['id'], question='Q?', reference_answer='A.', evidence=[dict(text='Invented policy.', page=None, chunk=None)], kind='answer', review_status='approved')
        self.assertEqual(self.client.post('/api/evaluations/cases', json=body).status_code, 422)
        self.assertEqual(self.client.post('/api/evaluations/cases', json={**body, 'review_status': 'pending'}).status_code, 201)
        self.assertEqual(self.client.post('/api/evaluations/cases', json={**body, 'document_id': 'missing'}).status_code, 404)
        self.assertEqual(self.client.get('/api/evaluations/passages?document_id=missing').status_code, 404)

    def test_a_run_can_cover_a_whole_document_across_its_question_sets(self):
        first = self.generate()['dataset_id']; self.approve_all(first)
        second = self.generate()['dataset_id']
        body = dict(document_id=self.doc['id'], question='A manual one?', reference_answer='Behavior.', evidence=[], kind='greeting', review_status='approved')
        self.client.post('/api/evaluations/cases', json=body)             # joins the newest set
        run = self.client.post('/api/evaluations/runs', json={'document_id': self.doc['id'], 'scope': 'document'})
        self.assertEqual(run.status_code, 202, run.text)
        saved = self.repo.get(Run, run.json()['run_id'])
        self.assertEqual([c['question'] for c in saved['cases']], ['How long?', 'A manual one?'])
        self.assertEqual(saved['scope'], 'document')
        self.assertIn(saved['dataset_id'], (first, second))
        self.assertTrue(saved['config']['dataset_fingerprint'])
        job = self.repo.get(Job, run.json()['job_id'])
        self.assertEqual(job['total'], 2)

    def test_a_run_needs_exactly_one_target_and_something_approved(self):
        self.generate()
        self.assertEqual(self.client.post('/api/evaluations/runs', json={'scope': 'library'}).status_code, 422)
        self.assertEqual(self.client.post('/api/evaluations/runs', json={'dataset_id': 'x', 'document_id': 'y'}).status_code, 422)
        self.assertEqual(self.client.post('/api/evaluations/runs', json={'document_id': self.doc['id']}).status_code, 422)   # nothing approved yet
        self.assertEqual(self.client.post('/api/evaluations/runs', json={'document_id': 'missing'}).status_code, 404)

    def test_the_generator_model_can_be_chosen_for_one_generation(self):
        saved = self.client.get('/api/evaluations/settings').json()['generator_model']
        ids = self.client.post('/api/evaluations/datasets', json={'document_id': self.doc['id'], 'generator_model': 'acme/writer'}).json()
        self.assertEqual(self.repo.get(Dataset, ids['dataset_id'])['config']['generator_model'], 'acme/writer')
        self.assertEqual(self.client.get('/api/evaluations/settings').json()['generator_model'], saved)
        self.assertEqual(self.client.post('/api/evaluations/datasets', json={'document_id': self.doc['id'], 'generator_model': 'nospace'}).status_code, 422)
