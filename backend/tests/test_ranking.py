"""Exercise ranking through the model transport, real Qdrant and saved retrieval trace."""
from unittest.mock import patch

from support import AppTestCase, chat_result, embedding


class RankingTests(AppTestCase):
    def test_ranking_follows_embedded_text_and_isolated_draft(self):
        other = self.create_org("Other")
        self.upload("foreign.md", b"warranty", org_id=other)
        self.upload("policy.md", b"warranty coverage")
        self.upload("shipping.md", b"shipping time")

        def ranked(query: str) -> list[str]:
            result = chat_result(self.client.post(self.base + "/chat", json={"question": query}))
            passages = result["retrieval"]["passages"]
            assert [p["rank"] for p in passages] == [1, 2]
            assert passages[0]["score"] > passages[1]["score"]
            return [p["filename"] for p in passages]

        assert ranked("warranty") == ["policy.md", "shipping.md"]
        assert ranked("shipping") == ["shipping.md", "policy.md"]

        # Reverse the two stored vectors, leaving filenames and passage text untouched.
        def swapped(text: str, dimensions: int) -> list[float]:
            other_text = {"shipping time": "warranty coverage", "warranty coverage": "shipping time"}
            return embedding(other_text[text], dimensions)

        with patch("support.embedding", swapped):
            self.upload("policy.md", b"warranty coverage")
            self.upload("shipping.md", b"shipping time")
        assert ranked("warranty") == ["shipping.md", "policy.md"]
