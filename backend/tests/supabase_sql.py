"""Line protocol for the gateway test only. Run with an isolated, pre-provisioned database."""
import json
import os
import re
import sys

import psycopg
from psycopg.rows import dict_row

assert os.environ.get("ASKBASE_GATEWAY_TEST") == "isolated"
with psycopg.connect(os.environ["TEST_DATABASE_URL"], row_factory=dict_row) as db:
    for line in sys.stdin:
        sql, args = json.loads(line)
        pieces = re.findall(r"\$(\d+)", sql)
        try:
            cur = db.execute(re.sub(r"\$\d+", "%s", sql), [args[int(i)-1] for i in pieces])
            print(json.dumps(cur.fetchall() if cur.description else [], default=str), flush=True)
        except psycopg.Error as exc:
            print(json.dumps({"error": exc.sqlstate}), flush=True)
