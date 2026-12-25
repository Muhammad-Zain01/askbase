"""The provider's ids of a sent reply, so a failure it reports later finds the message."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "pg_0023"
down_revision = "pg_0022"
branch_labels = depends_on = None


def upgrade():
    op.add_column("channel_deliveries", sa.Column("message_ids", JSONB))
    op.create_index("ix_channel_deliveries_message_ids", "channel_deliveries", ["message_ids"], postgresql_using="gin",
                    postgresql_ops={"message_ids": "jsonb_path_ops"})
    op.create_index("ix_channel_deliveries_org_exchange", "channel_deliveries", ["org_id", "exchange_id"])


def downgrade():
    op.drop_index("ix_channel_deliveries_org_exchange", "channel_deliveries")
    op.drop_index("ix_channel_deliveries_message_ids", "channel_deliveries")
    op.drop_column("channel_deliveries", "message_ids")
