"""Track visitor questions while the assistant is answering."""

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

CONSTRAINT = "ck_visitor_exchange_status"
COMPLETE = "status IN ('answered', 'conversation', 'no_answer')"
INCLUDING_PENDING = "status IN ('pending', 'answered', 'conversation', 'no_answer')"


def upgrade():
    with op.batch_alter_table("visitor_exchanges") as batch:
        batch.drop_constraint(CONSTRAINT, type_="check")
        batch.create_check_constraint(CONSTRAINT, INCLUDING_PENDING)


def downgrade():
    op.execute("DELETE FROM visitor_exchanges WHERE status = 'pending'")
    with op.batch_alter_table("visitor_exchanges") as batch:
        batch.drop_constraint(CONSTRAINT, type_="check")
        batch.create_check_constraint(CONSTRAINT, COMPLETE)
