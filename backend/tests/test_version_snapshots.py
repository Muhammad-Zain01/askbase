"""Versions are immutable settings over shared knowledge snapshots: names and notes, Save as new version, and the
life of a snapshot that several versions read."""
from concurrent.futures import ThreadPoolExecutor

from unittest.mock import MagicMock, patch

import pytest

from app.repositories.vector_repository import VectorRepository
from app.repositories.version_repository import VersionRepository
from support import chat_result
from test_version_pins import PinCase, patch_search



@pytest.mark.parametrize("read", [
    lambda vectors, knowledge: vectors.has_documents("org", knowledge),
    lambda vectors, knowledge: vectors.search("org", knowledge, [0.0], 1),
    lambda vectors, knowledge: vectors.passages("org", knowledge),
])
def test_a_missing_snapshot_is_never_read_as_the_draft(tmp_path, read):
    """`VersionRepository.snapshot_of` returns None for a deleted version. Reading that must fail, not fall back to the draft."""
    client = MagicMock()
    client.count.return_value.count = 1
    client.scroll.return_value = ([], None)
    vectors = VectorRepository(client, tmp_path, 10)
    for missing in (None, True, "s1", 1.5):
        with pytest.raises(ValueError):
            read(vectors, missing)
    client.query_points.assert_not_called()
    client.collection_exists.assert_not_called()
    read(vectors, "draft")
    read(vectors, 3)
    assert client.method_calls, "the draft and a snapshot number are still read"


COLUMNS = "id, org_id, name, note, number, snapshot, settings::text, point_count, created_at, tools::text"


class SnapshotCase(PinCase):
    @property
    def versions_url(self):
        return f"{self.base}/versions"

    def create(self, name, org_id=None, **fields):
        return self.client.post(f"{self.base_of(org_id or self.org_id)}/versions", json={"name": name, **fields})

    def save(self, number, name, org_id=None, note=None, settings=None, **overrides):
        body = {"from_version": number, "settings": {**(settings or {}), **overrides} or None}
        return self.create(name, org_id, **body, **({"note": note} if note else {}))

    def listing(self, org_id=None):
        return self.client.get(f"{self.base_of(org_id or self.org_id)}/versions").json()

    def row(self, number, org_id=None):
        with self.database() as db:
            return db.execute(f"select {COLUMNS} from versions where org_id = %s and number = %s",
                              (org_id or self.org_id, number)).fetchone()

    def collections(self, org_id=None):
        prefix = f"org_{org_id or self.org_id}_s"
        return sorted(item.name for item in self.services.vectors.client.get_collections().collections
                      if item.name.startswith(prefix))

    def ask(self, org_id=None):
        response = self.web(org_id)
        self.assertEqual(response.status_code, 200, response.text)
        return chat_result(response)


class NameTests(SnapshotCase):
    def test_a_version_needs_a_name_and_names_are_unique_within_an_organization(self):
        self.upload()
        other = self.create_org("Globex")
        self.upload(org_id=other)
        self.assertEqual(self.client.post(self.versions_url).status_code, 422)
        for body in ({}, {"name": ""}, {"name": "   "}, {"name": None}, {"name": "x" * 81}, {"note": "no name"}):
            self.assertEqual(self.client.post(self.versions_url, json=body).status_code, 422, body)
        self.assertEqual(self.listing(), [])
        self.assertEqual(self.create("  Handbook  ").json()["name"], "Handbook")
        duplicate = self.create("Handbook")
        self.assertEqual((duplicate.status_code, duplicate.json()["detail"]),
                         (409, "A version with this name already exists."))
        self.assertEqual(self.create("Handbook", other).status_code, 201, "another organization may use the name")
        self.assertEqual([item["number"] for item in self.listing()], [1])

    def test_a_refused_name_does_not_use_up_a_number_or_leave_a_collection(self):
        self.upload()
        self.assertEqual(self.create("One").status_code, 201)
        self.assertEqual(self.create("One").status_code, 409)
        self.assertEqual(self.save(1, "One").status_code, 409)
        self.assertEqual(self.collections(), [f"org_{self.org_id}_s1"])
        self.assertEqual(self.create("Two").json()["number"], 2)

    def test_the_note_is_optional_and_length_capped(self):
        self.upload()
        self.assertEqual(self.create("Plain").json()["note"], None)
        self.assertEqual(self.create("Noted", note="  Before the pricing change  ").json()["note"],
                         "Before the pricing change")
        self.assertEqual(self.create("Long", note="x" * 501).status_code, 422)


class RenameTests(SnapshotCase):
    def test_only_the_name_and_note_can_change_and_the_row_is_otherwise_untouched(self):
        self.upload()
        self.create("First", note="Original")
        before = self.row(1)
        url = f"{self.versions_url}/1"
        for body in ({"settings": {"top_k": 9}}, {"top_k": 9}, {"snapshot": 7}, {"number": 9}, {"point_count": 0},
                     {"created_at": "x"}, {"id": "other"}, {"in_use": False}, {"name": "Renamed", "snapshot": 7}):
            self.assertEqual(self.client.patch(url, json=body).status_code, 422, body)
        self.assertEqual(self.row(1), before, "refused requests change nothing, not even the name")
        for body in ({}, {"name": None}, {"name": "  "}, {"name": "x" * 81}, {"note": "x" * 501}):
            self.assertEqual(self.client.patch(url, json=body).status_code, 422, body)
        self.assertEqual(self.row(1), before)

        renamed = self.client.patch(url, json={"name": "  Renamed  ", "note": "Updated"})
        self.assertEqual((renamed.status_code, renamed.json()["name"], renamed.json()["note"]), (200, "Renamed", "Updated"))
        after = self.row(1)
        self.assertEqual((after[2], after[3]), ("Renamed", "Updated"))
        self.assertEqual(after[:2] + after[4:], before[:2] + before[4:], "everything but name and note is byte-identical")

        self.assertEqual(self.client.patch(url, json={"note": None}).json()["note"], None)
        self.assertEqual(self.row(1)[2], "Renamed", "leaving the name out keeps it")

    def test_a_name_in_use_is_refused_and_the_same_name_is_not_a_conflict_with_itself(self):
        self.upload()
        self.create("One")
        self.create("Two")
        self.assertEqual(self.client.patch(f"{self.versions_url}/2", json={"name": "One"}).status_code, 409)
        self.assertEqual(self.client.patch(f"{self.versions_url}/2", json={"name": "Two", "note": "same"}).status_code, 200)
        self.assertEqual(self.row(2)[2], "Two")

    def test_another_organizations_version_cannot_be_renamed(self):
        other = self.create_org("Globex")
        self.upload(org_id=other)
        self.create("Theirs", other)
        before = self.row(1, other)
        self.assertEqual(self.client.patch(f"{self.versions_url}/1", json={"name": "Mine"}).status_code, 404)
        self.assertEqual(self.row(1, other), before)

    def test_the_repository_changes_nothing_but_the_name_and_note(self):
        repository = self.services.versions.repository
        for changes in ({}, {"snapshot": 2}, {"name": "x", "settings": {}}, {"point_count": 1}):
            with pytest.raises(ValueError):
                repository.describe(self.org_id, 1, changes)
        public = {name for name in dir(VersionRepository) if not name.startswith("_")}
        assert {name for name in public if "update" in name or "set_" in name or "replace" in name} == {"replace_tools"}


class SaveAsNewVersionTests(SnapshotCase):
    def test_a_saved_version_shares_the_snapshot_and_writes_nothing_to_qdrant(self):
        self.go_live()
        before = self.collections()
        original = self.listing()[0]
        self.provider.requests.clear()
        response = self.save(1, "Fewer passages", top_k=2, instructions="Be brief.")
        self.assertEqual(response.status_code, 201, response.text)
        saved = response.json()
        self.assertEqual((saved["number"], saved["snapshot"], saved["point_count"]), (2, 1, original["point_count"]))
        self.assertEqual((saved["settings"]["top_k"], saved["settings"]["instructions"]), (2, "Be brief."))
        self.assertEqual({k: v for k, v in saved["settings"].items() if k not in ("top_k", "instructions")},
                         {k: v for k, v in original["settings"].items() if k not in ("top_k", "instructions")})
        self.assertEqual(self.collections(), before, "no collection is created")
        self.assertEqual(self.provider.requests, [], "nothing is embedded")
        self.assertEqual(self.listing()[1], {**original, "in_use": False}, "the source version is unchanged")

    def test_it_becomes_the_latest_so_followers_move_and_a_pinned_channel_stays(self):
        self.go_live()
        self.create("Second")
        self.pin("web", 1)
        self.assertEqual(chat_result(self.web())["version"], 1)
        self.assertEqual(self.save(1, "Saved from v1").json()["number"], 3)
        self.assertEqual(self.channel("web")["version"], 1)
        self.assertEqual(chat_result(self.web())["version"], 1, "the pinned channel stays")
        self.assertEqual(self.channel("api")["version"], 3, "a channel following latest serves the new version")
        self.assertEqual(self.save(2, "Saved from v2").json()["number"], 4)
        self.assertEqual(self.channel("api")["version"], 4)

    def test_a_new_version_answers_with_its_own_settings_over_the_shared_knowledge(self):
        self.go_live()
        self.save(1, "Other model", chat_model="test/newer")
        self.pin("web", 2)
        self.ask()
        self.assertEqual(self.provider.requests[-1][1]["model"], "test/newer")
        self.pin("web", 1)
        self.ask()
        self.assertNotEqual(self.provider.requests[-1][1]["model"], "test/newer")

    def test_the_embedding_model_and_chunking_belong_to_the_snapshot(self):
        self.go_live()
        settings = self.listing()[0]["settings"]
        collections = self.collections()
        for change in ({"embedding_model": "openai/text-embedding-3-large"}, {"chunk_size": settings["chunk_size"] + 100},
                       {"chunk_overlap": settings["chunk_overlap"] + 1}, {"provider": "openai"}):
            response = self.save(1, "Refused", settings=change)
            self.assertEqual(response.status_code, 409, change)
            self.assertIn("Publish", response.json()["detail"])
        self.assertEqual(self.save(1, "Same chunking", settings={"chunk_size": settings["chunk_size"]}).status_code, 201)
        self.assertEqual([item["number"] for item in self.listing()], [2, 1], "a refusal creates nothing")
        self.assertEqual(self.collections(), collections)

    def test_invalid_requests_are_refused_without_a_new_version(self):
        self.go_live()
        self.assertEqual(self.save(1, "Bad model", settings={"chat_model": "not a model"}).status_code, 422)
        self.assertEqual(self.save(1, "Bad top_k", settings={"top_k": 0}).status_code, 422)
        self.assertEqual(self.save(1, "Extra", settings={"embedding_slot": "primary"}).status_code, 422)
        self.assertEqual(self.save(9, "Missing").status_code, 404)
        self.assertEqual(self.create("Draft with settings", settings={"top_k": 3}).status_code, 422,
                         "publishing the Draft uses the Draft's settings")
        self.assertEqual([item["number"] for item in self.listing()], [1])

    def test_a_version_in_another_organization_is_not_found(self):
        other = self.create_org("Globex")
        self.go_live(other)
        self.assertEqual(self.save(1, "Mine").status_code, 404, "this organization has no version 1 yet")
        self.go_live()
        theirs = self.collections(other)
        self.assertEqual(self.save(1, "Mine", top_k=1).status_code, 201)
        self.assertEqual(self.collections(other), theirs)
        self.assertEqual(len(self.listing(other)), 1)

    def test_numbers_come_from_the_organization_counter_and_are_never_reused(self):
        self.go_live()
        self.save(1, "Two")
        self.pin("web", 1)
        self.pin("api", 1)
        self.assertEqual(self.client.delete(f"{self.versions_url}/2").status_code, 204)
        self.assertEqual(self.save(1, "Three").json()["number"], 3)
        self.assertEqual(self.create("Four").json()["number"], 4)


class SharedSnapshotTests(SnapshotCase):
    def shared(self):
        """v1 publishes snapshot 1; v2 and v3 are saved from it; v4 is a new publication, so v1-v3 are not latest."""
        self.go_live()
        self.assertEqual(self.save(1, "Two").status_code, 201)
        self.assertEqual(self.save(1, "Three").status_code, 201)
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        self.assertEqual(self.create("Four").json()["snapshot"], 4)

    def test_the_collection_stays_until_the_last_version_using_it_is_deleted(self):
        self.shared()
        name = f"org_{self.org_id}_s1"
        self.assertEqual(self.collections(), [name, f"org_{self.org_id}_s4"])
        self.assertEqual(self.client.delete(f"{self.versions_url}/1").status_code, 204)
        self.assertIn(name, self.collections())
        self.pin("web", 2)
        self.assertEqual(chat_result(self.web())["version"], 2, "version 2 still answers from the shared snapshot")
        self.pin("web", None)
        self.assertEqual(self.client.delete(f"{self.versions_url}/2").status_code, 204)
        self.assertIn(name, self.collections())
        self.assertEqual(self.client.delete(f"{self.versions_url}/3").status_code, 204)
        self.assertNotIn(name, self.collections())
        self.assertEqual(self.collections(), [f"org_{self.org_id}_s4"])

    def test_deleting_the_last_version_waits_for_a_turn_reading_the_snapshot(self):
        self.shared()
        self.assertEqual(self.client.delete(f"{self.versions_url}/1").status_code, 204)
        self.assertEqual(self.client.delete(f"{self.versions_url}/3").status_code, 204)
        self.pin("web", 2)
        vectors = self.services.vectors
        entered, resume, paused = self.pause_before(vectors, "search")
        with patch_search(vectors, paused), ThreadPoolExecutor(2) as pool:
            turn = pool.submit(self.web)
            self.assertTrue(entered.wait(5), "the turn holds the version lock")
            self.assertEqual(self.pin("web", None).status_code, 200)
            removal = pool.submit(self.client.delete, f"{self.versions_url}/2")
            self.assertRaises(TimeoutError, removal.result, 0.7)
            self.assertTrue(vectors.snapshot_exists(self.org_id, 1), "the delete has not removed it under the turn")
            self.assertEqual(self.row(2)[4], 2, "nor the row")
            resume.set()
            response, removed = turn.result(15), removal.result(15)
        self.assertEqual(chat_result(response)["version"], 2)
        self.assertEqual(removed.status_code, 204)
        self.assertFalse(vectors.snapshot_exists(self.org_id, 1))

    def test_retention_counts_versions_and_keeps_a_snapshot_a_kept_version_reads(self):
        self.go_live()
        self.services.versions.retention = 2
        self.save(1, "Two")
        self.save(1, "Three")
        self.assertEqual([item["number"] for item in self.listing()], [3, 2])
        self.assertEqual(self.collections(), [f"org_{self.org_id}_s1"])
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        self.create("Four")
        self.assertEqual([item["number"] for item in self.listing()], [4, 3])
        self.assertEqual(self.collections(), [f"org_{self.org_id}_s1", f"org_{self.org_id}_s4"])

    def test_a_version_in_use_is_neither_deleted_nor_pruned_even_when_it_shares(self):
        self.shared()
        self.pin("web", 2)
        self.assertEqual(self.client.delete(f"{self.versions_url}/2").status_code, 409)
        self.services.versions.retention = 1
        self.services.versions.prune(self.org_id)
        self.assertEqual([item["number"] for item in self.listing()], [4, 2])
        self.assertIn(f"org_{self.org_id}_s1", self.collections())

    def test_delete_waits_for_a_history_passage_reading_the_last_reference(self):
        self.go_live()
        exchange = self.ask()
        self.assertEqual(self.create("Next").status_code, 201)
        url = f"{self.base}/visitors/{exchange['id']}/sources/0"
        vectors = self.services.vectors
        entered, resume, paused = self.pause_before(vectors, "passage_text")
        with patch.object(vectors, "passage_text", paused), ThreadPoolExecutor(2) as pool:
            passage = pool.submit(self.client.get, url)
            try:
                self.assertTrue(entered.wait(5))
                removal = pool.submit(self.client.delete, f"{self.versions_url}/1")
                self.assertRaises(TimeoutError, removal.result, 0.7)
                self.assertTrue(vectors.snapshot_exists(self.org_id, 1))
            finally:
                resume.set()
            self.assertEqual(passage.result(15).json(), {"text": "Returns are accepted within 30 days."})
            self.assertEqual(removal.result(15).status_code, 204)
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_source_passages_load_through_the_versions_snapshot(self):
        self.go_live()
        self.save(1, "Two")
        self.pin("web", 2)
        exchange = self.ask()
        self.assertEqual(exchange["version"], 2)
        url = f"{self.base}/visitors/{exchange['id']}/sources/0"
        self.assertEqual(self.client.get(url).json(), {"text": "Returns are accepted within 30 days."})
        self.pin("web", None)
        self.assertEqual(self.client.delete(f"{self.versions_url}/1").status_code, 204)
        self.assertEqual(self.client.get(url).json(), {"text": "Returns are accepted within 30 days."},
                         "version 2 keeps the snapshot version 1 made")
        self.upload("exchanges.md", b"Exchanges are accepted within seven days.")
        self.create("Three")
        self.assertEqual(self.client.delete(f"{self.versions_url}/2").status_code, 204)
        self.assertEqual(self.client.get(url).status_code, 404)


class InterruptedPublishTests(SnapshotCase):
    def test_the_next_publish_removes_an_unrecorded_collection_and_never_a_recorded_one(self):
        self.upload()
        self.create("One")
        vectors = self.services.vectors
        vectors.publish_snapshot(self.org_id, 2)  # a crash after the copy and before the row
        self.assertTrue(vectors.snapshot_exists(self.org_id, 2))
        self.assertEqual(self.create("Two").status_code, 201)
        self.assertEqual(self.row(2)[5], 2)
        self.assertEqual(vectors.client.count(f"org_{self.org_id}_s2").count, 1, "a complete, recorded copy")
        # Corrupt the counter so the next number names a recorded snapshot: it is refused and nothing is deleted.
        with self.database() as db:
            db.execute("update organizations set last_version_number = 1 where id = %s", (self.org_id,))
        refused = self.create("Three")
        self.assertEqual((refused.status_code, refused.json()["detail"]), (409, "Version numbering is inconsistent."))
        self.assertTrue(vectors.snapshot_exists(self.org_id, 2))
        self.assertEqual(self.row(2)[2], "Two")

    def test_publish_recovers_orphans_even_when_a_save_used_the_interrupted_number(self):
        self.upload()
        self.create("One")
        vectors = self.services.vectors
        vectors.publish_snapshot(self.org_id, 2)
        self.save(1, "Two")
        self.assertTrue(vectors.snapshot_exists(self.org_id, 2), "Save must not write to Qdrant")
        self.assertEqual(self.create("Three").status_code, 201)
        self.assertEqual(self.collections(), [f"org_{self.org_id}_s1", f"org_{self.org_id}_s3"])
