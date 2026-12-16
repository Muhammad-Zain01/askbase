"""The one place that talks to Qdrant.

Collection and alias names are derived here and nowhere else. Every method takes the organization first, so no
caller can reach a collection that is not its own, and release collections have no write methods: they are created
whole by `publish` and removed whole by `delete_release`.

    org_<id>_draft   the working copy that ingestion writes to
    org_<id>_r<N>    an immutable copy of the draft, made when release N was published
    org_<id>_live    an alias that points at one release; visitors query only this
"""
from dataclasses import dataclass
from pathlib import Path
from threading import Lock
from typing import Literal
from uuid import NAMESPACE_URL, uuid5

from qdrant_client import QdrantClient, models
from qdrant_client.http.exceptions import UnexpectedResponse

from app.core.errors import ServiceError
from app.core.process_lock import OrgLocks
from app.core.sparse_text import encode_passage, encode_query
from app.schemas.rag import Citation, StoredPassage

COPY_BATCH = 256
# The embedding is the unnamed vector. Hybrid collections also hold a keyword vector under this name.
DENSE, KEYWORDS = "", "keywords"
# Each side of a hybrid search offers this many passages per result wanted, so they can agree on one.
CANDIDATES_PER_RESULT = 4


@dataclass(frozen=True)
class Target:
    """Which knowledge a question is answered from: the draft, one release, or whatever is live."""

    kind: Literal["draft", "release", "live"]
    release: int | None = None

    @classmethod
    def draft(cls) -> "Target":
        return cls("draft")

    @classmethod
    def live(cls) -> "Target":
        return cls("live")

    @classmethod
    def of_release(cls, number: int) -> "Target":
        return cls("release", number)

    @classmethod
    def parse(cls, value: str) -> "Target":
        """The text form used in requests and saved reports: `draft`, `live` or `r<N>`."""
        if value in ("draft", "live"):
            return cls(value)
        if value.startswith("r") and value[1:].isdigit() and int(value[1:]) > 0:
            return cls.of_release(int(value[1:]))
        raise ServiceError(422, "Use draft, live or a release such as r2.")

    def __str__(self) -> str:
        return f"r{self.release}" if self.kind == "release" else self.kind


def point_id(fingerprint: str, filename: str, chunk: int) -> str:
    return str(uuid5(NAMESPACE_URL, f"{fingerprint}:{filename}:{chunk}"))


def _draft(org_id: str) -> str:
    return f"org_{org_id}_draft"


def _release(org_id: str, number: int) -> str:
    return f"org_{org_id}_r{number}"


def _live(org_id: str) -> str:
    return f"org_{org_id}_live"


def _release_number(org_id: str, collection: str) -> int:
    return int(collection.removeprefix(f"org_{org_id}_r"))


def _name(org_id: str, target: Target) -> str:
    if target.kind == "draft":
        return _draft(org_id)
    if target.kind == "live":
        return _live(org_id)
    return _release(org_id, target.release)


def _sparse(weights: dict[int, float]) -> models.SparseVector:
    return models.SparseVector(indices=list(weights), values=list(weights.values()))


class VectorRepository:
    def __init__(self, client: QdrantClient, data_dir: Path, max_chunks: int):
        self.client = client
        self.max_chunks = max_chunks
        self._guard = Lock()
        self._write_locks: dict[str, Lock] = {}
        # Held while an organization's draft is being changed or read as a whole.
        self.alias_lock = OrgLocks(data_dir / "locks", "live-alias")
        self.corpus_lock = OrgLocks(data_dir / "locks", "corpus")

    def write_lock(self, org_id: str) -> Lock:
        with self._guard:
            return self._write_locks.setdefault(org_id, Lock())

    # --- Reading -----------------------------------------------------------------------------------------------

    def has_documents(self, org_id: str, target: Target) -> bool:
        name = _name(org_id, target)
        return self.client.collection_exists(name) and self.client.count(name).count > 0

    def search(self, org_id: str, target: Target, vector: list[float], top_k: int,
               document_id: str | None = None, *, keywords: str | None = None) -> list[Citation]:
        """The closest passages, best first. With `keywords` the order combines meaning and exact words, while
        `score` stays the similarity of meaning, so it reads the same in both modes."""
        name = _name(org_id, target)
        scope = self.document_filter(document_id) if document_id else None
        terms = encode_query(keywords) if keywords else {}
        if terms:
            points = self._hybrid(name, vector, _sparse(terms), scope, top_k)
        else:
            points = self.client.query_points(
                collection_name=name, query=vector, query_filter=scope, limit=top_k, with_payload=True).points
        return [
            Citation(id=index, point_id=str(point.id), score=point.score, **point.payload)
            for index, point in enumerate(points, start=1)
            if point.payload
        ]

    def _hybrid(self, name: str, vector: list[float], terms: models.SparseVector, scope: models.Filter | None,
                top_k: int) -> list[models.ScoredPoint]:
        """Adds both scores, each scaled to 0-1 across the candidates. Fusing ranks instead would let a passage that
        shares one common word outrank the only passage holding the exact code that was asked for."""
        limit = top_k * CANDIDATES_PER_RESULT
        meaning, words = (response.points for response in self.client.query_batch_points(name, requests=[
            models.QueryRequest(query=vector, filter=scope, limit=limit, with_payload=True),
            models.QueryRequest(query=terms, using=KEYWORDS, filter=scope, limit=limit),
        ]))
        candidates = {point.id: point for point in meaning}
        missing = [point.id for point in words if point.id not in candidates]
        if missing:
            # Passages found only by their words still need their similarity of meaning.
            candidates.update((point.id, point) for point in self.client.query_points(
                collection_name=name, query=vector, limit=len(missing), with_payload=True,
                query_filter=models.Filter(must=[models.HasIdCondition(has_id=missing)]),
            ).points)
        if not candidates:
            return []
        low = min(point.score for point in candidates.values())
        spread = max(point.score for point in candidates.values()) - low or 1
        best = words[0].score if words else 1
        matched = {point.id: point.score / best for point in words}

        def combined(point: models.ScoredPoint) -> float:
            return (point.score - low) / spread + matched.get(point.id, 0)

        return sorted(candidates.values(), key=lambda point: (-combined(point), str(point.id)))[:top_k]

    @staticmethod
    def document_filter(document_id):
        return models.Filter(must=[models.FieldCondition(key="document_id", match=models.MatchValue(value=document_id))])

    def passages(self, org_id: str, target: Target, document_id=None):
        name = _name(org_id, target)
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

    def passage_text(self, org_id: str, target: Target, *, document_id: str | None, filename: str,
                     page: int | None, chunk: int, source_url: str | None) -> str | None:
        location = {"document_id": document_id, "filename": filename, "page": page,
                    "chunk": chunk, "source_url": source_url}
        conditions = [
            models.IsEmptyCondition(is_empty=models.PayloadField(key=key)) if value is None
            else models.FieldCondition(key=key, match=models.MatchValue(value=value))
            for key, value in location.items()
        ]
        try:
            points, _ = self.client.scroll(_name(org_id, target), scroll_filter=models.Filter(must=conditions),
                                           limit=2, with_payload=["text"], with_vectors=False)
        except UnexpectedResponse as error:
            if error.status_code == 404:
                return None  # Release retention can remove a collection while an exchange is still visible.
            raise
        if len(points) != 1 or not points[0].payload:
            return None
        return points[0].payload.get("text")

    # --- The draft ---------------------------------------------------------------------------------------------

    def _ensure_draft(self, org_id: str, vector_size: int, hybrid: bool) -> None:
        name = _draft(org_id)
        if self.client.collection_exists(name):
            return
        try:
            self.client.create_collection(
                collection_name=name,
                vectors_config=models.VectorParams(size=vector_size, distance=models.Distance.COSINE),
                sparse_vectors_config={KEYWORDS: models.SparseVectorParams(modifier=models.Modifier.IDF)} if hybrid else None,
            )
        except UnexpectedResponse:
            # Another API worker may have created it after our existence check.
            if not self.client.collection_exists(name):
                raise

    def store(self, org_id: str, vector_size: int, fingerprint: str, passages: list[StoredPassage],
              vectors: list[list[float]], *, hybrid: bool) -> None:
        filename = passages[0].filename
        points = [
            models.PointStruct(
                id=point_id(fingerprint, filename, passage.chunk),
                vector={DENSE: vector, KEYWORDS: _sparse(encode_passage(passage.text))} if hybrid else vector,
                payload=passage.model_dump(),
            )
            for passage, vector in zip(passages, vectors, strict=True)
        ]
        with self.write_lock(org_id):
            self._ensure_draft(org_id, vector_size, hybrid)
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

    # --- Releases ----------------------------------------------------------------------------------------------

    def publish(self, org_id: str, number: int) -> int:
        """Copies the draft's points and vectors into a new release collection, without embedding anything again.
        Returns how many points were copied."""
        source, target = _draft(org_id), _release(org_id, number)
        with self.write_lock(org_id):
            if not self.client.collection_exists(source) or not self.client.count(source).count:
                raise ServiceError(409, "Add and index at least one source before publishing.")
            if self.client.collection_exists(target):
                raise ServiceError(409, f"Release {number} already exists.")
            configuration = self.client.get_collection(source).config.params
            self.client.create_collection(collection_name=target, vectors_config=configuration.vectors,
                                          sparse_vectors_config=configuration.sparse_vectors)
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
                # A half-copied release never served traffic and is not recorded anywhere: remove it whole.
                self.client.delete_collection(target)
                raise

    def set_live(self, org_id: str, number: int) -> None:
        """Moves the live alias to a release. Dropping the old alias and creating the new one happen in one request,
        which Qdrant applies atomically, so a visitor sees either the old release or the new one."""
        alias = _live(org_id)
        operations = [models.CreateAliasOperation(create_alias=models.CreateAlias(
            collection_name=_release(org_id, number), alias_name=alias))]
        if self.live_collection(org_id) is not None:
            operations.insert(0, models.DeleteAliasOperation(delete_alias=models.DeleteAlias(alias_name=alias)))
        with self.alias_lock(org_id):
            self.client.update_collection_aliases(change_aliases_operations=operations)

    def live_collection(self, org_id: str) -> str | None:
        alias = _live(org_id)
        for item in self.client.get_aliases().aliases:
            if item.alias_name == alias:
                return item.collection_name
        return None

    def live_number(self, org_id: str) -> int | None:
        """The number of the release the live alias points at, or None when nothing is live."""
        collection = self.live_collection(org_id)
        return None if collection is None else _release_number(org_id, collection)

    def clear_live(self, org_id: str) -> None:
        with self.alias_lock(org_id):
            if self.live_collection(org_id) is None:
                return
            self.client.update_collection_aliases(change_aliases_operations=[
                models.DeleteAliasOperation(delete_alias=models.DeleteAlias(alias_name=_live(org_id)))])

    def delete_release(self, org_id: str, number: int) -> None:
        name = _release(org_id, number)
        if self.live_collection(org_id) == name:
            raise ServiceError(409, "The live release cannot be deleted.")
        if self.client.collection_exists(name):
            self.client.delete_collection(name)

    def release_exists(self, org_id: str, number: int) -> bool:
        return self.client.collection_exists(_release(org_id, number))
