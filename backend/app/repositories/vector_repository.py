"""The one place that talks to Qdrant.

Collection names are derived here and nowhere else. Every method takes the organization first, so no caller can
reach a collection that is not its own. Snapshot collections have no write methods: they are created whole by
`publish_snapshot` and removed whole by `delete_snapshot`. Callers pass `"draft"` or a snapshot number; only
`VersionRepository` knows which snapshot a version reads.

    org_<id>_draft   the working copy that ingestion writes to
    org_<id>_s<N>    an immutable copy of the draft, made when version N was published. Versions saved from it
                     share it, so it lives until the last of them is deleted.
"""
from pathlib import Path
from typing import Literal
from threading import Lock
from uuid import NAMESPACE_URL, uuid5

from qdrant_client import QdrantClient, models
from qdrant_client.http.exceptions import UnexpectedResponse

from app.core.errors import ServiceError
from app.core.process_lock import OrgLocks
from app.schemas.rag import Citation, StoredPassage

COPY_BATCH = 256


def point_id(fingerprint: str, filename: str, chunk: int) -> str:
    return str(uuid5(NAMESPACE_URL, f"{fingerprint}:{filename}:{chunk}"))


def _draft(org_id: str) -> str:
    return f"org_{org_id}_draft"


def _snapshot_prefix(org_id: str) -> str:
    return f"org_{org_id}_s"


def _snapshot(org_id: str, snapshot: int) -> str:
    return _snapshot_prefix(org_id) + str(snapshot)


DRAFT: Literal["draft"] = "draft"
# What a read names: the draft, or one snapshot by number. A version that no longer exists has no snapshot, and
# `None` is refused here, so a caller that forgets to check can never read the draft by accident.
Knowledge = int | Literal["draft"]


def _name(org_id: str, knowledge: Knowledge) -> str:
    if knowledge == DRAFT:
        return _draft(org_id)
    if isinstance(knowledge, int) and not isinstance(knowledge, bool):
        return _snapshot(org_id, knowledge)
    raise ValueError(f"Read the draft or a snapshot number, not {knowledge!r}.")


class VectorRepository:
    def __init__(self, client: QdrantClient, data_dir: Path, max_chunks: int):
        self.client = client
        self.max_chunks = max_chunks
        self._guard = Lock()
        self._write_locks: dict[str, Lock] = {}
        # Readers hold it while they read a version; deleting a version holds it exclusively.
        self.version_lock = OrgLocks(data_dir / "locks", "version")
        # Held while an organization's draft is being changed or read as a whole.
        self.corpus_lock = OrgLocks(data_dir / "locks", "corpus")

    def write_lock(self, org_id: str) -> Lock:
        with self._guard:
            return self._write_locks.setdefault(org_id, Lock())

    # --- Reading -----------------------------------------------------------------------------------------------

    def has_documents(self, org_id: str, knowledge: Knowledge) -> bool:
        name = _name(org_id, knowledge)
        return self.client.collection_exists(name) and self.client.count(name).count > 0

    def search(self, org_id: str, knowledge: Knowledge, vector: list[float], top_k: int,
               document_id: str | None = None) -> list[Citation]:
        result = self.client.query_points(
            collection_name=_name(org_id, knowledge),
            query=vector,
            query_filter=self.document_filter(document_id) if document_id else None,
            limit=top_k,
            with_payload=True,
        )
        return [
            Citation(id=index, point_id=str(point.id), score=point.score, **point.payload)
            for index, point in enumerate(result.points, start=1)
            if point.payload
        ]

    @staticmethod
    def document_filter(document_id):
        return models.Filter(must=[models.FieldCondition(key="document_id", match=models.MatchValue(value=document_id))])

    def passages(self, org_id: str, knowledge: Knowledge, document_id=None):
        name = _name(org_id, knowledge)
        if not self.client.collection_exists(name):
            return []
        passages, offset = [], None
        while True:
            points, offset = self.client.scroll(
                name, scroll_filter=self.document_filter(document_id) if document_id else None,
                offset=offset, limit=100, with_payload=True, with_vectors=False,
            )
            passages.extend({**point.payload, "point_id": str(point.id)} for point in points if point.payload)
            if offset is None:
                return sorted(passages, key=lambda p: (p.get("document_id") or "", p["chunk"]))

    def passage_text(self, org_id: str, snapshot: int, *, document_id: str | None, filename: str,
                     page: int | None, chunk: int, source_url: str | None) -> str | None:
        location = {"document_id": document_id, "filename": filename, "page": page,
                    "chunk": chunk, "source_url": source_url}
        conditions = [
            models.IsEmptyCondition(is_empty=models.PayloadField(key=key)) if value is None
            else models.FieldCondition(key=key, match=models.MatchValue(value=value))
            for key, value in location.items()
        ]
        try:
            points, _ = self.client.scroll(_snapshot(org_id, snapshot), scroll_filter=models.Filter(must=conditions),
                                           limit=2, with_payload=["text"], with_vectors=False)
        except UnexpectedResponse as error:
            if error.status_code == 404:
                return None
            raise
        if len(points) != 1 or not points[0].payload:
            return None
        return points[0].payload.get("text")

    # --- The draft ---------------------------------------------------------------------------------------------

    def _ensure_draft(self, org_id: str, vector_size: int) -> None:
        name = _draft(org_id)
        if self.client.collection_exists(name):
            return
        try:
            self.client.create_collection(
                collection_name=name,
                vectors_config=models.VectorParams(size=vector_size, distance=models.Distance.COSINE),
            )
        except UnexpectedResponse:
            # Another API worker may have created it after our existence check.
            if not self.client.collection_exists(name):
                raise

    def store(self, org_id: str, vector_size: int, fingerprint: str, passages: list[StoredPassage],
              vectors: list[list[float]]) -> None:
        filename = passages[0].filename
        points = [
            models.PointStruct(
                id=point_id(fingerprint, filename, passage.chunk),
                vector=vector,
                payload=passage.model_dump(),
            )
            for passage, vector in zip(passages, vectors, strict=True)
        ]
        with self.write_lock(org_id):
            self._ensure_draft(org_id, vector_size)
            self.client.upsert(_draft(org_id), points=points, wait=True)
            # Reuploading with the new splitter may produce fewer chunks than before.
            stale_ids = [
                point_id(fingerprint, filename, chunk)
                for chunk in range(len(passages) + 1, self.max_chunks + 1)
            ]
            if stale_ids:
                self.client.delete(_draft(org_id), points_selector=models.PointIdsList(points=stale_ids), wait=True)

    def delete_document(self, org_id: str, document_id: str) -> None:
        with self.write_lock(org_id):
            name = _draft(org_id)
            if not self.client.collection_exists(name):
                return
            selector = models.FilterSelector(filter=self.document_filter(document_id))
            self.client.delete(name, points_selector=selector, wait=True)

    def reset_draft(self, org_id: str) -> None:
        """Empties the draft. Ingestion recreates it with the vector size of the embedding model in use."""
        with self.write_lock(org_id):
            if self.client.collection_exists(_draft(org_id)):
                self.client.delete_collection(_draft(org_id))

    # --- Snapshots ---------------------------------------------------------------------------------------------

    def publish_snapshot(self, org_id: str, snapshot: int) -> int:
        """Copies the draft's points and vectors into the new snapshot collection, without embedding anything again.
        Returns how many points were copied."""
        source, target = _draft(org_id), _snapshot(org_id, snapshot)
        with self.write_lock(org_id):
            if not self.client.collection_exists(source) or not self.client.count(source).count:
                raise ServiceError(409, "Add and index at least one source before publishing.")
            if self.client.collection_exists(target):
                raise ServiceError(409, f"Snapshot {snapshot} already exists.")
            configuration = self.client.get_collection(source).config.params.vectors
            self.client.create_collection(collection_name=target, vectors_config=configuration)
            copied, offset = 0, None
            try:
                while True:
                    points, offset = self.client.scroll(source, offset=offset, limit=COPY_BATCH,
                                                        with_payload=True, with_vectors=True)
                    self.client.upsert(target, wait=True, points=[
                        models.PointStruct(id=point.id, vector=point.vector, payload=point.payload) for point in points])
                    copied += len(points)
                    if offset is None:
                        return copied
            except Exception:
                # A half-copied snapshot never served traffic and is not recorded anywhere: remove it whole.
                self.client.delete_collection(target)
                raise

    def delete_snapshot(self, org_id: str, snapshot: int) -> None:
        name = _snapshot(org_id, snapshot)
        if self.client.collection_exists(name):
            self.client.delete_collection(name)

    def snapshots(self, org_id: str) -> set[int]:
        """Only exact snapshot names belonging to this organization."""
        prefix = _snapshot_prefix(org_id)
        numbers = set()
        for collection in self.client.get_collections().collections:
            suffix = collection.name.removeprefix(prefix)
            if suffix.isdecimal() and collection.name == _snapshot(org_id, int(suffix)):
                numbers.add(int(suffix))
        return numbers

    def snapshot_exists(self, org_id: str, snapshot: int) -> bool:
        return self.client.collection_exists(_snapshot(org_id, snapshot))
