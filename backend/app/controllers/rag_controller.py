from pathlib import Path

from fastapi import UploadFile

from app.core.config import Settings
from app.schemas.rag import UploadAccepted
from app.services.ingestion_jobs_service import IngestionJobsService
from app.services.ingestion_service import IngestionService


class RagController:
    def __init__(self, ingestion: IngestionService, jobs: IngestionJobsService, settings: Settings):
        self.ingestion = ingestion
        self.jobs = jobs
        self.settings = settings

    def ingest(self, org_id: str, file: UploadFile) -> UploadAccepted:
        filename = Path((file.filename or "").replace("\\", "/")).name
        content = file.file.read(self.settings.max_file_size + 1)
        return self.jobs.upload(org_id, filename, content)

    def list_documents(self, org_id: str):
        return self.ingestion.records.list_documents(org_id)

    def delete_document(self, org_id: str, document_id: str) -> None:
        self.ingestion.delete_document(org_id, document_id)

    def list_attempts(self, org_id: str, document_id: str):
        return self.ingestion.records.list_attempts(org_id, document_id)
