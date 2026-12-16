import hashlib
import logging
import os
from pathlib import Path
from uuid import NAMESPACE_URL, uuid4, uuid5

from openai import APIError
from qdrant_client.http.exceptions import ResponseHandlingException, UnexpectedResponse

from app.core.config import EMBEDDING_MODELS, Settings
from app.core.errors import ServiceError
from app.core.process_lock import OrgLocks
from app.repositories.document_repository import DocumentRepository

from app.repositories.vector_repository import VectorRepository
from app.services.document_service import SUPPORTED_EXTENSIONS, UNSUPPORTED_FILE, DocumentService
from app.services.model_service import ModelService
from app.services.settings_service import SettingsService

logger = logging.getLogger("uvicorn.error")


class IngestionService:
    def __init__(
        self, documents: DocumentService, models: ModelService, vectors: VectorRepository,
        records: DocumentRepository, settings: Settings, settings_service: SettingsService,
    ):
        self.documents = documents
        self.models = models
        self.vectors = vectors
        self.records = records
        self.settings = settings
        self.settings_service = settings_service
        self.upload_dir = settings.data_dir / "uploads"
        self.upload_dir.mkdir(parents=True, exist_ok=True)
        self.mutations = OrgLocks(settings.data_dir / "locks", "ingestion-mutations")

    def upload_metadata(self, org_id: str, filename: str, content: bytes):
        if len(content) > self.settings.max_file_size:
            raise ServiceError(413, "Upload a file of 2 MiB or less.")
        suffix = Path(filename).suffix.lower()
        if suffix not in SUPPORTED_EXTENSIONS:
            raise ServiceError(415, UNSUPPORTED_FILE)
        self.require_provider(org_id)
        fingerprint = hashlib.sha256(content).hexdigest()
        document_id = str(uuid5(NAMESPACE_URL, f"{org_id}:{fingerprint}:{filename}"))
        return document_id, fingerprint, f"uploads/{document_id}{suffix}"

    def require_provider(self, org_id: str) -> None:
        self.models.require_provider(org_id, self.settings_service.draft_pipeline(org_id).provider)

    def save_upload(self, relative_path: str, content: bytes):
        temporary_path = self.upload_dir / f"{uuid4()}.tmp"
        try:
            temporary_path.write_bytes(content)
            os.replace(temporary_path, self.settings.data_dir / relative_path)
        finally:
            temporary_path.unlink(missing_ok=True)

    def delete_document(self, org_id: str, document_id: str, *, website_owned: bool = False) -> None:
        with self.mutations(org_id):
            self._delete_document(org_id, document_id, website_owned)

    def _delete_document(self, org_id: str, document_id: str, website_owned: bool) -> None:
        corpus_lock = self.vectors.corpus_lock(org_id)
        if not corpus_lock.acquire(blocking=False):
            raise ServiceError(409, "The index is busy. Try deleting again when indexing or evaluation finishes.")
        try:
            document = self.records.get(org_id, document_id)
            if document.get("source_id") and not website_owned:
                raise ServiceError(409, "Delete this page from its website source.")
            if document["status"] == "processing" or self.records.has_active_upload(org_id, document_id):
                raise ServiceError(409, "Wait for the document to finish indexing before deleting it.")
            stored_file = self.settings.data_dir / document["storage_path"]
            if stored_file.parent.resolve() != self.upload_dir.resolve():
                raise ServiceError(409, "The document's saved file is outside the uploads folder.")

            # Keep the original and database record if Qdrant is unavailable. Both cleanup steps can be retried.
            self.vectors.delete_document(org_id, document_id)
            try:
                stored_file.unlink(missing_ok=True)
            except OSError as exc:
                logger.warning("Could not delete the saved file for document %s (%s)", document_id, type(exc).__name__)
                error = "Passages were removed, but the saved file could not be deleted. Try deleting again."
                self.records.record_incomplete_deletion(org_id, document_id, error)
                raise ServiceError(500, error) from exc
            self.records.delete(org_id, document_id)
        finally:
            corpus_lock.release()

    def website_file(self, page_id: str) -> Path:
        return self.upload_dir / f"{page_id}.md"

    def index_upload(self, org_id, document_id, progress):
        document = self.records.get(org_id, document_id)
        return self.index(org_id, document, progress)

    def reindex(self, org_id, document_id, pipeline, page=None):
        """Indexes a stored document again, from its saved file, with the organization's current settings."""
        return self.index(org_id, self.records.get(org_id, document_id), lambda *_: None, page=page, pipeline=pipeline)

    def index_website_page(self, org_id, page, content, progress):
        """Index a saved Markdown snapshot without fetching it again."""
        filename = self.website_file(page["id"]).name
        document = {"id": page["id"], "filename": filename,
                    "content_hash": hashlib.sha256(content).hexdigest(),
                    "storage_path": f"uploads/{filename}", "size_bytes": len(content)}
        return self.index(org_id, document, progress, content=content, page=page)

    def index(self, org_id, document, progress, *, content=None, page=None, pipeline=None):
        document_id = document["id"]
        filename = document["filename"]
        fingerprint = document["content_hash"]
        pipeline = pipeline if pipeline is not None else self.settings_service.draft_pipeline(org_id)
        attempt_id = self.records.begin(org_id, document_id, filename, fingerprint,
                                        document["storage_path"], document["size_bytes"])
        try:
            progress("extracting", 0)
            if content is None:
                content = (self.settings.data_dir / document["storage_path"]).read_bytes()
            passages = self.documents.process(filename, content, pipeline.chunk_size, pipeline.chunk_overlap)
            for passage in passages:
                passage.document_id = document_id
                passage.index_version = attempt_id
                if page:
                    passage.source_id = page["source_id"]
                    passage.source_url = page["resolved_url"] or page["url"]
                    passage.source_title = page["title"]
            progress("embedding", 1)
            embeddings = self.models.embed(org_id, [passage.text for passage in passages], pipeline.embedding_model, pipeline.provider)
            progress("indexing", 2)
            with self.vectors.corpus_lock(org_id):
                self.vectors.store(org_id, EMBEDDING_MODELS[pipeline.embedding_model], fingerprint, passages, embeddings,
                                   hybrid=pipeline.search_mode == "hybrid")
                self.records.finish(org_id, document_id, attempt_id, chunks=len(passages))
        except Exception as exc:
            error = self.index_error(exc)
            self.records.finish(org_id, document_id, attempt_id, error=error)
            if isinstance(exc, ServiceError):
                raise
            raise ServiceError(502, error) from exc
        return len(passages)

    @staticmethod
    def index_error(exc):
        if isinstance(exc, ServiceError):
            return exc.detail
        if isinstance(exc, APIError):
            return f"Model request failed ({type(exc).__name__}, status={getattr(exc, 'status_code', None)})."
        if isinstance(exc, (ResponseHandlingException, UnexpectedResponse)):
            return "Qdrant indexing failed."
        if isinstance(exc, FileNotFoundError):
            return "The saved upload is missing. Upload the file again."
        return f"Ingestion failed ({type(exc).__name__})."
