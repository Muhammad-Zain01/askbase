from threading import Lock
from uuid import NAMESPACE_URL, uuid5

from qdrant_client import QdrantClient, models
from qdrant_client.http.exceptions import UnexpectedResponse

from app.core.config import Settings
from app.core.process_lock import ProcessLock
from app.schemas.rag import Citation, StoredPassage


def point_id(fingerprint: str, filename: str, chunk: int) -> str:
    return str(uuid5(NAMESPACE_URL, f"{fingerprint}:{filename}:{chunk}"))


class VectorRepository:
    def __init__(self, client: QdrantClient, settings: Settings):
        self.client = client
        self.settings = settings
        self.write_lock = Lock()
        self.corpus_lock = ProcessLock(settings.data_dir / "corpus.lock")

    def has_documents(self) -> bool:
        return (
            self.client.collection_exists(self.settings.collection)
            and self.client.count(self.settings.collection).count > 0
        )

    def ensure_collection(self) -> None:
        if self.client.collection_exists(self.settings.collection):
            return
        try:
            self.client.create_collection(
                collection_name=self.settings.collection,
                vectors_config=models.VectorParams(
                    size=self.settings.vector_size, distance=models.Distance.COSINE,
                ),
            )
        except UnexpectedResponse:
            # Another API worker may have created it after our existence check.
            if not self.client.collection_exists(self.settings.collection):
                raise

    def store(self, fingerprint: str, passages: list[StoredPassage], vectors: list[list[float]]) -> None:
        filename = passages[0].filename
        points = [
            models.PointStruct(
                id=point_id(fingerprint, filename, passage.chunk),
                vector=vector,
                payload=passage.model_dump(),
            )
            for passage, vector in zip(passages, vectors, strict=True)
        ]
        with self.write_lock:
            self.ensure_collection()
            self.client.upsert(self.settings.collection, points=points, wait=True)
            # Reuploading with the new splitter may produce fewer chunks than before.
            stale_ids = [
                point_id(fingerprint, filename, chunk)
                for chunk in range(len(passages) + 1, self.settings.max_chunks + 1)
            ]
            if stale_ids:
                self.client.delete(
                    self.settings.collection,
                    points_selector=models.PointIdsList(points=stale_ids),
                    wait=True,
                )

    def delete_document(self, document_id: str, fingerprint: str, filename: str) -> None:
        with self.write_lock:
            collection = self.settings.collection
            if not self.client.collection_exists(collection):
                return
            # Earlier points had the same deterministic IDs but no document_id payload.
            legacy_ids = [point_id(fingerprint, filename, chunk) for chunk in range(1, self.settings.max_chunks + 1)]
            selector = models.FilterSelector(filter=models.Filter(should=[
                self.document_filter(document_id),
                models.HasIdCondition(has_id=legacy_ids),
            ]))
            self.client.delete(collection, points_selector=selector, wait=True)

    def search(self, vector: list[float], document_id: str | None = None) -> list[Citation]:
        result = self.client.query_points(
            collection_name=self.settings.collection,
            query=vector,
            query_filter=self.document_filter(document_id) if document_id else None,
            limit=self.settings.top_k,
            with_payload=True,
        )
        return [
            Citation(id=index, score=point.score, **point.payload)
            for index, point in enumerate(result.points, start=1)
            if point.payload
        ]

    @staticmethod
    def document_filter(document_id):
        return models.Filter(must=[models.FieldCondition(key="document_id", match=models.MatchValue(value=document_id))])

    def passages(self, document_id=None):
        if not self.client.collection_exists(self.settings.collection):
            return []
        passages, offset = [], None
        while True:
            points, offset = self.client.scroll(
                self.settings.collection, scroll_filter=self.document_filter(document_id) if document_id else None,
                offset=offset, limit=100, with_payload=True, with_vectors=False,
            )
            passages.extend({**point.payload, "point_id": str(point.id)} for point in points if point.payload)
            if offset is None:
                return sorted(passages, key=lambda p: (p.get("document_id") or "", p["chunk"]))
