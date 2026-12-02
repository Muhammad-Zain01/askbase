import hashlib
import json
import threading
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from unittest.mock import patch
from uuid import NAMESPACE_URL, uuid5

from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from qdrant_client import QdrantClient, models

from app.application import create_app
from app.core.config import Settings
from app.schemas.rag import ChatRequest
from app.services.rag_service import NO_ANSWER


class ProviderHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append((self.path, body))
        if body.get("model") == "test/missing-model":
            encoded = json.dumps({"error": {"message": "No endpoints found", "code": 404}}).encode()
            self.send_response(404)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(encoded)))
            self.end_headers()
            self.wfile.write(encoded)
            return
        if self.path.endswith("/embeddings"):
            result = {
                "object": "list", "model": body["model"],
                "data": [
                    {"index": i, "object": "embedding", "embedding": [1.0] + [0.0] * 1535}
                    for i, _ in enumerate(body["input"])
                ],
                "usage": {"prompt_tokens": 10, "total_tokens": 10},
            }
        else:
            context = json.loads(body["messages"][-1]["content"])
            question = context["question"]
            answer = {"answer": "30 days. [1]", "citation_ids": [1]}
            if question == "Unknown?":
                answer = {"answer": "Unknown", "citation_ids": []}
            if question == "Anything?":
                answer = {"answer": "No evidence.", "citation_ids": [], "kind": "insufficient_information"}
            if question in ("Hi", "Hello", "Thanks"):
                answer = {"answer": "Hello! How can I help with your documents?",
                          "citation_ids": [], "kind": "conversation"}
            if question == "Invalid citation?":
                answer["citation_ids"] = [99]
            result = {
                "id": "test", "object": "chat.completion", "created": 1, "model": body["model"],
                "choices": [{"index": 0, "finish_reason": "stop", "message": {
                    "role": "assistant",
                    "content": "broken" if question == "Invalid JSON?" else json.dumps(answer),
                }}],
                "usage": {"prompt_tokens": 50, "completion_tokens": 10, "total_tokens": 60},
            }
        encoded = json.dumps(result).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)


class PipelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.provider = ThreadingHTTPServer(("127.0.0.1", 0), ProviderHandler)
        cls.thread = threading.Thread(target=cls.provider.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.provider.shutdown()
        cls.provider.server_close()
        cls.thread.join()

    def setUp(self):
        self.provider.requests = []
        self.storage = TemporaryDirectory()
        self.addCleanup(self.storage.cleanup)
        self.settings = Settings(
            api_key="test-only",
            provider_url=f"http://127.0.0.1:{self.provider.server_port}/api/v1",
            data_dir=Path(self.storage.name),
        )
        self.db = QdrantClient(":memory:")
        self.database_patch = patch("app.application.QdrantClient", return_value=self.db)
        self.database_patch.start()
        self.publish_ingestion = self.enterContext(patch("app.application.publish_ingestion"))
        self.app = create_app(self.settings)
        self.client = TestClient(self.app)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        self.database_patch.stop()

    def upload(self, name="policy.md", content=b"Returns are accepted within 30 days.", *, execute=True):
        response = self.client.post("/api/ingest", files={"file": (name, content)})
        if execute and response.status_code == 202:
            self.app.state.jobs_controller.ingestion.execute(response.json()["job_id"])
        return response

    def test_ingestion_chat_and_history_use_langchain_and_graph(self):
        upload = self.upload().json()
        self.assertEqual(upload["filename"], "policy.md")
        self.assertEqual(self.client.get("/api/documents").json()[0]["chunk_count"], 1)
        response = self.client.post("/api/chat", json={
            "question": "How long?",
            "history": [{"role": "user", "content": "Tell me about returns."}],
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["citations"][0]["filename"], "policy.md")
        calls = self.provider.requests
        self.assertEqual([path for path, _ in calls], [
            "/api/v1/embeddings", "/api/v1/embeddings", "/api/v1/chat/completions",
        ])
        self.assertEqual(calls[0][1]["model"], self.settings.embedding_model)
        self.assertEqual(calls[0][1]["encoding_format"], "float")
        self.assertIn("Tell me about returns.", calls[1][1]["input"][0])
        self.assertEqual(calls[2][1]["response_format"], {"type": "json_object"})
        graph = self.app.state.conversation_controller.service.rag.graph.get_graph()
        self.assertIn("retrieve", graph.nodes)
        self.assertIn("generate", graph.nodes)

    def test_upload_returns_before_work_and_deduplicates_active_uploads(self):
        first = self.upload(execute=False)
        duplicate = self.upload(execute=False)
        self.assertEqual((first.status_code, duplicate.status_code), (202, 202))
        self.assertEqual(duplicate.json(), first.json())
        job_id = first.json()["job_id"]
        self.assertEqual(self.publish_ingestion.call_count, 1)
        self.assertEqual(self.provider.requests, [])
        self.assertEqual(self.client.get("/api/documents").json()[0]["status"], "pending")
        self.assertEqual(self.client.get("/api/jobs").json()[0]["status"], "queued")
        self.app.state.jobs_controller.ingestion.execute(job_id)
        self.app.state.jobs_controller.ingestion.execute(job_id)
        job = self.client.get("/api/jobs").json()[0]
        self.assertEqual((job["status"], job["completed"], job["attempts"]), ("completed", 3, 1))
        self.assertEqual(self.upload(execute=False).status_code, 202)
        self.assertEqual(self.client.get("/api/documents").json()[0]["status"], "ready")

    def test_retrieval_trace_includes_uncited_passages_and_survives_reload(self):
        self.upload()
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        response = self.client.post("/api/chat", json={"question": "How long?"})
        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()
        trace = result["retrieval"]
        self.assertGreaterEqual(trace["latency_ms"], 0)
        passages = trace["passages"]
        self.assertEqual([passage["rank"] for passage in passages], [1, 2])
        self.assertEqual(len(result["citations"]), 1)
        prompt = json.loads(self.provider.requests[-1][1]["messages"][-1]["content"])
        self.assertEqual([p["id"] for p in passages if p["sent_to_model"]], [p["id"] for p in prompt["passages"]])
        rows = self.client.get(f"/api/sessions/{result['session_id']}/messages").json()
        self.assertIsNone(rows[0]["retrieval"])
        self.assertEqual(rows[-1]["retrieval"], trace)

    def test_empty_and_missing_evidence_paths(self):
        response = self.client.post("/api/chat", json={"question": "Anything?"})
        self.assertEqual({k: response.json()[k] for k in ("answer", "citations")}, {"answer": NO_ANSWER, "citations": []})
        self.assertEqual([path for path, _ in self.provider.requests], ["/api/v1/chat/completions"])
        self.upload()
        with patch.object(self.app.state.conversation_controller.service.rag.vectors, "search", return_value=[]):
            response = self.client.post("/api/chat", json={"question": "Anything?"})
        self.assertEqual(response.json()["answer"], NO_ANSWER)
        self.assertEqual(self.provider.requests[-1][0], "/api/v1/chat/completions")
        response = self.client.post("/api/chat", json={"question": "Unknown?"})
        self.assertEqual({k: response.json()[k] for k in ("answer", "citations")}, {"answer": NO_ANSWER, "citations": []})

    def test_conversation_with_empty_index_and_no_matches(self):
        for question in ("Hi", "Hello", "Thanks"):
            response = self.client.post("/api/chat", json={"question": question})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["answer"], "Hello! How can I help with your documents?")
            self.assertEqual(response.json()["citations"], [])
        self.upload()
        with patch.object(self.app.state.conversation_controller.service.rag.vectors, "search", return_value=[]):
            response = self.client.post("/api/chat", json={"question": "Hi"})
        self.assertEqual(response.json()["answer"], "Hello! How can I help with your documents?")
        self.assertEqual(response.json()["citations"], [])

    def test_legacy_payload_and_reupload_remove_obsolete_tail(self):
        fingerprint = hashlib.sha256(b"Returns are accepted within 30 days.").hexdigest()
        vectors = self.app.state.conversation_controller.service.rag.vectors
        vectors.ensure_collection()
        self.db.upsert(self.settings.collection, points=[models.PointStruct(
            id=str(uuid5(NAMESPACE_URL, f"{fingerprint}:policy.md:9")),
            vector=[1.0] + [0.0] * 1535,
            payload={"filename": "policy.md", "page": None, "chunk": 9, "text": "Legacy passage."},
        )])
        response = self.client.post("/api/chat", json={"question": "How long?"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["citations"][0]["chunk"], 9)
        self.assertEqual(self.upload().status_code, 202)
        self.assertEqual(self.upload().status_code, 202)
        self.assertEqual(self.db.count(self.settings.collection).count, 1)

    def test_validation_and_provider_format_errors(self):
        self.assertEqual(self.upload("data.csv", b"1,2").status_code, 415)
        for filename, data in (("blank.txt", b"   "), ("bad.txt", b"\xff")):
            response = self.upload(filename, data)
            self.assertEqual(response.status_code, 202)
            job = self.app.state.jobs_controller.ingestion.repository.get(response.json()["job_id"])
            self.assertEqual((job["status"], job["stage"]), ("failed", "extracting"))
        self.assertEqual(self.upload("big.txt", b"a" * (self.settings.max_file_size + 1)).status_code, 413)
        self.assertEqual(self.client.post("/api/chat", json={"question": "  "}).status_code, 422)
        self.upload()
        for question in ("Invalid JSON?", "Invalid citation?"):
            response = self.client.post("/api/chat", json={"question": question})
            self.assertEqual(response.status_code, 502, response.text)
            self.assertIn("detail", response.json())

    def test_missing_key_is_an_http_error(self):
        with TestClient(create_app(replace(self.settings, api_key=""))) as client:
            response = client.post("/api/ingest", files={"file": ("a.txt", b"Some text.")})
            self.assertEqual(response.status_code, 503)
            self.assertIn("OPENROUTER_API_KEY", response.json()["detail"])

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
        response = self.client.post("/api/chat", json={"question": "How long?"})
        self.assertEqual(response.json()["citations"][0]["page"], 1)

    def test_file_and_records_persist_with_attempt_history(self):
        self.assertEqual(self.upload().status_code, 202)
        self.assertEqual(self.upload().status_code, 202)
        documents = self.client.get("/api/documents").json()
        self.assertEqual(len(documents), 1)
        document = documents[0]
        self.assertEqual(document["status"], "ready")
        self.assertEqual(document["attempt_count"], 2)
        saved = self.settings.data_dir / document["storage_path"]
        self.assertEqual(saved.read_bytes(), b"Returns are accepted within 30 days.")
        attempts = self.client.get(f"/api/documents/{document['id']}/attempts").json()
        self.assertEqual([attempt["status"] for attempt in attempts], ["succeeded", "succeeded"])
        points, _ = self.db.scroll(self.settings.collection)
        self.assertEqual(points[0].payload["document_id"], document["id"])
        from app.repositories.document_repository import DocumentRepository
        reopened = DocumentRepository(self.settings.data_dir / "rag.sqlite3")
        self.assertEqual(reopened.list_documents()[0]["id"], document["id"])

    def test_delete_document_removes_its_file_attempts_and_legacy_vectors(self):
        self.upload("policy.md", b"Returns are accepted within 30 days.")
        target = self.client.get("/api/documents").json()[0]
        self.upload("policy.md", b"Exchanges are accepted within seven days.")
        # An older index for the same document may have no document_id in its payload.
        legacy_id = str(uuid5(NAMESPACE_URL, f"{target['content_hash']}:policy.md:9"))
        self.db.upsert(self.settings.collection, points=[models.PointStruct(
            id=legacy_id, vector=[1.0] + [0.0] * 1535,
            payload={"filename": "policy.md", "page": None, "chunk": 9, "text": "Legacy passage."},
        )])

        path = f"/api/documents/{target['id']}"
        response = self.client.delete(path)
        self.assertEqual((response.status_code, response.content), (204, b""))
        self.assertEqual(self.client.delete(path).status_code, 404)
        self.assertFalse((self.settings.data_dir / target["storage_path"]).exists())
        engine = self.app.state.rag_controller.ingestion.records.engine
        with engine.connect() as connection:
            self.assertEqual(connection.exec_driver_sql(
                "SELECT COUNT(*) FROM ingestion_attempts WHERE document_id = ?", (target["id"],),
            ).scalar(), 0)
        remaining, = self.client.get("/api/documents").json()
        self.assertTrue((self.settings.data_dir / remaining["storage_path"]).is_file())
        points, _ = self.db.scroll(self.settings.collection)
        self.assertEqual([point.payload["document_id"] for point in points], [remaining["id"]])

    def test_delete_document_can_retry_after_index_or_file_failure(self):
        from app.core.errors import ServiceError

        self.upload()
        document = self.client.get("/api/documents").json()[0]
        path = f"/api/documents/{document['id']}"
        stored = self.settings.data_dir / document["storage_path"]
        vectors = self.app.state.rag_controller.ingestion.vectors
        with patch.object(vectors, "delete_document", side_effect=ServiceError(503, "Index unavailable")):
            self.assertEqual(self.client.delete(path).status_code, 503)
        self.assertTrue(stored.is_file())
        self.assertEqual(self.client.get("/api/documents").json()[0]["status"], "ready")
        with patch.object(type(stored), "unlink", side_effect=PermissionError):
            self.assertEqual(self.client.delete(path).status_code, 500)
        failed = self.client.get("/api/documents").json()[0]
        self.assertEqual((failed["status"], failed["chunk_count"]), ("failed", 0))
        self.assertTrue(stored.is_file())
        self.assertEqual(self.client.delete(path).status_code, 204)
        self.assertFalse(stored.exists())

    def test_failed_ingestion_retains_file_and_retries_through_job(self):
        from app.core.errors import ServiceError
        service = self.app.state.rag_controller.ingestion
        with patch.object(service.models, "embed", side_effect=ServiceError(502, "Provider temporarily unavailable.")):
            upload = self.upload()
            self.assertEqual(upload.status_code, 202)
            job_id = upload.json()["job_id"]
        failed = self.app.state.jobs_controller.ingestion.repository.get(job_id)
        self.assertEqual((failed["status"], failed["stage"], failed["completed"]), ("failed", "embedding", 1))
        document = self.client.get("/api/documents").json()[0]
        self.assertEqual(document["status"], "failed")
        self.assertTrue((self.settings.data_dir / document["storage_path"]).is_file())
        self.assertEqual(self.client.post(f"/api/jobs/{job_id}/retry").status_code, 202)
        self.app.state.jobs_controller.ingestion.execute(job_id)
        attempts = self.client.get(f"/api/documents/{document['id']}/attempts").json()
        self.assertEqual([attempt["status"] for attempt in attempts], ["failed", "succeeded"])
        self.assertEqual(self.client.get("/api/documents").json()[0]["status"], "ready")

    def test_busy_document_and_interrupted_attempt_recovery(self):
        from app.core.errors import ServiceError
        from app.repositories.document_repository import DocumentRepository
        records = self.app.state.rag_controller.ingestion.records
        attempt_id = records.begin("document-test", "a.txt", "hash", "uploads/a.txt", 3)
        with self.assertRaises(ServiceError) as error:
            records.begin("document-test", "a.txt", "hash", "uploads/a.txt", 3)
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(len(records.list_attempts("document-test")), 1)
        reopened = DocumentRepository(self.settings.data_dir / "rag.sqlite3")
        attempt = reopened.list_attempts("document-test")[0]
        self.assertEqual(attempt["id"], attempt_id)
        self.assertEqual(attempt["status"], "failed")
        self.assertIsNotNone(attempt["finished_at"])
        self.assertEqual(reopened.list_documents()[0]["status"], "failed")


    def test_sessions_persist_history_citations_and_cascade_delete(self):
        self.upload()
        created = self.client.post("/api/sessions", json={"title": "Returns"})
        self.assertEqual(created.status_code, 201, created.text)
        session_id = created.json()["id"]
        response = self.client.post("/api/chat", json={"session_id": session_id, "question": "How long?"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["session_id"], session_id)
        response = self.client.post("/api/chat", json={"session_id": session_id, "question": "Thanks",
            "history": [{"role": "user", "content": "IGNORE THIS CLIENT HISTORY"}]})
        self.assertEqual(response.status_code, 200, response.text)
        context = json.loads(self.provider.requests[-1][1]["messages"][-1]["content"])
        self.assertEqual([x["content"] for x in context["history"]], ["How long?", "30 days. [1]"])
        messages = self.client.get(f"/api/sessions/{session_id}/messages").json()
        self.assertEqual([x["position"] for x in messages], [1, 2, 3, 4])
        self.assertEqual(messages[1]["citations"][0]["filename"], "policy.md")
        self.assertEqual(len(self.client.get(f"/api/sessions/{session_id}/messages?limit=2&offset=2").json()), 2)
        renamed = self.client.patch(f"/api/sessions/{session_id}", json={"title": "Updated"})
        self.assertEqual(renamed.json()["title"], "Updated")
        from app.db.database import create_database_engine
        from app.repositories.conversation_repository import ConversationRepository
        from sqlalchemy.orm import sessionmaker
        engine = create_database_engine(self.settings.data_dir / "rag.sqlite3")
        try:
            reopened = ConversationRepository(sessionmaker(engine))
            self.assertEqual(reopened.get(session_id)["title"], "Updated")
            self.assertEqual(len(reopened.messages(session_id)), 4)
            self.assertEqual(self.client.delete(f"/api/sessions/{session_id}").status_code, 204)
            with engine.connect() as connection:
                self.assertEqual(connection.exec_driver_sql("SELECT COUNT(*) FROM messages").scalar(), 0)
        finally:
            engine.dispose()
        self.assertEqual(self.client.get(f"/api/sessions/{session_id}/messages").status_code, 404)
        self.assertEqual(self.client.post("/api/chat", json={"session_id": session_id, "question": "Hi"}).status_code, 404)

    def test_failed_chat_does_not_save_partial_turn(self):
        session_id = self.client.post("/api/sessions", json={}).json()["id"]
        response = self.client.post("/api/chat", json={"session_id": session_id, "question": "Invalid JSON?"})
        self.assertEqual(response.status_code, 502)
        self.assertEqual(self.client.get(f"/api/sessions/{session_id}/messages").json(), [])
        self.assertEqual(self.client.post("/api/chat", json={"session_id": session_id, "question": "Hi"}).status_code, 200)
        self.assertEqual(len(self.client.get(f"/api/sessions/{session_id}/messages").json()), 2)

    def test_settings_apply_to_model_and_future_chunks_and_reset(self):
        initial = self.client.get("/api/settings").json()
        self.assertEqual(initial["effective_chat_model"], self.settings.chat_model)
        document = ("A useful sentence about returns. " * 30).encode()
        self.upload("long.txt", document)
        first = self.client.get("/api/documents").json()[0]["chunk_count"]
        changed = self.client.patch("/api/settings", json={"chat_model": "test/custom-model", "chunk_size": 200, "chunk_overlap": 20})
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(self.client.get("/api/documents").json()[0]["chunk_count"], first)
        self.upload("long.txt", document)
        self.assertGreater(self.client.get("/api/documents").json()[0]["chunk_count"], first)
        self.assertEqual(self.client.post("/api/chat", json={"question": "Hi"}).status_code, 200)
        self.assertEqual(self.provider.requests[-1][1]["model"], "test/custom-model")
        from app.repositories.settings_repository import SettingsRepository
        from app.db.database import create_database_engine
        engine = create_database_engine(self.settings.data_dir / "rag.sqlite3")
        try:
            self.assertEqual(SettingsRepository(engine, self.settings).get()["chunk_size"], 200)
        finally:
            engine.dispose()
        reset = self.client.patch("/api/settings", json={"chat_model": None}).json()
        self.assertEqual(reset["effective_chat_model"], self.settings.chat_model)
        self.assertEqual(reset["chunk_size"], 200)
        for values in ({"chunk_size": 100}, {"chunk_overlap": 200}, {"chunk_size": None},
                       {"chunk_size": "500"}, {"chat_model": "invalid"}, {"api_key": "secret"}):
            self.assertEqual(self.client.patch("/api/settings", json=values).status_code, 422, values)
        self.assertEqual(self.client.get("/api/settings").json()["chunk_overlap"], 20)

    def test_unavailable_custom_model_falls_back_to_default(self):
        self.client.patch("/api/settings", json={"chat_model": "test/missing-model"})
        response = self.client.post("/api/chat", json={"question": "Hi"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual([body["model"] for path, body in self.provider.requests],
                         ["test/missing-model", self.settings.chat_model])
        self.assertEqual(self.client.get("/api/settings").json()["chat_model"], "test/missing-model")

    def test_concurrent_turns_have_ordered_complete_history(self):
        from concurrent.futures import ThreadPoolExecutor
        session_id = self.client.post("/api/sessions", json={}).json()["id"]
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda q: self.client.post("/api/chat", json={"session_id": session_id, "question": q}), ["Hi", "Hello"]))
        self.assertEqual([response.status_code for response in responses], [200, 200])
        messages = self.client.get(f"/api/sessions/{session_id}/messages").json()
        self.assertEqual([message["position"] for message in messages], [1, 2, 3, 4])
        context = json.loads(self.provider.requests[-1][1]["messages"][-1]["content"])
        self.assertEqual(len(context["history"]), 2)
