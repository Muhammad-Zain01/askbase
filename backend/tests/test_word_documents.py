import json

import pytest

from app.core.errors import ServiceError
from app.services.document_service import extract_pages
from support import AppTestCase, call, chat_result, final
from word_fixture import paragraph, word


def test_word_preserves_runs_and_table_cells():
    data = word('<w:p><w:r><w:t>Return </w:t></w:r><w:r><w:t>policy</w:t></w:r></w:p>'
                f'<w:tbl><w:tr><w:tc>{paragraph("Standard")}</w:tc><w:tc>{paragraph("30 days")}</w:tc></w:tr></w:tbl>')
    assert list(extract_pages("Policy.DOCX", data)) == [(None, "Return policy\nStandard\n30 days")]


@pytest.mark.parametrize("data", [
    word("<w:p>" * 130 + "</w:p>" * 130),
    b"corrupt", word("<w:p>"), word(paragraph("&unsafe;"), '<!DOCTYPE root [<!ENTITY unsafe "text">]>'),
    word(paragraph("a" * (9 * 1024 * 1024))),
])
def test_invalid_word_document_is_rejected(data):
    with pytest.raises(ServiceError) as caught:
        list(extract_pages("bad.docx", data))
    assert caught.value.status_code in (413, 422)


class WordSearchTests(AppTestCase):
    def test_real_retrieval_over_different_policies_and_tenants(self):
        other = self.create_org("Another team")
        for org_id, days in [(self.org_id, 30), (other, 45)]:
            data = word(paragraph(f"Returns are accepted within {days} days."))
            assert self.upload("returns.docx", data, org_id=org_id).status_code == 202
            assert self.upload("shipping.md", b"Shipping to Canada takes seven business days.", org_id=org_id).status_code == 202
        for org_id, days in [(self.org_id, 30), (other, 45)]:
            url = self.base_of(org_id) + "/chat"
            reply = chat_result(self.client.post(url, json={"question": "How long are returns accepted?"}))
            assert reply["answer"].startswith(f"{days} days.")
            assert reply["citations"][0]["filename"] == "returns.docx"
            assert f"within {days} days" in reply["citations"][0]["text"]

        question = "How long does shipping to Canada take?"
        self.provider.scripts[question] = [call("retrieve_knowledge", query=question), final("Seven business days. [1]", [1])]
        reply = chat_result(self.client.post(self.base + "/chat", json={"question": question}))
        assert reply["citations"][0]["filename"] == "shipping.md"
        assert "seven business days" in reply["citations"][0]["text"]

    def test_demo_questions_keep_capabilities_evidence_and_abstention_distinct(self):
        self.upload("policy.docx", word(paragraph("Returns are accepted within 30 days.")))
        self.upload("shipping.txt", b"Shipping to Canada takes seven business days.")
        intro = "What can you help me with?"
        follow_up = "What about after 45 days?"
        missing = "Do you offer gift wrapping?"
        # The model is scripted. The session, tool calls, returned passages and statuses are real.
        self.provider.scripts[intro] = [{"role": "assistant", "content": json.dumps({
            "kind": "conversation", "intent": "capabilities", "answer": "", "citation_ids": [],
        })}]
        self.provider.scripts[follow_up] = [
            call("retrieve_knowledge", query="How long are returns accepted?"),
            final("45 days is outside the 30-day return window. [1]", [1]),
        ]
        self.provider.scripts[missing] = [
            call("retrieve_knowledge", query=missing), final("No evidence.", [], "insufficient_information"),
        ]

        def ask(question, session=None):
            return chat_result(self.client.post(self.base + "/chat", json={"session_id": session, "question": question}))

        greeting = ask(intro)
        assert greeting["status"] == "conversation" and not greeting["citations"]
        assert "indexed knowledge" in greeting["answer"] and "30 days" not in greeting["answer"]
        session = greeting["session_id"]
        assert ask("How long are returns accepted?", session)["answer"].startswith("30 days.")
        policy = ask(follow_up, session)
        assert policy["status"] == "answered" and policy["citations"][0]["filename"] == "policy.docx"
        assert "within 30 days" in policy["citations"][0]["text"]
        unknown = ask(missing, session)
        assert unknown["status"] == "no_answer" and not unknown["citations"]

    def test_unsupported_and_empty_word_uploads(self):
        assert self.upload("old.doc", b"old").status_code == 415
        assert self.upload("empty.docx", word("<w:p/>")).status_code == 202
        doc, = self.client.get(self.base + "/documents").json()
        assert doc["status"] == "failed"
        assert doc["chunk_count"] == 0
