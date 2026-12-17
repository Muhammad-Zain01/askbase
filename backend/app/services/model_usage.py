"""Observe each non-streaming SDK send, including independent SDK and Instructor retries."""

import json
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

import httpx2
from openai import DefaultAsyncHttpxClient, DefaultHttpxClient

from app.core.providers import ProviderId
from app.schemas.usage import Operation, model_usage
from app.services.usage_pricing import reported_cost
from app.services.usage_service import Dispatch, Scope, measure, measure_async


def observe(dispatch: Dispatch, request: httpx2.Request, response: httpx2.Response) -> None:
    dispatch.response(response.status_code)
    texts = None
    if dispatch.attempt.operation.startswith("embed_"):
        inputs = json.loads(request.content).get("input")
        if isinstance(inputs, list):
            texts = len(inputs)
    try:
        payload = json.loads(response.content, parse_float=Decimal)
    except (ValueError, InvalidOperation, RecursionError):
        payload = None
    usage = payload.get("usage") if isinstance(payload, dict) else None
    dispatch.quantities = model_usage(usage, texts=texts)
    dispatch.receipt = reported_cost(dispatch.attempt.provider, usage)


@dataclass(frozen=True)
class ModelCall:
    scope: Scope
    provider: ProviderId
    operation: Operation
    model: str


class ModelClient(DefaultHttpxClient):
    def __init__(self, call: ModelCall):
        super().__init__()
        self.call = call

    def send(self, request: httpx2.Request, **kwargs) -> httpx2.Response:
        call = self.call
        with measure(call.provider, call.operation, scope=call.scope, model=call.model) as dispatch:
            response = super().send(request, **kwargs)
            response.read()
            observe(dispatch, request, response)
            return response


class AsyncModelClient(DefaultAsyncHttpxClient):
    def __init__(self, call: ModelCall):
        super().__init__()
        self.call = call

    async def send(self, request: httpx2.Request, **kwargs) -> httpx2.Response:
        call = self.call
        async with measure_async(call.provider, call.operation, scope=call.scope, model=call.model) as dispatch:
            response = await super().send(request, **kwargs)
            await response.aread()
            observe(dispatch, request, response)
            return response
