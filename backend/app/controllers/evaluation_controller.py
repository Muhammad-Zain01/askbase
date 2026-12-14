from app.services.evaluation_service import EvaluationService


class EvaluationController:
    """Shapes evaluation responses. All data access goes through the service."""

    def __init__(self, service: EvaluationService):
        self.service = service

    def create_dataset(self, org_id, body):
        return self.service.create_dataset(org_id, body)

    @staticmethod
    def dataset_response(dataset, *, detail=False):
        fields = {"filename", "content_hash", "generation_usage", "generation_latency_ms"}
        if detail:
            fields.add("passages")
        return {**dataset, "source": {k: v for k, v in dataset["source"].items() if k in fields}}

    def datasets(self, org_id, document_id, limit, offset):
        # The saved document text can be large: lists leave it out, the dataset's own page includes it.
        rows = self.service.datasets(org_id, document_id, limit, offset)
        return [self.dataset_response(r) for r in rows]

    def dataset(self, org_id, dataset_id):
        return self.dataset_response(self.service.dataset(org_id, dataset_id), detail=True)

    def cases(self, org_id, dataset_id, limit, offset):
        return self.service.cases(org_id, dataset_id, limit, offset)

    def questions(self, org_id, document_id, review_status, kind, search, limit, offset):
        return self.service.questions(org_id, document_id, review_status, kind, search, limit, offset)

    def passages(self, org_id, document_id):
        return self.service.new_question_passages(org_id, document_id)

    def add_question(self, org_id, body):
        return self.service.add_question(org_id, body)

    def add_case(self, org_id, dataset_id, body):
        return self.service.edit_case(org_id, dataset_id, body)

    def edit(self, org_id, case_id, body):
        return self.service.edit_case(org_id, self.service.dataset_of_case(org_id, case_id), body, case_id)

    def delete_case(self, org_id, case_id):
        self.service.delete_case(org_id, case_id)

    def create_run(self, org_id, body):
        return self.service.create_run(org_id, body)

    def runs(self, org_id, document_id, limit, offset):
        rows = self.service.runs(org_id, document_id, limit, offset)
        return [{k: v for k, v in r.items() if k not in ("cases", "corpus")} for r in rows]

    def run(self, org_id, run_id):
        return self.service.run(org_id, run_id)

    def delete_run(self, org_id, run_id):
        self.service.delete_run(org_id, run_id)

    def results(self, org_id, run_id, limit, offset):
        return self.service.results(org_id, run_id, limit, offset)

    def jobs(self, org_id, limit, offset):
        return self.service.jobs(org_id, limit, offset)

    def job_overview(self, org_id, history_limit):
        return self.service.job_overview(org_id, history_limit)

    def job(self, org_id, job_id):
        return self.service.job(org_id, job_id)

    def index_info(self, org_id, document_id):
        return self.service.index_info(org_id, document_id)

    def settings(self, org_id):
        return self.service.settings_values(org_id)

    def update_settings(self, org_id, body):
        return self.service.save_settings(org_id, body)
