from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import event

from app.schemas.usage import Attempt, Charge, Quantities
from test_auth import AuthCase

NOW = datetime(2026, 12, 16, 12, tzinfo=timezone.utc)


class UsageDashboardTests(AuthCase):
    def setUp(self):
        super().setUp()
        self.url = self.base + "/dashboard/usage"

    def test_constant_cost_and_organization_scope(self):
        other = self.base_of(self.create_org("Empty"))
        assert self.client.get(self.url + "?days=0").status_code == 422
        counts = []
        def track(*args):
            counts.append(args[2])
        event.listen(self.services.engine, "before_cursor_execute", track)
        self.addCleanup(event.remove, self.services.engine, "before_cursor_execute", track)
        for size in (1, 100, 101, 1000):
            with self.database() as db:
                db.execute("""
                    insert into usage_attempts (org_id,id,parent_id,started_at,channel,operation,provider,
                        model,status,quantities,basis,amount,currency,revision,source)
                    select %s, md5(i::text)::uuid, gen_random_uuid(), now(), 'draft','answer','openrouter',
                           'custom-'||i, 'completed','{}','reported',0.000000000000000001,'credits','v1','provider'
                    from generate_series(1, %s) i on conflict do nothing
                """, (self.org_id, size))
            counts.clear()
            response = self.client.get(self.url + "?days=30")
            assert response.status_code == 200, response.text
            assert response.headers["cache-control"] == "no-store"
            assert len(counts) == 4
            data = response.json()
            assert data["tracking_since"].endswith("Z"), data["tracking_since"]
            assert data["total"]["reported"] == size
            assert len(data["models"]) == 1
            assert "custom-" not in response.text
            assert Decimal(data["total"]["amounts"][0]["reported"]) == Decimal("1e-18") * size
        assert self.client.get(other + "/dashboard/usage").json()["total"]["attempts"] == 0
        assert not self.provider.requests

    def test_midnight_mixed_currencies_uncertainty_and_withdrawals(self):
        recorder = self.services.usage
        with self.database() as db:
            db.execute("update usage_coverage set started_at=%s where org_id=%s", (NOW - timedelta(days=4), self.org_id))
        for i, basis in enumerate(("estimated", "reported", "free", "unpriced", "incomplete", "estimated")):
            call = Attempt(parent_id=uuid4(), started_at=NOW - timedelta(hours=12, seconds=i),
                           channel="draft", provider="local", operation="python")
            recorder.start(self.org_id, call)
            if basis == "incomplete":
                continue
            if basis == "reported":
                charge = Charge(basis=basis, revision="v1", source="provider", amount=Decimal("1.005"), currency="EUR")
            elif basis == "unpriced":
                charge = Charge(basis=basis)
            else:
                charge = Charge(basis=basis, revision=str(i) * 64, source="operator", unit="request", effective_from=NOW,
                                amount=Decimal(0 if basis == "free" else "0.0029"), currency="USD")
            recorder.finish(self.org_id, call.id, "completed", Quantities(), charge)
        recorder.prices = recorder.prices.model_copy(update={"withdrawn": frozenset(["5" * 64])})
        with patch("app.services.dashboard_service.utc_now", return_value=NOW):
            data = self.client.get(self.url).json()
        total = data["total"]
        assert total["attempts"] == total["local"] == 6
        assert [total[key] for key in ("reported", "estimated", "free", "unpriced", "incomplete", "withdrawn")] == [1]*6
        assert data["partial"]
        assert [r["attempts"] for r in data["daily"]] == [0, 0, 0, 0, 0, 5, 1]
        assert [a["currency"] for a in total["amounts"]] == ["EUR", "USD"]
        assert Decimal(total["amounts"][0]["reported"]) == Decimal("1.005")
        assert Decimal(total["amounts"][1]["estimated"]) == Decimal("0.0029")
        for dimension in ("operations", "channels", "providers", "models"):
            assert data[dimension][0]["amounts"] == total["amounts"]

    def test_admin_membership_downgrade_and_foreign_access(self):
        other = self.base_of(self.create_org("Foreign"))
        browser = self.browser()
        assert browser.get(self.url).status_code == 401
        admin = self.join("admin@example.org", "admin")
        assert admin.get(self.url).status_code == 200
        assert admin.get(other + "/dashboard/usage").status_code == 404
        member = self.join("member@example.org")
        assert member.get(self.url).status_code == 403
        with self.database() as db:
            db.execute("update memberships set role='member' where org_id=%s and role='admin'", (self.org_id,))
        assert admin.get(self.url).status_code == 403
        assert admin.get(self.base + "/dashboard").status_code == 200
        assert self.client.get(self.url).status_code == 200
        assert not self.provider.requests

    def test_broken_price_does_not_hide_other_activity_or_imply_free_work(self):
        with self.database() as db:
            db.execute("""
                insert into usage_attempts (org_id,id,parent_id,started_at,channel,operation,provider,
                                            status,quantities,basis,amount,currency,revision,source)
                values (%s,gen_random_uuid(),gen_random_uuid(),now(),'draft','answer','openrouter',
                        'completed','{}','reported',null,'USD','v1','provider')
            """, (self.org_id,))
        data = self.client.get(self.url).json()
        assert data["partial"]
        assert data["total"]["attempts"] == data["total"]["incomplete"] == 1
        assert data["total"]["amounts"] == []

    def test_recording_gap_remains_visible_without_attempts(self):
        with self.database() as db:
            db.execute("update usage_coverage set started_at=now()-interval '50 days' where org_id=%s", (self.org_id,))
        assert not self.client.get(self.url).json()["partial"]
        self.services.usage.repository.gap(self.org_id, datetime.now(timezone.utc))
        data = self.client.get(self.url).json()
        assert data["gap"] and data["partial"]
        assert data["total"]["attempts"] == 0
