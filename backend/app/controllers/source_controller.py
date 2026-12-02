class SourceController:
    def __init__(self, service, jobs):
        self.service = service
        self.jobs = jobs

    def list(self):
        return self.service.list()

    def detail(self, source_id):
        return self.service.detail(source_id)

    def page_content(self, source_id: str, page_id: str) -> dict[str, str | None]:
        return {"markdown": self.service.page_content(source_id, page_id)}

    def add(self, body):
        return self.jobs.add_websites(body)

    def start_discovery(self, body):
        return self.jobs.start_discovery(body)

    def discovery(self, discovery_id):
        return self.jobs.discovery(discovery_id)

    def retry(self, source_id):
        self.jobs.retry_website(source_id)

    def delete(self, source_id, page_id=None):
        self.service.delete(source_id, page_id)
