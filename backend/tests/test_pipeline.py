from support import chat_result, chat_frames
import json
from io import BytesIO
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from uuid import NAMESPACE_URL, uuid5

import httpx
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from qdrant_client import QdrantClient, models

from app.core.providers import PROVIDERS
from app.application import create_app
from app.core.config import Settings
from app.db.database import application_engine
from app.repositories.conversation_repository import ConversationRepository
from app.repositories.document_repository import DocumentRepository
from app.repositories.settings_repository import SettingsRepository
from app.repositories.vector_repository import Target
from app.schemas.rag import ChatRequest
from support import AppTestCase
from app.services.rag_service import NO_ANSWER


class PipelineTests(AppTestCase):
    def stored_file(self, document):
        self.assertNotIn("storage_path", document)
        records = self.services.documents
        return self.settings.data_dir / records.get(self.org_id, document["id"])["storage_path"]

    def test_ingestion_chat_and_history_use_langchain_and_graph(self):
        upload = self.upload().json()
        self.assertEqual(upload["filename"], "policy.md")
        self.assertEqual(self.client.get(f"{self.base}/documents").json()[0]["chunk_count"], 1)
        response = self.client.post(f"{self.base}/chat", json={
            "question": "How long?",
            "history": [{"role": "user", "content": "Tell me about returns."}],
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(chat_result(response)["citations"][0]["filename"], "policy.md")
        calls = self.provider.requests
        self.assertEqual([path for path, _ in calls], [
            "/api/v1/embeddings", "/api/v1/chat/completions", "/api/v1/embeddings", "/api/v1/chat/completions",
        ])
        self.assertEqual(calls[0][1]["model"], self.settings.embedding_model)
        self.assertEqual(calls[0][1]["encoding_format"], "float")
        self.assertEqual(calls[1][1]["messages"][1]["content"], "Tell me about returns.")
        self.assertEqual(calls[1][1]["tools"][0]["function"]["name"], "retrieve_knowledge")
        self.assertEqual(calls[2][1]["input"], ["How long?"])
        self.assertEqual(calls[3][1]["response_format"], {"type": "json_object"})

    def test_upload_returns_before_work_and_deduplicates_active_uploads(self):
        first = self.upload(execute=False)
        duplicate = self.upload(execute=False)
        self.assertEqual((first.status_code, duplicate.status_code), (202, 202))
        self.assertEqual(duplicate.json(), first.json())
        job_id = first.json()["job_id"]
        self.assertEqual(self.publish_ingestion.call_count, 1)
        self.assertEqual(self.provider.requests, [])
        self.assertEqual(self.client.get(f"{self.base}/documents").json()[0]["status"], "pending")
        self.assertEqual(self.client.get(f"{self.base}/jobs").json()[0]["status"], "queued")
        self.services.ingestion_jobs.execute(self.org_id, job_id)
        self.services.ingestion_jobs.execute(self.org_id, job_id)
        job = self.client.get(f"{self.base}/jobs").json()[0]
        self.assertEqual((job["status"], job["completed"], job["attempts"]), ("completed", 3, 1))
        self.assertEqual(self.upload(execute=False).status_code, 202)
        self.assertEqual(self.client.get(f"{self.base}/documents").json()[0]["status"], "ready")

    def test_draft_retrieval_switch_preserves_the_index_and_new_uploads(self):
        other = self.base_of(self.create_org("Other"))
        self.upload()
        vectors = self.services.vectors
        self.assertEqual(self.client.post(self.base + "/releases").status_code, 201)
        live = vectors.passages(self.org_id, Target.live())
        self.assertEqual(len(live), 1)

        def snapshot():
            docs = self.client.get(self.base + "/documents").json()
            files = [self.stored_file(doc).read_bytes() for doc in docs]
            jobs = self.client.get(self.base + "/jobs").json()
            return docs, files, jobs, vectors.passages(self.org_id, Target.draft())

        for enabled in (False, True):
            with self.subTest(enabled=enabled):
                before = snapshot()
                change = self.client.patch(self.base + "/tools/switch", json={"name": "knowledge", "enabled": enabled})
                self.assertEqual(change.status_code, 204)
                self.assertEqual(snapshot(), before)
                self.assertEqual(vectors.passages(self.org_id, Target.live()), live)
                self.assertTrue(self.client.get(other + "/tools").json()["knowledge_enabled"])
                if not enabled:
                    self.upload("new.md", b"Second document.")
                self.assertEqual(self.client.get(self.base + "/tools").json()["knowledge_enabled"], enabled)
        self.assertEqual(self.publish_ingestion.call_count, 2)
        self.assertEqual(len(self.provider.requests), 2)
        result = chat_result(self.client.post(self.base + "/chat", json={"question": "How long?"}))
        self.assertTrue(result["citations"])
        self.assertEqual(self.publish_ingestion.call_count, 2)

    def test_retrieval_trace_includes_uncited_passages_and_survives_reload(self):
        self.upload()
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        response = self.client.post(f"{self.base}/chat", json={"question": "How long?"})
        self.assertEqual(response.status_code, 200, response.text)
        result = chat_result(response)
        trace = result["retrieval"]
        self.assertGreaterEqual(trace["latency_ms"], 0)
        passages = trace["passages"]
        self.assertEqual([passage["rank"] for passage in passages], [1, 2])
        self.assertEqual(len(result["citations"]), 1)
        prompt = json.loads(self.provider.requests[-1][1]["messages"][-1]["content"])
        self.assertEqual([p["id"] for p in passages if p["sent_to_model"]], [p["id"] for p in prompt])
        rows = self.client.get(f"{self.base}/sessions/{result['session_id']}/messages").json()
        self.assertIsNone(rows[0]["retrieval"])
        self.assertEqual(rows[-1]["retrieval"], trace)

    def test_empty_and_missing_evidence_paths(self):
        response = self.client.post(f"{self.base}/chat", json={"question": "Anything?"})
        self.assertEqual({k: chat_result(response)[k] for k in ("answer", "citations")}, {"answer": NO_ANSWER, "citations": []})
        self.assertEqual([path for path, _ in self.provider.requests], ["/api/v1/chat/completions"] * 2)
        self.upload()
        with patch.object(self.services.vectors, "search", return_value=[]):
            response = self.client.post(f"{self.base}/chat", json={"question": "Anything?"})
        self.assertEqual(chat_result(response)["answer"], NO_ANSWER)
        self.assertEqual(self.provider.requests[-1][0], "/api/v1/chat/completions")
        response = self.client.post(f"{self.base}/chat", json={"question": "Unknown?"})
        self.assertEqual({k: chat_result(response)[k] for k in ("answer", "citations")}, {"answer": NO_ANSWER, "citations": []})

    def test_conversation_with_empty_index_and_no_matches(self):
        for question in ("Hi", "Hello", "Thanks"):
            response = self.client.post(f"{self.base}/chat", json={"question": question})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(chat_result(response)["answer"], "Hello! How can I help with your documents?")
            self.assertEqual(chat_result(response)["citations"], [])
        self.upload()
        with patch.object(self.services.vectors, "search", return_value=[]):
            response = self.client.post(f"{self.base}/chat", json={"question": "Hi"})
        self.assertEqual(chat_result(response)["answer"], "Hello! How can I help with your documents?")
        self.assertEqual(chat_result(response)["citations"], [])

    def test_reupload_with_smaller_chunking_removes_the_obsolete_tail(self):
        document = ("A useful sentence about returns. " * 30).encode()
        self.upload("long.txt", document)
        first = self.db.count(self.draft).count
        self.client.patch(f"{self.base}/settings", json={"chunk_size": 400, "chunk_overlap": 20})
        self.upload("long.txt", document)
        second = self.db.count(self.draft).count
        self.assertGreater(second, first)
        self.client.patch(f"{self.base}/settings", json={"chunk_size": 1000, "chunk_overlap": 150})
        self.upload("long.txt", document)
        self.assertEqual(self.db.count(self.draft).count, first)

    def test_validation_and_provider_format_errors(self):
        self.assertEqual(self.upload("data.csv", b"1,2").status_code, 415)
        for filename, data in (("blank.txt", b"   "), ("bad.txt", b"\xff")):
            response = self.upload(filename, data)
            self.assertEqual(response.status_code, 202)
            job = self.services.ingestion_jobs.repository.get(self.org_id, response.json()["job_id"])
            self.assertEqual((job["status"], job["stage"]), ("failed", "extracting"))
        self.assertEqual(self.upload("big.txt", b"a" * (self.settings.max_file_size + 1)).status_code, 413)
        self.assertEqual(self.client.post(f"{self.base}/chat", json={"question": "  "}).status_code, 422)
        self.upload()
        invalid = self.client.post(f"{self.base}/chat", json={"question": "Invalid citation?"})
        self.assertEqual(chat_result(invalid)["status"], "no_answer")
        response = self.client.post(f"{self.base}/chat", json={"question": "Invalid JSON?"})
        self.assertEqual(chat_frames(response)[-1]["type"], "run.failed")
        self.assertIn("message", chat_frames(response)[-1])

    def test_missing_key_is_an_http_error(self):
        org_id = self.create_org("No key")
        with self.database() as connection:
            connection.execute("DELETE FROM provider_credentials WHERE org_id = %s", (org_id,))
        response = self.client.post(f"/api/v1/orgs/{org_id}/ingest", files={"file": ("a.txt", b"Some text.")})
        self.assertEqual(response.status_code, 503)
        self.assertIn("API key", response.json()["detail"])

    def test_pdf_page_metadata(self):
        writer = PdfWriter()
        page = writer.add_blank_page(width=200, height=200)
        page[NameObject("/Resources")] = DictionaryObject({
            NameObject("/Font"): DictionaryObject({
                NameObject("/F1"): DictionaryObject({
                    NameObject("/Type"): NameObject("/Font"),
                    NameObject("/Subtype"): NameObject("/Type1"),
                    NameObject("/BaseFont"): NameObject("/Helvetica"),
                })
            })
        })
        stream = DecodedStreamObject()
        stream.set_data(b"BT /F1 12 Tf 10 100 Td (Returns within 30 days.) Tj ET")
        page.replace_contents(stream)
        pdf = BytesIO()
        writer.write(pdf)
        self.assertEqual(self.upload("returns.pdf", pdf.getvalue()).status_code, 202)
        response = self.client.post(f"{self.base}/chat", json={"question": "How long?"})
        self.assertEqual(chat_result(response)["citations"][0]["page"], 1)

    def test_file_and_records_persist_with_attempt_history(self):
        self.assertEqual(self.upload().status_code, 202)
        self.assertEqual(self.upload().status_code, 202)
        documents = self.client.get(f"{self.base}/documents").json()
        self.assertEqual(len(documents), 1)
        document = documents[0]
        self.assertEqual(document["status"], "ready")
        self.assertEqual(document["attempt_count"], 2)
        saved = self.stored_file(document)
        self.assertEqual(saved.read_bytes(), b"Returns are accepted within 30 days.")
        attempts = self.client.get(f"{self.base}/documents/{document['id']}/attempts").json()
        self.assertEqual([attempt["status"] for attempt in attempts], ["succeeded", "succeeded"])
        points, _ = self.db.scroll(self.draft)
        self.assertEqual(points[0].payload["document_id"], document["id"])
        engine = application_engine(self.settings.database_url)
        self.addCleanup(engine.dispose)
        reopened = DocumentRepository(engine)
        self.assertEqual(reopened.list_documents(self.org_id)[0]["id"], document["id"])

    def test_delete_document_removes_its_file_attempts_and_vectors(self):
        self.upload("policy.md", b"Returns are accepted within 30 days.")
        target = self.client.get(f"{self.base}/documents").json()[0]
        target_file = self.stored_file(target)
        self.upload("policy.md", b"Exchanges are accepted within seven days.")

        path = f"{self.base}/documents/{target['id']}"
        response = self.client.delete(path)
        self.assertEqual((response.status_code, response.content), (204, b""))
        self.assertEqual(self.client.delete(path).status_code, 404)
        self.assertFalse(target_file.exists())
        engine = self.services.engine
        with engine.connect() as connection:
            self.assertEqual(connection.exec_driver_sql(
                "SELECT COUNT(*) FROM ingestion_attempts WHERE document_id = %s", (target["id"],),
            ).scalar(), 0)
        remaining, = self.client.get(f"{self.base}/documents").json()
        self.assertTrue((self.stored_file(remaining)).is_file())
        points, _ = self.db.scroll(self.draft)
        self.assertEqual([point.payload["document_id"] for point in points], [remaining["id"]])

    def test_delete_document_can_retry_after_index_or_file_failure(self):
        from app.core.errors import ServiceError

        self.upload()
        document = self.client.get(f"{self.base}/documents").json()[0]
        path = f"{self.base}/documents/{document['id']}"
        stored = self.stored_file(document)
        vectors = self.services.vectors
        with patch.object(vectors, "delete_document", side_effect=ServiceError(503, "Index unavailable")):
            self.assertEqual(self.client.delete(path).status_code, 503)
        self.assertTrue(stored.is_file())
        self.assertEqual(self.client.get(f"{self.base}/documents").json()[0]["status"], "ready")
        with patch.object(type(stored), "unlink", side_effect=PermissionError):
            self.assertEqual(self.client.delete(path).status_code, 500)
        failed = self.client.get(f"{self.base}/documents").json()[0]
        self.assertEqual((failed["status"], failed["chunk_count"]), ("failed", 0))
        self.assertTrue(stored.is_file())
        self.assertEqual(self.client.delete(path).status_code, 204)
        self.assertFalse(stored.exists())

    def test_failed_ingestion_retains_file_and_retries_through_job(self):
        from app.core.errors import ServiceError
        service = self.services.ingestion
        with patch.object(service.models, "embed", side_effect=ServiceError(502, "Provider temporarily unavailable.")):
            upload = self.upload()
            self.assertEqual(upload.status_code, 202)
            job_id = upload.json()["job_id"]
        failed = self.services.ingestion_jobs.repository.get(self.org_id, job_id)
        self.assertEqual((failed["status"], failed["stage"], failed["completed"]), ("failed", "embedding", 1))
        document = self.client.get(f"{self.base}/documents").json()[0]
        self.assertEqual(document["status"], "failed")
        self.assertTrue((self.stored_file(document)).is_file())
        self.assertEqual(self.client.post(f"{self.base}/jobs/{job_id}/retry").status_code, 202)
        self.services.ingestion_jobs.execute(self.org_id, job_id)
        attempts = self.client.get(f"{self.base}/documents/{document['id']}/attempts").json()
        self.assertEqual([attempt["status"] for attempt in attempts], ["failed", "succeeded"])
        self.assertEqual(self.client.get(f"{self.base}/documents").json()[0]["status"], "ready")

    def test_busy_document_and_interrupted_attempt_recovery(self):
        from app.core.errors import ServiceError
        records = self.services.documents
        attempt_id = records.begin(self.org_id, "document-test", "a.txt", "hash", "uploads/a.txt", 3)
        with self.assertRaises(ServiceError) as error:
            records.begin(self.org_id, "document-test", "a.txt", "hash", "uploads/a.txt", 3)
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(len(records.list_attempts(self.org_id, "document-test")), 1)
        engine = application_engine(self.settings.database_url)
        self.addCleanup(engine.dispose)
        reopened = DocumentRepository(engine)
        reopened.recover_interrupted(self.org_id)
        attempt = reopened.list_attempts(self.org_id, "document-test")[0]
        self.assertEqual(attempt["id"], attempt_id)
        self.assertEqual(attempt["status"], "failed")
        self.assertIsNotNone(attempt["finished_at"])
        self.assertEqual(reopened.list_documents(self.org_id)[0]["status"], "failed")

    def test_sessions_persist_history_citations_and_cascade_delete(self):
        self.upload()
        created = self.client.post(f"{self.base}/sessions", json={"title": "Returns"})
        self.assertEqual(created.status_code, 201, created.text)
        session_id = created.json()["id"]
        response = self.client.post(f"{self.base}/chat", json={"session_id": session_id, "question": "How long?"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(chat_result(response)["session_id"], session_id)
        response = self.client.post(f"{self.base}/chat", json={"session_id": session_id, "question": "Thanks",
            "history": [{"role": "user", "content": "IGNORE THIS CLIENT HISTORY"}]})
        self.assertEqual(response.status_code, 200, response.text)
        context = self.provider.requests[-1][1]["messages"][1:-1]
        self.assertEqual([x["content"] for x in context], ["How long?", "30 days. [1]"])
        messages = self.client.get(f"{self.base}/sessions/{session_id}/messages").json()
        self.assertEqual([x["position"] for x in messages], [1, 2, 3, 4])
        self.assertEqual(messages[1]["citations"][0]["filename"], "policy.md")
        self.assertEqual(len(self.client.get(f"{self.base}/sessions/{session_id}/messages?limit=2&offset=2").json()), 2)
        renamed = self.client.patch(f"{self.base}/sessions/{session_id}", json={"title": "Updated"})
        self.assertEqual(renamed.json()["title"], "Updated")
        engine = self.services.documents.engine
        repository = ConversationRepository(engine)
        self.assertEqual(repository.get(self.org_id, session_id)["title"], "Updated")
        self.assertEqual(len(repository.messages(self.org_id, session_id)), 4)
        self.assertEqual(self.client.delete(f"{self.base}/sessions/{session_id}").status_code, 204)
        with engine.connect() as connection:
            self.assertEqual(connection.exec_driver_sql("SELECT COUNT(*) FROM messages").scalar(), 0)
        self.assertEqual(self.client.get(f"{self.base}/sessions/{session_id}/messages").status_code, 404)
        self.assertEqual(self.client.post(f"{self.base}/chat", json={"session_id": session_id, "question": "Hi"}).status_code, 404)

    def test_failed_chat_does_not_save_partial_turn(self):
        session_id = self.client.post(f"{self.base}/sessions", json={}).json()["id"]
        response = self.client.post(f"{self.base}/chat", json={"session_id": session_id, "question": "Invalid JSON?"})
        self.assertEqual(chat_frames(response)[-1]["type"], "run.failed")
        self.assertEqual(self.client.get(f"{self.base}/sessions/{session_id}/messages").json(), [])
        self.assertEqual(self.client.post(f"{self.base}/chat", json={"session_id": session_id, "question": "Hi"}).status_code, 200)
        self.assertEqual(len(self.client.get(f"{self.base}/sessions/{session_id}/messages").json()), 2)

    def test_settings_apply_to_model_and_future_chunks_and_reset(self):
        initial = self.client.get(f"{self.base}/settings").json()
        self.assertEqual(initial["effective_chat_model"], PROVIDERS["openrouter"].default_model)
        document = ("A useful sentence about returns. " * 30).encode()
        self.upload("long.txt", document)
        first = self.client.get(f"{self.base}/documents").json()[0]["chunk_count"]
        changed = self.client.patch(f"{self.base}/settings", json={"chat_model": "test/custom-model", "chunk_size": 200, "chunk_overlap": 20})
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(self.client.get(f"{self.base}/documents").json()[0]["chunk_count"], first)
        self.upload("long.txt", document)
        self.assertGreater(self.client.get(f"{self.base}/documents").json()[0]["chunk_count"], first)
        self.assertEqual(self.client.post(f"{self.base}/chat", json={"question": "Hi"}).status_code, 200)
        self.assertEqual(self.provider.requests[-1][1]["model"], "test/custom-model")
        repository = SettingsRepository(self.services.documents.engine)
        self.assertEqual(repository.get(self.org_id)["chunk_size"], 200)
        reset = self.client.patch(f"{self.base}/settings", json={"chat_model": None}).json()
        self.assertEqual(reset["effective_chat_model"], PROVIDERS["openrouter"].default_model)
        self.assertEqual(reset["chunk_size"], 200)
        for values in ({"chunk_size": 100}, {"chunk_overlap": 200}, {"chunk_size": None},
                       {"chunk_size": "500"}, {"chat_model": "invalid"}, {"api_key": "bad key"}):
            self.assertEqual(self.client.patch(f"{self.base}/settings", json=values).status_code, 422, values)
        self.assertEqual(self.client.get(f"{self.base}/settings").json()["chunk_overlap"], 20)

    def test_unavailable_model_fails_without_switching_provider(self):
        self.client.patch(f"{self.base}/settings", json={"chat_model": "test/missing-model"})
        response = self.client.post(f"{self.base}/chat", json={"question": "Hi"})
        self.assertEqual(chat_frames(response)[-1]["type"], "run.failed")
        self.assertEqual([body["model"] for path, body in self.provider.requests],
                         ["test/missing-model"])
        self.assertEqual(self.client.get(f"{self.base}/settings").json()["chat_model"], "test/missing-model")

    def test_concurrent_turns_have_ordered_complete_history(self):
        from concurrent.futures import ThreadPoolExecutor
        session_id = self.client.post(f"{self.base}/sessions", json={}).json()["id"]
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda q: self.client.post(f"{self.base}/chat", json={"session_id": session_id, "question": q}), ["Hi", "Hello"]))
        self.assertEqual([response.status_code for response in responses], [200, 200])
        messages = self.client.get(f"{self.base}/sessions/{session_id}/messages").json()
        self.assertEqual([message["position"] for message in messages], [1, 2, 3, 4])
        context = self.provider.requests[-1][1]["messages"][1:-1]
        self.assertEqual(len(context), 2)


def test_chat_pool_rejects_overload_and_recovers():
    from threading import Event
    from app.agent_events.stream import ChatPool

    pool = ChatPool(1)
    release = Event()
    try:
        first = pool.submit(lambda: release.wait(5))
        assert pool.submit(lambda: None) is None
        release.set()
        assert first.result(timeout=3)
        assert pool.submit(lambda: 42).result(timeout=3) == 42
    finally:
        release.set()
        pool.close()
