#!/usr/bin/env python3
"""tree_eval 业务方 Agent 零依赖 Python 接入层（Python 3.10+ 标准库实现）。

核心设计约束：
1. 零第三方依赖：仅使用 urllib / contextvars / concurrent.futures / threading 等标准库；
2. 零污染业务返回值：装饰器与生成记录器仅在旁路采集 Span，原样透传业务函数入参与返回值；
3. 原生对接 v4 events_only 协议：通过 POST /api/public/otel/v1/traces（携带 x-langfuse-ingestion-version: 4）
   上报三节点调用链与 6 项实验绑定属性，并提供四项证据链自动体检函数 diagnose_trace()。
"""
from __future__ import annotations

import asyncio
import atexit
import base64
import concurrent.futures
import contextvars
import datetime
import functools
import inspect
import json
import os
import queue
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Dict, Iterable, List, Optional

_ACTIVE_TRACE: contextvars.ContextVar[Optional[Dict[str, Any]]] = contextvars.ContextVar(
    "tree_eval_active_trace", default=None
)
_CURRENT_SPAN_ID: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar(
    "tree_eval_current_span_id", default=None
)
_LAST_TRACE_ID: Optional[str] = None


def get_last_trace_id() -> Optional[str]:
    return _LAST_TRACE_ID


_RE_BEARER_SECRET = re.compile(r"\bBearer\s+[A-Za-z0-9._~+/=-]{8,}", re.IGNORECASE)
_RE_SK_SECRET = re.compile(r"\bsk-[A-Za-z0-9_-]{12,}\b")
_RE_GH_SECRET = re.compile(r"\bgh[opsu]_[A-Za-z0-9_]{12,}\b")
_RE_GHPAT_SECRET = re.compile(r"\bgithub_pat_[A-Za-z0-9_]{12,}\b")


def _redact_secrets(text: str) -> str:
    if not text:
        return ""
    masked = _RE_BEARER_SECRET.sub("[REDACTED]", text)
    masked = _RE_SK_SECRET.sub("[REDACTED]", masked)
    masked = _RE_GH_SECRET.sub("[REDACTED]", masked)
    masked = _RE_GHPAT_SECRET.sub("[REDACTED]", masked)
    return masked


def _serialize_payload(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return _redact_secrets(value)
    try:
        return _redact_secrets(json.dumps(value, ensure_ascii=False, default=str))
    except Exception:
        return _redact_secrets(str(value))


def _ns_to_iso(ns: int) -> str:
    dt = datetime.datetime.fromtimestamp(int(ns) / 1_000_000_000, tz=datetime.timezone.utc)
    return dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _kv_str(key: str, value: Any) -> Optional[Dict[str, Any]]:
    if value is None:
        return None
    text = value if isinstance(value, str) else _serialize_payload(value)
    return {"key": key, "value": {"stringValue": text}}


def _kv_int(key: str, value: int) -> Dict[str, Any]:
    return {"key": key, "value": {"intValue": int(value)}}


class TreeEvalClient:
    """面向 :4180 网关的轻量 OTel v4 + Public API 客户端。"""

    def __init__(
        self,
        host: Optional[str] = None,
        public_key: Optional[str] = None,
        secret_key: Optional[str] = None,
        service_name: Optional[str] = None,
        environment: Optional[str] = None,
        async_flush: bool = True,
    ) -> None:
        self.host = (host or os.getenv("TREE_EVAL_HOST") or "http://localhost:4180").rstrip("/")
        self.public_key = public_key or os.getenv("TREE_EVAL_PUBLIC_KEY") or ""
        self.secret_key = secret_key or os.getenv("TREE_EVAL_SECRET_KEY") or ""
        self.service_name = service_name or os.getenv("TREE_EVAL_SERVICE_NAME") or "business-agent-py"
        self.environment = environment or os.getenv("TREE_EVAL_ENVIRONMENT") or "default"
        self.async_flush = async_flush
        self._queue: "queue.Queue[Optional[List[Dict[str, Any]]]]" = queue.Queue()
        self._worker_lock = threading.Lock()
        self._worker: Optional[threading.Thread] = None

    def _ensure_worker(self) -> None:
        if self._worker is not None and self._worker.is_alive():
            return
        with self._worker_lock:
            if self._worker is not None and self._worker.is_alive():
                return
            self._worker = threading.Thread(target=self._BackgroundLoop, name="tree-eval-flush", daemon=True)
            self._worker.start()

    def _BackgroundLoop(self) -> None:
        while True:
            spans = self._queue.get()
            try:
                if spans:
                    self._send_spans_sync(spans)
            except Exception:
                # 旁路观测异常严禁反向中断业务主流程
                pass
            finally:
                self._queue.task_done()

    def _auth_header(self) -> str:
        pk = self.public_key or os.getenv("TREE_EVAL_PUBLIC_KEY") or ""
        sk = self.secret_key or os.getenv("TREE_EVAL_SECRET_KEY") or ""
        raw = f"{pk}:{sk}".encode("utf-8")
        return "Basic " + base64.b64encode(raw).decode("ascii")

    def _resolved_host(self) -> str:
        return (os.getenv("TREE_EVAL_HOST") or self.host or "http://localhost:4180").rstrip("/")

    def request_json(
        self,
        method: str,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        extra_headers: Optional[Dict[str, str]] = None,
        timeout_sec: float = 20.0,
    ) -> Any:
        url = self._resolved_host() + path
        headers: Dict[str, str] = {
            "Authorization": self._auth_header(),
            "Accept": "application/json",
        }
        data: Optional[bytes] = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        if extra_headers:
            headers.update(extra_headers)
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                return json.loads(raw) if raw.strip() else {}
        except urllib.error.HTTPError as err:
            detail = err.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"tree_eval API {method} {path} HTTP {err.code}: {detail[:300]}") from err

    def _send_spans_sync(self, spans: List[Dict[str, Any]]) -> None:
        if not spans:
            return
        payload = {
            "resourceSpans": [
                {
                    "resource": {"attributes": [_kv_str("service.name", self.service_name)]},
                    "scopeSpans": [
                        {
                            "scope": {"name": "tree-eval-onboarding-sdk-py", "version": "1.0.0"},
                            "spans": spans,
                        }
                    ],
                }
            ]
        }
        self.request_json(
            "POST",
            "/api/public/otel/v1/traces",
            body=payload,
            extra_headers={"x-langfuse-ingestion-version": "4"},
        )

    def enqueue_or_send_spans(self, spans: List[Dict[str, Any]], sync: bool = False) -> None:
        if not spans:
            return
        if sync or not self.async_flush:
            self._send_spans_sync(spans)
            return
        self._ensure_worker()
        self._queue.put(list(spans))

    def flush(self, timeout_sec: float = 10.0) -> None:
        deadline = time.monotonic() + timeout_sec
        while self._queue.unfinished_tasks > 0 and time.monotonic() < deadline:
            time.sleep(0.05)

    def post_score(
        self,
        *,
        trace_id: str,
        name: str,
        value: Any,
        observation_id: Optional[str] = None,
        data_type: str = "NUMERIC",
        comment: Optional[str] = None,
        score_id: Optional[str] = None,
        timestamp: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Any:
        payload: Dict[str, Any] = {
            "id": score_id or f"score-{trace_id[:12]}-{secrets.token_hex(4)}",
            "traceId": trace_id,
            "name": name,
            "value": value,
            "dataType": data_type,
        }
        if observation_id:
            payload["observationId"] = observation_id
        if comment:
            payload["comment"] = _redact_secrets(str(comment))
        if timestamp:
            payload["timestamp"] = timestamp
        if metadata:
            payload["metadata"] = metadata
        return self.request_json("POST", "/api/public/scores", body=payload)


_DEFAULT_CLIENT = TreeEvalClient()


def configure(
    *,
    host: Optional[str] = None,
    public_key: Optional[str] = None,
    secret_key: Optional[str] = None,
    service_name: Optional[str] = None,
    environment: Optional[str] = None,
    async_flush: bool = True,
) -> TreeEvalClient:
    global _DEFAULT_CLIENT
    _DEFAULT_CLIENT = TreeEvalClient(
        host=host,
        public_key=public_key,
        secret_key=secret_key,
        service_name=service_name,
        environment=environment,
        async_flush=async_flush,
    )
    return _DEFAULT_CLIENT


def get_client() -> TreeEvalClient:
    return _DEFAULT_CLIENT


def flush(timeout_sec: float = 10.0) -> None:
    _DEFAULT_CLIENT.flush(timeout_sec=timeout_sec)


def post_score(**kwargs: Any) -> Any:
    return _DEFAULT_CLIENT.post_score(**kwargs)


atexit.register(flush)


def _build_otel_span(
    trace_state: Dict[str, Any],
    *,
    span_id: str,
    parent_span_id: Optional[str],
    name: str,
    obs_type: str,
    start_ns: int,
    end_ns: int,
    input_value: Any,
    output_value: Any,
    error_message: Optional[str] = None,
    model: Optional[str] = None,
    input_tokens: int = 0,
    output_tokens: int = 0,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    if end_ns <= start_ns:
        end_ns = start_ns + 1_000_000

    attrs: List[Optional[Dict[str, Any]]] = [
        _kv_str("langfuse.trace.name", trace_state.get("trace_name") or name),
        _kv_str("langfuse.environment", trace_state.get("environment") or "default"),
        _kv_str("langfuse.observation.type", obs_type),
        _kv_str("langfuse.observation.level", "ERROR" if error_message else "DEFAULT"),
        _kv_str("langfuse.observation.input", _serialize_payload(input_value)),
        _kv_str("langfuse.observation.output", _serialize_payload(output_value)),
    ]
    session_id = trace_state.get("session_id")
    user_id = trace_state.get("user_id")
    if session_id:
        attrs.append(_kv_str("langfuse.session.id", session_id))
        attrs.append(_kv_str("session.id", session_id))
    if user_id:
        attrs.append(_kv_str("langfuse.user.id", user_id))
        attrs.append(_kv_str("user.id", user_id))
    safe_error = _redact_secrets(str(error_message)) if error_message else None
    if safe_error:
        attrs.append(_kv_str("langfuse.observation.status_message", safe_error))

    if metadata:
        for k, v in metadata.items():
            attrs.append(_kv_str(f"langfuse.observation.metadata.{k}", _serialize_payload(v)))

    if obs_type == "generation":
        in_tok = max(0, int(input_tokens or 0))
        out_tok = max(0, int(output_tokens or 0))
        total_tok = in_tok + out_tok
        model_name = model or "unknown-model"
        attrs.extend(
            [
                _kv_str("langfuse.observation.model.name", model_name),
                _kv_str("gen_ai.request.model", model_name),
                _kv_str(
                    "langfuse.observation.usage_details",
                    json.dumps({"input": in_tok, "output": out_tok, "total": total_tok}),
                ),
                _kv_int("gen_ai.usage.input_tokens", in_tok),
                _kv_int("gen_ai.usage.output_tokens", out_tok),
                _kv_int("gen_ai.usage.total_tokens", total_tok),
            ]
        )

    exp = trace_state.get("experiment")
    if exp:
        attrs.extend(
            [
                _kv_str("langfuse.experiment.id", exp["id"]),
                _kv_str("langfuse.experiment.name", exp["name"]),
                _kv_str("langfuse.experiment.dataset.id", exp["dataset_id"]),
                _kv_str("langfuse.experiment.item.id", exp["item_id"]),
                _kv_str("langfuse.experiment.item.root_observation_id", exp["root_observation_id"]),
                _kv_str("langfuse.experiment.item.expected_output", exp["expected_output"]),
            ]
        )

    span_obj: Dict[str, Any] = {
        "traceId": trace_state["trace_id"],
        "spanId": span_id,
        "name": name,
        "kind": 1,
        "startTimeUnixNano": str(start_ns),
        "endTimeUnixNano": str(end_ns),
        "attributes": [a for a in attrs if a is not None],
        "status": {"code": 2, "message": safe_error} if safe_error else {"code": 1},
    }
    if parent_span_id:
        span_obj["parentSpanId"] = parent_span_id
    return span_obj


def _capture_call_input(func: Callable[..., Any], args: tuple[Any, ...], kwargs: Dict[str, Any]) -> Any:
    try:
        bound = inspect.signature(func).bind_partial(*args, **kwargs)
        payload = {k: v for k, v in bound.arguments.items() if k != "self"}
        if len(payload) == 1:
            return next(iter(payload.values()))
        return payload
    except Exception:
        return {"args": list(args), "kwargs": kwargs}


def trace_agent(
    name: Optional[str] = None,
    *,
    session_id: Optional[str] = None,
    user_id: Optional[str] = None,
    obs_type: str = "agent",
) -> Callable[..., Any]:
    """日常根入口装饰器：自动开启或接管实验根 Span（顶层类型固定为 agent），原样返回业务结果。"""

    def decorator(func: Callable[..., Any]) -> Callable[..., Any]:
        span_name = name or func.__name__

        if asyncio.iscoroutinefunction(func):

            @functools.wraps(func)
            async def async_wrapper(*args: Any, **kwargs: Any) -> Any:
                existing = _ACTIVE_TRACE.get()
                owns_trace = False
                is_root_span = False
                if existing is None:
                    owns_trace = True
                    is_root_span = True
                    root_id = secrets.token_hex(8)
                    state: Dict[str, Any] = {
                        "trace_id": secrets.token_hex(16),
                        "root_span_id": root_id,
                        "root_start_ns": None,
                        "root_claimed": True,
                        "trace_name": span_name,
                        "session_id": session_id,
                        "user_id": user_id,
                        "environment": get_client().environment,
                        "experiment": None,
                        "spans": [],
                        "lock": threading.Lock(),
                    }
                    this_span_id = root_id
                    parent_id = None
                elif not existing.get("root_claimed"):
                    is_root_span = True
                    state = existing
                    state["root_claimed"] = True
                    if not state.get("trace_name"):
                        state["trace_name"] = span_name
                    this_span_id = state["root_span_id"]
                    parent_id = None
                else:
                    state = existing
                    this_span_id = secrets.token_hex(8)
                    parent_id = _CURRENT_SPAN_ID.get() or state["root_span_id"]

                tok_trace = _ACTIVE_TRACE.set(state)
                tok_span = _CURRENT_SPAN_ID.set(this_span_id)
                call_input = _capture_call_input(func, args, kwargs)
                start_ns = time.time_ns()
                if is_root_span:
                    state["root_start_ns"] = start_ns
                span_obs_type = "agent" if is_root_span else (obs_type or "agent")
                error_msg: Optional[str] = None
                result: Any = None
                try:
                    result = await func(*args, **kwargs)
                    return result
                except Exception as exc:
                    error_msg = f"{type(exc).__name__}: {exc}"
                    raise
                finally:
                    end_ns = time.time_ns()
                    span = _build_otel_span(
                        state,
                        span_id=this_span_id,
                        parent_span_id=parent_id,
                        name=span_name,
                        obs_type=span_obs_type,
                        start_ns=start_ns,
                        end_ns=end_ns,
                        input_value=call_input,
                        output_value=result,
                        error_message=error_msg,
                    )
                    with state["lock"]:
                        state["spans"].append(span)
                    _CURRENT_SPAN_ID.reset(tok_span)
                    _ACTIVE_TRACE.reset(tok_trace)
                    global _LAST_TRACE_ID
                    _LAST_TRACE_ID = state["trace_id"]
                    if owns_trace:
                        try:
                            get_client().enqueue_or_send_spans(state["spans"], sync=False)
                        except Exception:
                            pass

            return async_wrapper

        @functools.wraps(func)
        def sync_wrapper(*args: Any, **kwargs: Any) -> Any:
            existing = _ACTIVE_TRACE.get()
            owns_trace = False
            is_root_span = False
            if existing is None:
                owns_trace = True
                is_root_span = True
                root_id = secrets.token_hex(8)
                state = {
                    "trace_id": secrets.token_hex(16),
                    "root_span_id": root_id,
                    "root_start_ns": None,
                    "root_claimed": True,
                    "trace_name": span_name,
                    "session_id": session_id,
                    "user_id": user_id,
                    "environment": get_client().environment,
                    "experiment": None,
                    "spans": [],
                    "lock": threading.Lock(),
                }
                this_span_id = root_id
                parent_id = None
            elif not existing.get("root_claimed"):
                is_root_span = True
                state = existing
                state["root_claimed"] = True
                if not state.get("trace_name"):
                    state["trace_name"] = span_name
                this_span_id = state["root_span_id"]
                parent_id = None
            else:
                state = existing
                this_span_id = secrets.token_hex(8)
                parent_id = _CURRENT_SPAN_ID.get() or state["root_span_id"]

            tok_trace = _ACTIVE_TRACE.set(state)
            tok_span = _CURRENT_SPAN_ID.set(this_span_id)
            call_input = _capture_call_input(func, args, kwargs)
            start_ns = time.time_ns()
            if is_root_span:
                state["root_start_ns"] = start_ns
            span_obs_type = "agent" if is_root_span else (obs_type or "agent")
            error_msg: Optional[str] = None
            result: Any = None
            try:
                result = func(*args, **kwargs)
                return result
            except Exception as exc:
                error_msg = f"{type(exc).__name__}: {exc}"
                raise
            finally:
                end_ns = time.time_ns()
                span = _build_otel_span(
                    state,
                    span_id=this_span_id,
                    parent_span_id=parent_id,
                    name=span_name,
                    obs_type=span_obs_type,
                    start_ns=start_ns,
                    end_ns=end_ns,
                    input_value=call_input,
                    output_value=result,
                    error_message=error_msg,
                )
                with state["lock"]:
                    state["spans"].append(span)
                _CURRENT_SPAN_ID.reset(tok_span)
                _ACTIVE_TRACE.reset(tok_trace)
                global _LAST_TRACE_ID
                _LAST_TRACE_ID = state["trace_id"]
                if owns_trace:
                    try:
                        get_client().enqueue_or_send_spans(state["spans"], sync=False)
                    except Exception:
                        pass

        return sync_wrapper

    if callable(name):
        func_arg = name
        name = None
        return decorator(func_arg)
    return decorator


def _trace_child(obs_type: str, default_name: Optional[str] = None) -> Callable[..., Any]:
    def decorator(func: Callable[..., Any]) -> Callable[..., Any]:
        span_name = default_name or func.__name__

        if asyncio.iscoroutinefunction(func):

            @functools.wraps(func)
            async def async_wrapper(*args: Any, **kwargs: Any) -> Any:
                state = _ACTIVE_TRACE.get()
                if state is None:
                    return await func(*args, **kwargs)
                this_span_id = secrets.token_hex(8)
                parent_id = _CURRENT_SPAN_ID.get() or state["root_span_id"]
                tok_span = _CURRENT_SPAN_ID.set(this_span_id)
                call_input = _capture_call_input(func, args, kwargs)
                start_ns = time.time_ns()
                error_msg: Optional[str] = None
                result: Any = None
                try:
                    result = await func(*args, **kwargs)
                    return result
                except Exception as exc:
                    error_msg = f"{type(exc).__name__}: {exc}"
                    raise
                finally:
                    end_ns = time.time_ns()
                    span = _build_otel_span(
                        state,
                        span_id=this_span_id,
                        parent_span_id=parent_id,
                        name=span_name,
                        obs_type=obs_type,
                        start_ns=start_ns,
                        end_ns=end_ns,
                        input_value=call_input,
                        output_value=result,
                        error_message=error_msg,
                    )
                    with state["lock"]:
                        state["spans"].append(span)
                    _CURRENT_SPAN_ID.reset(tok_span)

            return async_wrapper

        @functools.wraps(func)
        def sync_wrapper(*args: Any, **kwargs: Any) -> Any:
            state = _ACTIVE_TRACE.get()
            if state is None:
                return func(*args, **kwargs)
            this_span_id = secrets.token_hex(8)
            parent_id = _CURRENT_SPAN_ID.get() or state["root_span_id"]
            tok_span = _CURRENT_SPAN_ID.set(this_span_id)
            call_input = _capture_call_input(func, args, kwargs)
            start_ns = time.time_ns()
            error_msg: Optional[str] = None
            result: Any = None
            try:
                result = func(*args, **kwargs)
                return result
            except Exception as exc:
                error_msg = f"{type(exc).__name__}: {exc}"
                raise
            finally:
                end_ns = time.time_ns()
                span = _build_otel_span(
                    state,
                    span_id=this_span_id,
                    parent_span_id=parent_id,
                    name=span_name,
                    obs_type=obs_type,
                    start_ns=start_ns,
                    end_ns=end_ns,
                    input_value=call_input,
                    output_value=result,
                    error_message=error_msg,
                )
                with state["lock"]:
                    state["spans"].append(span)
                _CURRENT_SPAN_ID.reset(tok_span)

        return sync_wrapper

    if callable(default_name):
        func_arg = default_name
        default_name = None
        return decorator(func_arg)
    return decorator


def trace_retriever(name: Optional[str] = None) -> Callable[..., Any]:
    """知识库检索子节点装饰器（type=retriever），不篡改返回值。"""
    return _trace_child("retriever", name)


def trace_tool(name: Optional[str] = None) -> Callable[..., Any]:
    """业务工具子节点装饰器（type=tool），不篡改返回值。"""
    return _trace_child("tool", name)


def record_generation(
    *,
    model: str,
    input: Any,
    output: Any,
    input_tokens: int = 0,
    output_tokens: int = 0,
    name: str = "llm-generation",
    duration_ms: Optional[float] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Any:
    """旁路记录一次大模型生成调用（type=generation + Token 用量），原样返回 output。"""
    state = _ACTIVE_TRACE.get()
    if state is None:
        return output
    end_ns = time.time_ns()
    dur_ns = max(1_000_000, int((duration_ms if duration_ms is not None else 12.0) * 1_000_000))
    start_ns = end_ns - dur_ns
    span = _build_otel_span(
        state,
        span_id=secrets.token_hex(8),
        parent_span_id=_CURRENT_SPAN_ID.get() or state["root_span_id"],
        name=name,
        obs_type="generation",
        start_ns=start_ns,
        end_ns=end_ns,
        input_value=input,
        output_value=output,
        model=model,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        metadata=metadata,
    )
    with state["lock"]:
        state["spans"].append(span)
    return output


def _fetch_dataset_with_items(client: TreeEvalClient, dataset_name: str) -> Dict[str, Any]:
    encoded = urllib.parse.quote(dataset_name, safe="")
    dataset = client.request_json("GET", f"/api/public/v2/datasets/{encoded}")
    if isinstance(dataset.get("items"), list) and dataset["items"]:
        return dataset
    items: List[Dict[str, Any]] = []
    page = 1
    while True:
        resp = client.request_json(
            "GET",
            f"/api/public/dataset-items?datasetName={encoded}&page={page}&limit=100",
        )
        batch = [row for row in (resp.get("data") or []) if row.get("status", "ACTIVE") != "ARCHIVED"]
        items.extend(batch)
        total_pages = int((resp.get("meta") or {}).get("totalPages") or 1)
        if page >= total_pages:
            break
        page += 1
    dataset["items"] = items
    return dataset


def _invoke_with_timeout(fn: Callable[[], Any], timeout_sec: float) -> Any:
    ctx = contextvars.copy_context()
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)
    try:
        fut = pool.submit(ctx.run, fn)
        return fut.result(timeout=timeout_sec)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)


def run_experiment(
    *,
    dataset_name: str,
    run_name: str,
    task: Callable[[Dict[str, Any]], Any],
    evaluators: Optional[Iterable[Callable[[Dict[str, Any]], Any]]] = None,
    concurrency: int = 4,
    timeout_ms: int = 30000,
    run_id: Optional[str] = None,
    client: Optional[TreeEvalClient] = None,
) -> Dict[str, Any]:
    """拉取数据集样本、并发调度业务 task(item)、自动补齐 6 项 v4 实验绑定属性并上报评分。"""
    cli = client or get_client()
    dataset = _fetch_dataset_with_items(cli, dataset_name)
    dataset_id = dataset["id"]
    project_id = dataset.get("projectId") or "default"
    items = dataset.get("items") or []
    experiment_id = run_id or f"exp-{secrets.token_hex(6)}"
    eval_list = list(evaluators or [])
    timeout_sec = max(0.05, float(timeout_ms) / 1000.0)

    def run_single_item(item: Dict[str, Any]) -> Dict[str, Any]:
        trace_id = secrets.token_hex(16)
        root_obs_id = secrets.token_hex(8)
        expected_output = item.get("expectedOutput")
        exp_meta = {
            "id": experiment_id,
            "name": run_name,
            "dataset_id": dataset_id,
            "item_id": item["id"],
            "root_observation_id": root_obs_id,
            "expected_output": _serialize_payload(expected_output),
        }
        state: Dict[str, Any] = {
            "trace_id": trace_id,
            "root_span_id": root_obs_id,
            "root_start_ns": None,
            "root_claimed": False,
            "trace_name": run_name,
            "session_id": f"{experiment_id}-{item['id']}",
            "user_id": "experiment-runner",
            "environment": cli.environment,
            "experiment": exp_meta,
            "spans": [],
            "lock": threading.Lock(),
        }

        tok_trace = _ACTIVE_TRACE.set(state)
        tok_span = _CURRENT_SPAN_ID.set(root_obs_id)
        start_ns = time.time_ns()
        state["root_start_ns"] = start_ns
        output: Any = None
        err_msg: Optional[str] = None
        try:
            output = _invoke_with_timeout(lambda: task(item), timeout_sec)
        except Exception as exc:
            err_msg = f"{type(exc).__name__}: {exc}"
        finally:
            end_ns = time.time_ns()
            if not state["root_claimed"]:
                root_span = _build_otel_span(
                    state,
                    span_id=root_obs_id,
                    parent_span_id=None,
                    name="agent-run",
                    obs_type="agent",
                    start_ns=start_ns,
                    end_ns=end_ns,
                    input_value=item.get("input"),
                    output_value=output,
                    error_message=err_msg,
                )
                with state["lock"]:
                    state["spans"].insert(0, root_span)
            _CURRENT_SPAN_ID.reset(tok_span)
            _ACTIVE_TRACE.reset(tok_trace)

        cli.enqueue_or_send_spans(state["spans"], sync=True)

        root_timestamp_iso = _ns_to_iso(int(state.get("root_start_ns") or start_ns))
        recorded_scores: List[Dict[str, Any]] = []
        for idx, evaluator in enumerate(eval_list):
            eval_ctx = {
                "item": item,
                "input": item.get("input"),
                "output": output,
                "expected_output": expected_output,
                "expectedOutput": expected_output,
                "trace_id": trace_id,
                "root_observation_id": root_obs_id,
            }
            raw_score = evaluator(eval_ctx)
            score_items = raw_score if isinstance(raw_score, list) else ([raw_score] if raw_score is not None else [])
            for s_idx, entry in enumerate(score_items):
                if isinstance(entry, (int, float)):
                    entry = {"name": getattr(evaluator, "__name__", f"metric_{idx}"), "value": float(entry)}
                raw_obs_id = entry.get("observation_id") or entry.get("observationId")
                raw_meta = entry.get("metadata")
                score_meta: Dict[str, Any] = dict(raw_meta) if isinstance(raw_meta, dict) else {}
                if raw_obs_id and raw_obs_id != root_obs_id:
                    score_meta["targetObservationId"] = raw_obs_id
                elif entry.get("targetObservationId") or entry.get("target_observation_id"):
                    score_meta["targetObservationId"] = (
                        entry.get("targetObservationId") or entry.get("target_observation_id")
                    )
                data_type = entry.get("data_type") or entry.get("dataType") or "NUMERIC"
                score_id = (
                    entry.get("score_id")
                    or entry.get("scoreId")
                    or f"{experiment_id}-{item['id']}-s{idx}-{s_idx}"
                )
                cli.post_score(
                    trace_id=trace_id,
                    observation_id=root_obs_id,
                    timestamp=root_timestamp_iso,
                    name=entry["name"],
                    value=entry["value"],
                    data_type=data_type,
                    comment=entry.get("comment"),
                    metadata=score_meta or None,
                    score_id=score_id,
                )
                recorded_scores.append({"name": entry["name"], "value": entry["value"]})

        return {
            "item_id": item["id"],
            "trace_id": trace_id,
            "root_observation_id": root_obs_id,
            "output": output,
            "error": err_msg,
            "scores": recorded_scores,
        }

    max_workers = max(1, min(int(concurrency or 1), max(1, len(items))))
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
        results = list(pool.map(run_single_item, items))

    compare_url = f"{cli._resolved_host()}/project/{project_id}/datasets/{dataset_id}/experiments"
    return {
        "experiment_id": experiment_id,
        "run_name": run_name,
        "dataset_id": dataset_id,
        "dataset_name": dataset_name,
        "project_id": project_id,
        "item_count": len(results),
        "trace_ids": [r["trace_id"] for r in results],
        "compare_url": compare_url,
        "items": results,
    }


REQUIRED_EXPERIMENT_ATTRS = (
    "attributes.langfuse.experiment.id",
    "attributes.langfuse.experiment.name",
    "attributes.langfuse.experiment.dataset.id",
    "attributes.langfuse.experiment.item.id",
    "attributes.langfuse.experiment.item.root_observation_id",
    "attributes.langfuse.experiment.item.expected_output",
)


def diagnose_trace(
    trace_id: str,
    *,
    require_experiment: bool = True,
    timeout_ms: int = 20000,
    client: Optional[TreeEvalClient] = None,
) -> Dict[str, Any]:
    """四项证据链体检函数：
    ① root_connected_with_io：根链路连通且同时包含非空输入与输出；
    ② has_retriever_or_tool：存在挂接在父节点下的 retriever 或 tool 子节点；
    ③ has_generation_with_tokens：存在 generation 节点且 Token 用量 > 0；
    ④ experiment_binding_complete：实验模式下全部 Span 具备完整 6 项 langfuse.experiment.* 属性。
    """
    cli = client or get_client()
    encoded = urllib.parse.quote(trace_id, safe="")
    deadline = time.monotonic() + max(1.0, float(timeout_ms) / 1000.0)
    rows: List[Dict[str, Any]] = []

    while time.monotonic() < deadline:
        resp = cli.request_json(
            "GET",
            f"/api/public/v2/observations?traceId={encoded}&limit=100&fields=core,basic,io,model,usage,metadata,trace_context",
        )
        rows = resp.get("data") or []
        has_root = any(r.get("isRootObservation") or not r.get("parentObservationId") for r in rows)
        has_gen = any(str(r.get("type") or "").upper() == "GENERATION" for r in rows)
        if has_root and has_gen and len(rows) >= 3:
            break
        time.sleep(0.5)

    by_id = {r["id"]: r for r in rows if r.get("id")}
    roots = [r for r in rows if r.get("isRootObservation") or not r.get("parentObservationId")]
    root = roots[0] if roots else None

    def non_empty(val: Any) -> bool:
        if val is None:
            return False
        if isinstance(val, str):
            return bool(val.strip())
        return bool(_serialize_payload(val).strip())

    check_root = bool(root and non_empty(root.get("input")) and non_empty(root.get("output")))

    child_tool_or_ret = [
        r
        for r in rows
        if r.get("parentObservationId") in by_id
        and str(r.get("type") or "").upper() in ("RETRIEVER", "TOOL")
    ]
    check_retriever_or_tool = len(child_tool_or_ret) > 0

    def obs_tokens(obs: Dict[str, Any]) -> int:
        total = int(obs.get("totalUsage") or 0)
        if total > 0:
            return total
        in_u = int(obs.get("inputUsage") or 0)
        out_u = int(obs.get("outputUsage") or 0)
        if in_u + out_u > 0:
            return in_u + out_u
        md = obs.get("metadata") or {}
        return int(md.get("attributes.gen_ai.usage.total_tokens") or 0)

    gen_rows = [
        r
        for r in rows
        if r.get("parentObservationId") in by_id
        and str(r.get("type") or "").upper() == "GENERATION"
        and obs_tokens(r) > 0
    ]
    check_generation = len(gen_rows) > 0

    def has_six_exp_attrs(obs: Dict[str, Any]) -> bool:
        md = obs.get("metadata") or {}
        return all(non_empty(md.get(k)) for k in REQUIRED_EXPERIMENT_ATTRS)

    check_experiment = bool(rows) and all(has_six_exp_attrs(r) for r in rows)

    checks = {
        "root_connected_with_io": check_root,
        "has_retriever_or_tool": check_retriever_or_tool,
        "has_generation_with_tokens": check_generation,
        "experiment_binding_complete": check_experiment,
    }
    required_keys = (
        list(checks.keys())
        if require_experiment
        else ["root_connected_with_io", "has_retriever_or_tool", "has_generation_with_tokens"]
    )
    ok = all(checks[k] for k in required_keys)

    return {
        "ok": ok,
        "trace_id": trace_id,
        "observation_count": len(rows),
        "checks": checks,
    }
