from support import chat_result
from unittest.mock import patch

from app.schemas.model_roles import EmbeddingProfile
from app.core.providers import PROVIDERS
from support import AppTestCase

POLICY = b"Returns are accepted within 30 days."
EXCHANGES = b"Exchanges are accepted within seven days."


class ReleaseTests(AppTestCase):
    """Publishing against a real Qdrant: the copy, the live alias, rollback, retention and the settings snapshot."""

    @property
    def releases_url(self):
        return f"{self.base}/releases"

    @property
    def service(self):
        return self.services.releases

    def collection(self, number, org_id=None):
        return f"org_{org_id or self.org_id}_r{number}"

    def alias_target(self, org_id=None):
        return self.service.vectors.live_collection(org_id or self.org_id)

    def publish(self, org_id=None):
        response = self.client.post(f"{self.base_of(org_id or self.org_id)}/releases")
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def chat(self, target, question="How long?"):
        response = self.client.post(f"{self.base}/chat", json={"question": question, "target": target})
        self.assertEqual(response.status_code, 200, response.text)
        return chat_result(response)

    def filenames(self, target):
        return sorted({passage["filename"] for passage in self.chat(target)["retrieval"]["passages"]})

    def test_crash_left_unrecorded_collection_can_be_republished(self):
        self.upload()
        self.publish()
        self.service.vectors.publish(self.org_id, 2)
        self.upload("another.md", EXCHANGES)
        self.assertEqual(self.publish()["number"], 2)
        self.assertEqual(self.filenames("live"), ["another.md", "policy.md"])
        self.assertEqual(self.filenames("r1"), ["policy.md"])

    def test_live_chat_remains_available_while_copying(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Event
        self.upload()
        self.publish()
        self.client.patch(self.base + "/assistant", json={"published": True})
        entered, resume = Event(), Event()
        original = self.service.vectors.publish

        def pause(*args):
            entered.set()
            resume.wait(10)
            return original(*args)

        with patch.object(self.service.vectors, "publish", side_effect=pause), ThreadPoolExecutor(6) as pool:
            publishing = pool.submit(self.service.publish, self.org_id)
            try:
                assert entered.wait(3)
                url = f"/api/v1/public/assistants/{self.org_id}/chat"
                calls = [pool.submit(self.client.post, url, json={"question": "How long?"}) for _ in range(5)]
                assert all(chat_result(c.result(6))["release"] == 1 for c in calls)
                assert not publishing.done()
            finally:
                resume.set()
            assert publishing.result().number == 2

    def test_superseded_failed_rebuild_cannot_reset_the_draft(self):
        self.upload()
        jobs = self.services.ingestion_jobs
        for size in (600, 700):
            self.client.patch(self.base + "/settings", json={"chunk_size": size})
            job = jobs.repository.queued_ids(self.org_id)[0]
            if size == 600:
                older = job
                jobs.repository.fail_queued(self.org_id, job, "unavailable")
            else:
                jobs.execute(self.org_id, job)
        overview = self.client.get(self.base + "/jobs").json()
        assert not next(row["target_available"] for row in overview if row["id"] == older)
        assert self.client.post(f"{self.base}/jobs/{older}/retry").status_code == 409
        assert self.publish()["settings"]["chunk_size"] == 700

    def test_publish_copies_the_draft_without_embedding_and_goes_live(self):
        self.upload()
        self.provider.requests.clear()
        release = self.publish()
        self.assertEqual([path for path, _ in self.provider.requests], [], "publishing must not embed anything")
        self.assertEqual((release["number"], release["live"], release["point_count"]), (1, True, 1))
        self.assertEqual(release["settings"], {
            "provider": "openrouter", "chat_model": PROVIDERS["openrouter"].default_model, "embedding_model": self.settings.embedding_model,
            "chunk_size": self.settings.chunk_size, "chunk_overlap": self.settings.chunk_overlap,
            "top_k": self.settings.top_k, "instructions": "", "embedding_slot": "primary",
            "embedding_profile": EmbeddingProfile.resolve("openrouter", self.settings.embedding_model).model_dump(),
        })
        draft_point = self.db.scroll(self.draft, limit=10, with_vectors=True)[0][0]
        copy = self.db.scroll(self.collection(1), limit=10, with_vectors=True)[0]
        self.assertEqual([(p.id, p.vector, p.payload) for p in copy], [(draft_point.id, draft_point.vector, draft_point.payload)])
        self.assertEqual(self.alias_target(), self.collection(1))
        self.assertEqual(self.client.get(self.releases_url).json(), [release])

    def test_named_release_rollback_and_delete_never_reuses_a_number(self):
        self.upload()
        for name in ("  ", "x" * 81):
            self.assertEqual(self.client.post(self.releases_url, json={"name": name}).status_code, 422)
        first = self.client.post(self.releases_url, json={"name": "  Support handbook  "})
        self.assertEqual(first.status_code, 201, first.text)
        self.assertEqual(first.json()["name"], "Support handbook")
        self.assertEqual(self.client.delete(f"{self.releases_url}/1").status_code, 409)
        self.assertIsNone(self.publish()["name"])
        self.assertEqual(self.client.delete(f"{self.releases_url}/2").status_code, 409)
        restored = self.client.post(f"{self.releases_url}/1/live")
        self.assertEqual(restored.json(), first.json())
        self.assertEqual(self.client.delete(f"{self.releases_url}/2").status_code, 204)
        self.assertEqual(self.client.get(self.releases_url).json(), [first.json()])
        self.assertEqual(self.alias_target(), self.collection(1))
        self.assertFalse(self.service.vectors.release_exists(self.org_id, 2))
        self.assertEqual(self.client.delete(f"{self.releases_url}/2").status_code, 404)
        self.assertEqual(self.client.post(f"{self.releases_url}/2/live").status_code, 404)
        self.assertEqual(self.publish()["number"], 3)

    def test_a_release_does_not_change_when_the_draft_does(self):
        self.upload("policy.md", POLICY)
        self.publish()
        self.upload("exchanges.md", EXCHANGES)
        self.assertEqual(self.filenames("draft"), ["exchanges.md", "policy.md"])
        self.assertEqual(self.filenames("r1"), ["policy.md"])
        self.assertEqual(self.filenames("live"), ["policy.md"])
        document = next(item for item in self.client.get(f"{self.base}/documents").json() if item["filename"] == "policy.md")
        self.assertEqual(self.client.delete(f"{self.base}/documents/{document['id']}").status_code, 204)
        self.assertEqual(self.filenames("draft"), ["exchanges.md"])
        self.assertEqual(self.filenames("r1"), ["policy.md"])

    def test_a_release_answers_with_the_settings_it_was_published_with(self):
        self.upload()
        self.publish()
        self.assertEqual(self.client.patch(f"{self.base}/settings", json={"chat_model": "test/newer"}).status_code, 200)
        self.chat("draft")
        self.assertEqual(self.provider.requests[-1][1]["model"], "test/newer")
        self.chat("r1")
        self.assertEqual(self.provider.requests[-1][1]["model"], PROVIDERS["openrouter"].default_model)

    def test_rollback_moves_the_alias_and_visitors_follow(self):
        self.upload("policy.md", POLICY)
        self.publish()
        self.upload("exchanges.md", EXCHANGES)
        second = self.publish()
        self.assertTrue(second["live"])
        self.assertEqual(self.filenames("live"), ["exchanges.md", "policy.md"])

        response = self.client.post(f"{self.releases_url}/1/live")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(response.json()["live"])
        self.assertEqual(self.alias_target(), self.collection(1))
        self.assertEqual([(item["number"], item["live"]) for item in self.client.get(self.releases_url).json()], [(2, False), (1, True)])
        self.assertEqual(self.filenames("live"), ["policy.md"])

        self.client.post(f"{self.releases_url}/2/live")
        self.assertEqual(self.alias_target(), self.collection(2))
        self.assertEqual(self.filenames("live"), ["exchanges.md", "policy.md"])

    def test_retention_removes_the_oldest_releases_when_publishing(self):
        self.service.retention = 2
        self.upload()
        for _ in range(3):
            self.publish()
        self.assertEqual([item["number"] for item in self.client.get(self.releases_url).json()], [3, 2])
        self.assertFalse(self.db.collection_exists(self.collection(1)))
        self.assertTrue(self.db.collection_exists(self.collection(2)))
        self.assertTrue(self.db.collection_exists(self.collection(3)))
        self.assertEqual(self.client.post(f"{self.releases_url}/1/live").status_code, 404)

    def test_retention_never_removes_the_live_release(self):
        self.upload()
        for _ in range(3):
            self.publish()
        self.client.post(f"{self.releases_url}/1/live")
        self.service.retention = 1
        self.service.prune(self.org_id)
        self.assertEqual([item["number"] for item in self.client.get(self.releases_url).json()], [3, 1])
        self.assertTrue(self.db.collection_exists(self.collection(1)))
        self.assertFalse(self.db.collection_exists(self.collection(2)))
        self.assertEqual(self.alias_target(), self.collection(1))

    def test_numbers_keep_growing_after_old_releases_are_removed(self):
        self.service.retention = 1
        self.upload()
        self.assertEqual([self.publish()["number"] for _ in range(3)], [1, 2, 3])
        self.assertEqual([item["number"] for item in self.client.get(self.releases_url).json()], [3])

    def test_publishing_needs_something_in_the_draft(self):
        response = self.client.post(self.releases_url)
        self.assertEqual((response.status_code, response.json()["detail"]), (409, "Add and index at least one source before publishing."))
        self.assertEqual(self.client.get(self.releases_url).json(), [])
        self.assertIsNone(self.alias_target())

    def test_a_failed_copy_leaves_no_release_behind(self):
        self.upload()
        from app.core.errors import ServiceError
        with patch.object(self.service.vectors.client, "scroll", side_effect=ServiceError(409, "Copy failed")):
            response = self.client.post(self.releases_url)
        self.assertFalse(self.service.vectors.release_exists(self.org_id, 1))
        self.assertEqual(response.status_code, 409, response.text)
        self.assertEqual(self.client.get(self.releases_url).json(), [])
        self.assertIsNone(self.alias_target())

    def test_targets_are_validated(self):
        self.upload()
        nothing = self.client.post(f"{self.base}/chat", json={"question": "How long?", "target": "live"})
        self.assertEqual((nothing.status_code, nothing.json()["detail"]), (409, "Nothing is published yet."))
        self.assertEqual(self.client.post(f"{self.base}/chat", json={"question": "How long?", "target": "r9"}).status_code, 404)
        self.publish()
        self.assertEqual(self.client.post(f"{self.base}/chat", json={"question": "How long?", "target": "r9"}).status_code, 404)
        self.assertEqual(self.client.post(f"{self.base}/chat", json={"question": "How long?", "target": "latest"}).status_code, 422)

    def test_changing_chunking_indexes_the_draft_again(self):
        text = (b"Returns are accepted within 30 days of purchase. " * 40)
        self.upload("policy.md", text)
        before = self.client.get(f"{self.base}/documents").json()[0]["chunk_count"]
        self.assertEqual(self.client.get(f"{self.base}/jobs").json()[0]["kind"], "ingest_file")

        response = self.client.patch(f"{self.base}/settings", json={"chat_model": "test/newer/model"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual([job["kind"] for job in self.client.get(f"{self.base}/jobs").json()], ["ingest_file"],
                         "a chat model change does not touch the index")

        response = self.client.patch(f"{self.base}/settings", json={"chunk_size": 500, "chunk_overlap": 50})
        self.assertEqual(response.status_code, 200, response.text)
        job = next(item for item in self.client.get(f"{self.base}/jobs").json() if item["kind"] == "reindex_draft")
        self.assertEqual(self.publish_ingestion.call_args.args[2], job["id"])
        # While the new chunking is not in the draft, publishing it would label old chunks with new settings.
        self.assertEqual(self.client.post(self.releases_url).status_code, 409)

        self.services.ingestion_jobs.execute(self.org_id, job["id"])
        job = next(item for item in self.client.get(f"{self.base}/jobs").json() if item["id"] == job["id"])
        self.assertEqual((job["status"], job["error"]), ("completed", None))
        after = self.client.get(f"{self.base}/documents").json()[0]
        self.assertGreater(after["chunk_count"], before)
        sizes = {point.payload["chunk_size"] for point in self.db.scroll(self.draft, limit=100)[0]}
        self.assertEqual(sizes, {500})
        self.assertEqual(self.db.count(self.draft).count, after["chunk_count"])
        self.assertEqual(self.publish()["settings"]["chunk_size"], 500)

    def test_changing_the_embedding_model_rebuilds_the_draft_with_the_new_vector_size(self):
        self.upload()
        self.assertEqual(self.db.get_collection(self.draft).config.params.vectors.size, 1536)
        self.client.patch(f"{self.base}/settings", json={"embedding_model": "openai/text-embedding-3-large"})
        job = next(item for item in self.client.get(f"{self.base}/jobs").json() if item["kind"] == "reindex_draft")
        self.services.ingestion_jobs.execute(self.org_id, job["id"])
        self.assertEqual(self.db.get_collection(self.draft).config.params.vectors.size, 3072)
        self.assertEqual(self.db.count(self.draft).count, 1)
        self.assertEqual(self.chat("draft")["citations"][0]["filename"], "policy.md")

    def test_a_second_settings_change_does_not_queue_a_second_reindex(self):
        self.upload()
        self.client.patch(f"{self.base}/settings", json={"chunk_size": 500, "chunk_overlap": 50})
        self.client.patch(f"{self.base}/settings", json={"chunk_size": 600})
        kinds = [item["kind"] for item in self.client.get(f"{self.base}/jobs").json()]
        self.assertEqual(kinds.count("reindex_draft"), 1)

    def test_settings_changed_during_reindex_queue_another_pass_before_publishing(self):
        self.upload()
        self.client.patch(f"{self.base}/settings", json={"chunk_size": 500, "chunk_overlap": 50})
        jobs = self.services.ingestion_jobs
        job_id = jobs.repository.queued_ids(self.org_id)[0]
        rebuild = jobs.reindex_document

        def change_settings(org_id, document, pipeline):
            self.assertEqual(pipeline.chunk_size, 500)
            changed = self.client.patch(f"{self.base}/settings", json={"chunk_size": 600})
            self.assertEqual(changed.status_code, 200)
            return rebuild(org_id, document, pipeline)

        with patch.object(jobs, "reindex_document", side_effect=change_settings):
            jobs.execute(self.org_id, job_id)

        self.assertEqual(jobs.repository.queued_ids(self.org_id), [job_id])
        self.assertEqual(self.client.post(self.releases_url).status_code, 409)
        jobs.execute(self.org_id, job_id)
        self.assertEqual(self.publish()["settings"]["chunk_size"], 600)
        self.assertEqual({point.payload["chunk_size"] for point in self.db.scroll(self.draft, limit=100)[0]}, {600})

    def test_a_failed_reindex_can_be_retried(self):
        self.upload()
        self.client.patch(f"{self.base}/settings", json={"chunk_size": 500, "chunk_overlap": 50})
        job = next(item for item in self.client.get(f"{self.base}/jobs").json() if item["kind"] == "reindex_draft")
        lock = self.service.vectors.corpus_lock(self.org_id)
        other = type(lock)(lock.path)  # another process holding the draft, such as a running evaluation
        other.acquire()
        try:
            self.services.ingestion_jobs.execute(self.org_id, job["id"])
        finally:
            other.release()
        failed = self.client.get(f"{self.base}/jobs").json()[0]
        self.assertEqual((failed["kind"], failed["status"]), ("reindex_draft", "failed"))
        self.assertEqual(self.client.post(self.releases_url).status_code, 409)

        retry = self.client.post(f"{self.base}/jobs/{job['id']}/retry")
        self.assertEqual(retry.status_code, 202, retry.text)
        self.services.ingestion_jobs.execute(self.org_id, job["id"])
        self.assertEqual(self.client.get(f"{self.base}/jobs").json()[0]["status"], "completed")
        self.assertEqual(self.client.post(self.releases_url).status_code, 201)


class ReleaseIsolationTests(AppTestCase):
    def test_organizations_have_separate_releases_and_aliases(self):
        other = self.create_org("Globex")
        self.upload("policy.md", POLICY)
        self.upload("globex.md", b"Globex sells anvils.", org_id=other)
        mine = self.client.post(f"{self.base}/releases").json()
        theirs = self.client.post(f"{self.base_of(other)}/releases").json()
        self.assertEqual((mine["number"], theirs["number"]), (1, 1))
        service = self.services.releases
        self.assertEqual(service.vectors.live_collection(self.org_id), f"org_{self.org_id}_r1")
        self.assertEqual(service.vectors.live_collection(other), f"org_{other}_r1")
        for org_id, name in ((self.org_id, "policy.md"), (other, "globex.md")):
            response = self.client.post(f"{self.base_of(org_id)}/chat", json={"question": "Who?", "target": "live"})
            self.assertEqual({p["filename"] for p in chat_result(response)["retrieval"]["passages"]}, {name})

    def test_deleting_a_release_is_scoped_to_the_organization(self):
        other = self.create_org("Globex")
        for org_id in (self.org_id, other):
            self.upload(org_id=org_id)
            for _ in range(2):
                self.client.post(f"{self.base_of(org_id)}/releases", json={"name": org_id})
        self.assertEqual(self.client.delete(f"{self.base}/releases/1").status_code, 204)
        self.assertEqual(self.client.delete(f"{self.base}/releases/1").status_code, 404)
        theirs = self.client.get(f"{self.base_of(other)}/releases").json()
        self.assertEqual([(item["number"], item["name"]) for item in theirs], [(2, other), (1, other)])
        self.assertTrue(self.services.releases.vectors.release_exists(other, 1))

    def test_a_release_number_of_another_organization_is_not_found(self):
        other = self.create_org("Globex")
        self.upload("globex.md", b"Globex sells anvils.", org_id=other)
        self.client.post(f"{self.base_of(other)}/releases")
        self.assertEqual(self.client.post(f"{self.base}/releases/1/live").status_code, 404)
        self.assertEqual(self.client.get(f"{self.base}/releases").json(), [])
        self.upload()
        self.assertEqual(self.client.post(f"{self.base}/chat", json={"question": "How long?", "target": "r1"}).status_code, 404)
