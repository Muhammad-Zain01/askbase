from celery import Celery

EVALUATION_TASK = "askbase.evaluate"
EVALUATION_QUEUE = "askbase.evaluations"
INGESTION_TASK = "askbase.ingest"
INGESTION_QUEUE = "askbase.ingestion"
CHANNEL_TASK = "askbase.deliver"
CHANNEL_QUEUE = "askbase.channels"


def create_celery(redis_url: str) -> Celery:
    app = Celery("askbase", broker=redis_url)
    app.conf.update(
        task_default_queue=EVALUATION_QUEUE,
        task_ignore_result=True,
        task_serializer="json",
        accept_content=["json"],
        worker_prefetch_multiplier=1,
        broker_connection_retry_on_startup=True,
        broker_transport_options={"socket_connect_timeout": 2, "socket_timeout": 2},
    )
    return app


def publish_evaluation(app: Celery, org_id: str, job_id: str) -> None:
    app.send_task(EVALUATION_TASK, args=(org_id, job_id), queue=EVALUATION_QUEUE, retry=False)


def publish_ingestion(app: Celery, org_id: str, job_id: str) -> None:
    app.send_task(INGESTION_TASK, args=(org_id, job_id), queue=INGESTION_QUEUE, retry=False)


def publish_delivery(app: Celery, org_id: str, delivery_id: str) -> None:
    app.send_task(CHANNEL_TASK, args=(org_id, delivery_id), queue=CHANNEL_QUEUE, retry=False)
