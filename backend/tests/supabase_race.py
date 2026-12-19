"""Exercise two competing reservations in an explicitly provisioned, disposable cluster."""
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import psycopg


def run():
    if os.getenv("ASKBASE_GATEWAY_TEST") != "isolated":
        raise RuntimeError("Run only with disposable templates installed.")
    url = os.environ["TEST_DATABASE_URL"]
    code = uuid4().hex
    barrier = Barrier(2)
    with psycopg.connect(url, autocommit=True) as owner:
        owner.execute("insert into askbase.slots(code, starts_at) values (%s, now()+interval '1 day')", (code,))

        def book(number):
            with psycopg.connect(url) as db:
                db.execute("set local role askbase_gateway")
                db.execute("set local statement_timeout='4s'")
                barrier.wait(timeout=5)
                return db.execute("select reference from askbase.reserve_slot(%s,%s)",
                                  (code, f"test-{number}@example.invalid")).fetchone()

        with ThreadPoolExecutor(max_workers=2) as pool:
            attempts = list(pool.map(book, range(2)))
        assert attempts.count(None) == 1
        winner = 1 - attempts.index(None)
        assert owner.execute("select confirmation, contact from askbase.slots where code=%s", (code,)).fetchone() == (
            attempts[winner][0], f"test-{winner}@example.invalid")
        print("Competing reservations returned one stored confirmation.")


if __name__ == "__main__":
    run()
