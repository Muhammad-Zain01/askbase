from pathlib import Path

from fastapi import UploadFile

from app.core.config import Settings
from app.schemas.rag import UploadAccepted
from app.services.ingestion_service import IngestionService


class RagController:
    def __init__(self, ingestion: IngestionService, jobs, settings: Settings):
        self.ingestion = ingestion
        self.jobs = jobs
        self.settings = settings

    def ingest(self, file: UploadFile) -> UploadAccepted:
        filename = Path((file.filename or "").replace("\\", "/")).name
        content = file.file.read(self.settings.max_file_size + 1)
        return self.jobs.upload(filename, content)

    def list_documents(self):
        return self.ingestion.records.list_documents()

    def delete_document(self, document_id: str) -> None:
        self.ingestion.delete_document(document_id)

    def list_attempts(self, document_id: str):
        return self.ingestion.records.list_attempts(document_id)
