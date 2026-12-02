class EvaluationController:
    """Shapes evaluation responses. All data access goes through the service."""

    def __init__(self, service):
        self.service = service

    def create_dataset(self, body):
        return self.service.create_dataset(body)

    def datasets(self, document_id, limit, offset):
        # The saved document text can be large: lists leave it out, the dataset's own page includes it.
        rows = self.service.datasets(document_id, limit, offset)
        return [{**r, "source": {k: v for k, v in r["source"].items() if k != "passages"}} for r in rows]

    def dataset(self, dataset_id):
        return self.service.dataset(dataset_id)

    def cases(self, dataset_id, limit, offset):
        return self.service.cases(dataset_id, limit, offset)

    def questions(self, document_id, review_status, kind, search, limit, offset):
        return self.service.questions(document_id, review_status, kind, search, limit, offset)

    def passages(self, document_id):
        return self.service.new_question_passages(document_id)

    def add_question(self, body):
        return self.service.add_question(body)

    def add_case(self, dataset_id, body):
        return self.service.edit_case(dataset_id, body)

    def edit(self, case_id, body):
        return self.service.edit_case(self.service.dataset_of_case(case_id), body, case_id)

    def delete_case(self, case_id):
        self.service.delete_case(case_id)

    def create_run(self, body):
        return self.service.create_run(body)

    def runs(self, document_id, limit, offset):
        rows = self.service.runs(document_id, limit, offset)
        return [{k: v for k, v in r.items() if k not in ("cases", "corpus")} for r in rows]

    def run(self, run_id):
        return self.service.run(run_id)

    def delete_run(self, run_id):
        self.service.delete_run(run_id)

    def results(self, run_id, limit, offset):
        return self.service.results(run_id, limit, offset)

    def jobs(self, limit, offset):
        return self.service.jobs(limit, offset)

    def job_overview(self, history_limit):
        return self.service.job_overview(history_limit)

    def job(self, job_id):
        return self.service.job(job_id)

    def retry(self, job_id):
        return self.service.retry(job_id)

    def index_info(self, document_id):
        return self.service.index_info(document_id)

    def settings(self):
        return self.service.settings_values()

    def update_settings(self, body):
        return self.service.save_settings(body)
