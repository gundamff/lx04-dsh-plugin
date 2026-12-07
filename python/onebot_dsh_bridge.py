#!/usr/bin/env python3
"""OneBot v11 reverse-WS bridge -> official DSH headless (OpenCode / DeepSeek Harness).

Local test helper: Path B connects here instead of AstrBot; this process calls
`dsh --profile headless` with a preconfigured OpenCode model and returns text
for Path B TTS. Not DSH Tavern. Not Grok Bot. Do not commit secrets.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import re
import subprocess
import sys
import time
import uuid
from pathlib import Path
from typing import Any

DEFAULT_WS_HOST = "127.0.0.1"
DEFAULT_WS_PORT = 6203
DEFAULT_REPLY_HOST = "127.0.0.1"
DEFAULT_REPLY_PORT = 6204
DEFAULT_TIMEOUT = 90.0
SESSION_NAME = "session-lx04-speaker"
SPEAKER_PREFIX = (
    "你正在给小爱触屏音箱用户做语音回复。只输出准备直接念出来的中文短句，"
    "一两句即可，不要解释过程，不要调用工具，不要使用 Markdown。\n用户说："
)

logger = logging.getLogger("onebot_dsh_bridge")


def _default_runtime_dir() -> Path:
    return Path(__file__).resolve().parents[1] / "runtime"


def _resolve_grokbot_python() -> Path:
    env = os.environ.get("LX04_GROKBOT_PYTHON", "").strip()
    if env:
        return Path(env)
    # Sibling checkout: ../lx04-grokbot-plugin/python
    sibling = Path(__file__).resolve().parents[2] / "lx04-grokbot-plugin" / "python"
    if sibling.is_dir():
        return sibling
    raise SystemExit(
        "Cannot find lx04-grokbot-plugin/python. Set LX04_GROKBOT_PYTHON to that directory "
        "(the DSH bridge reuses its OneBot reverse-WS base)."
    )


def _import_grokbot_base():
    grok_py = _resolve_grokbot_python()
    sys.path.insert(0, str(grok_py))
    from onebot_grokbot_bridge import BridgeConfig, OneBotGrokBotBridge  # noqa: WPS433

    return BridgeConfig, OneBotGrokBotBridge


def _dsh_cmd() -> str:
    return os.environ.get("LX04_DSH_CMD", "").strip() or os.environ.get("DSH_CMD", "").strip()


def _dsh_home() -> str:
    return os.environ.get("DSH_HOME", "").strip()


def _proxy() -> str:
    return (
        os.environ.get("LX04_DSH_PROXY", "").strip()
        or os.environ.get("HTTPS_PROXY", "").strip()
        or os.environ.get("HTTP_PROXY", "").strip()
        or "http://127.0.0.1:7890"
    )


def _dsh_env() -> dict[str, str]:
    env = os.environ.copy()
    home = _dsh_home()
    if home:
        env["DSH_HOME"] = home
    proxy = _proxy()
    if proxy:
        env["HTTP_PROXY"] = proxy
        env["HTTPS_PROXY"] = proxy
        env["ALL_PROXY"] = proxy
        env["http_proxy"] = proxy
        env["https_proxy"] = proxy
        env.setdefault("NO_PROXY", "127.0.0.1,localhost,::1")
    return env


def _parse_dsh_json(stdout: str, stderr: str) -> tuple[str, str]:
    """Return (reply_text, session_id) from headless --json output."""
    session_id = ""
    texts: list[str] = []
    for raw in stdout.splitlines():
        line = raw.strip()
        if not line:
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(ev, dict):
            continue
        typ = str(ev.get("type") or ev.get("event") or ev.get("kind") or "")
        for key in ("sessionId", "session_id", "id"):
            if typ in {"session", "session-created", "run"} and ev.get(key):
                session_id = str(ev.get(key))
            elif key in ev and str(ev.get(key)).startswith("session-") and not session_id:
                session_id = str(ev.get(key))
        if typ in {"session"} and isinstance(ev.get("session"), dict):
            session_id = str(ev["session"].get("id") or ev["session"].get("sessionId") or session_id)
        if typ in {"result", "final", "answer", "completed", "done"}:
            for key in ("text", "message", "answer", "content", "result"):
                val = ev.get(key)
                if isinstance(val, str) and val.strip():
                    texts.append(val.strip())
                    break
                if isinstance(val, dict):
                    inner = val.get("text") or val.get("content")
                    if isinstance(inner, str) and inner.strip():
                        texts.append(inner.strip())
                        break
        if typ in {"assistant", "message"} and ev.get("role") in {None, "assistant", "model"}:
            val = ev.get("text") or ev.get("content") or ev.get("message")
            if isinstance(val, str) and val.strip():
                texts.append(val.strip())
            elif isinstance(val, list):
                parts = []
                for item in val:
                    if isinstance(item, str):
                        parts.append(item)
                    elif isinstance(item, dict) and item.get("text"):
                        parts.append(str(item["text"]))
                if parts:
                    texts.append("".join(parts).strip())
    reply = texts[-1] if texts else ""
    if not reply:
        for raw in reversed(stdout.splitlines()):
            if raw.strip() and not raw.strip().startswith("{"):
                reply = raw.strip()
                break
    if not session_id:
        m = re.search(r"session-[A-Za-z0-9_-]+", stdout + "\n" + stderr)
        if m:
            session_id = m.group(0)
    return reply, session_id


def run_dsh_headless(user_text: str, timeout: float, session_id: str, runtime_dir: Path) -> dict[str, Any]:
    # A newline in the prefix is fine on stdin. Passing it as a dsh.cmd
    # argument gets truncated by Windows, so the user question never arrives.
    if session_id:
        prompt = user_text.strip()
    else:
        prompt = SPEAKER_PREFIX + user_text.strip()
    dsh = _dsh_cmd()
    if not dsh:
        return {
            "ok": False,
            "error": "LX04_DSH_CMD/DSH_CMD not set",
            "elapsed_ms": 0,
            "text": "",
            "session_id": session_id,
            "returncode": None,
        }
    cmd = [
        dsh,
        "--profile",
        "headless",
        "--permission-mode",
        "read-only",
        "--approval-policy",
        "never",
        "--json",
    ]
    if session_id:
        cmd.extend(["--session-id", session_id])
    cmd.append("-")
    t0 = time.perf_counter()
    try:
        proc = subprocess.run(
            cmd,
            input=prompt,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            env=_dsh_env(),
            cwd=str(runtime_dir),
            shell=False,
        )
    except subprocess.TimeoutExpired:
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        logger.error("dsh headless timeout after %dms", elapsed_ms)
        return {
            "ok": False,
            "error": "timeout",
            "elapsed_ms": elapsed_ms,
            "text": "",
            "session_id": session_id,
            "returncode": None,
        }
    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    stdout = proc.stdout or ""
    stderr = proc.stderr or ""
    err_preview = stderr.replace("\n", " | ")[:400]
    reply, parsed_sid = _parse_dsh_json(stdout, stderr)
    sid = parsed_sid or session_id
    ok = proc.returncode == 0 and bool(reply)
    logger.info(
        "dsh headless rc=%s elapsed_ms=%s reply_len=%s session=%s stderr=%r",
        proc.returncode,
        elapsed_ms,
        len(reply),
        sid or "-",
        err_preview,
    )
    (runtime_dir / "last_dsh_stdout.txt").write_text(stdout, encoding="utf-8")
    (runtime_dir / "last_dsh_stderr.txt").write_text(stderr, encoding="utf-8")
    return {
        "ok": ok,
        "error": "" if ok else ("empty-reply" if proc.returncode == 0 else f"rc={proc.returncode}"),
        "elapsed_ms": elapsed_ms,
        "text": reply,
        "session_id": sid,
        "returncode": proc.returncode,
    }


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="LX04 OneBot -> official DSH headless bridge")
    p.add_argument("--host", default=DEFAULT_WS_HOST)
    p.add_argument("--port", type=int, default=DEFAULT_WS_PORT)
    p.add_argument("--reply-host", default=DEFAULT_REPLY_HOST)
    p.add_argument("--reply-port", type=int, default=DEFAULT_REPLY_PORT)
    p.add_argument("--runtime-dir", default=str(_default_runtime_dir()))
    p.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT)
    p.add_argument("-v", "--verbose", action="store_true")
    return p


async def _amain(argv: list[str] | None = None) -> int:
    BridgeConfig, OneBotGrokBotBridge = _import_grokbot_base()

    class OneBotDshBridge(OneBotGrokBotBridge):
        def __init__(self, config: BridgeConfig) -> None:
            super().__init__(config)
            self._session_path = config.runtime_dir / "dsh_session_id.txt"
            self._session_id = ""
            if self._session_path.is_file():
                self._session_id = self._session_path.read_text(encoding="utf-8").strip()

        def _save_session(self, session_id: str) -> None:
            if not session_id:
                return
            self._session_id = session_id
            self._session_path.write_text(session_id, encoding="utf-8")

        async def _answer(self, user_text: str, packet: dict[str, Any]) -> str:
            turn_id = uuid.uuid4().hex
            logger.info(
                "dsh turn start turn_id=%s text=%r session=%s",
                turn_id,
                user_text[:80],
                self._session_id or "new",
            )
            t0 = time.perf_counter()
            result = await asyncio.to_thread(
                run_dsh_headless,
                user_text,
                self.config.reply_timeout,
                self._session_id,
                self.config.runtime_dir,
            )
            total_ms = int((time.perf_counter() - t0) * 1000)
            if result.get("session_id"):
                self._save_session(str(result["session_id"]))
            record = {
                "turn_id": turn_id,
                "user_text": user_text,
                "ok": bool(result.get("ok")),
                "error": result.get("error") or "",
                "dsh_elapsed_ms": result.get("elapsed_ms"),
                "bridge_total_ms": total_ms,
                "reply_len": len(str(result.get("text") or "")),
                "returncode": result.get("returncode"),
            }
            replies = self.config.runtime_dir / "replies"
            replies.mkdir(parents=True, exist_ok=True)
            (replies / f"{turn_id}.json").write_text(
                json.dumps({**record, "text": result.get("text") or ""}, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            logger.info(
                "dsh turn done turn_id=%s ok=%s dsh_ms=%s total_ms=%s error=%s",
                turn_id,
                record["ok"],
                record["dsh_elapsed_ms"],
                total_ms,
                record["error"] or "-",
            )
            if result.get("ok") and result.get("text"):
                return str(result["text"]).strip()
            if result.get("error") == "timeout":
                return "DSH 这轮没有在时限内回复。请稍后再试。"
            return "已经听到你的话，但这一轮没有从 DSH 取到可播报的回复。"

    args = build_arg_parser().parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    runtime_dir = Path(args.runtime_dir)
    runtime_dir.mkdir(parents=True, exist_ok=True)
    (runtime_dir / "replies").mkdir(parents=True, exist_ok=True)
    dsh = _dsh_cmd()
    if not dsh or not Path(dsh).is_file():
        logger.error("dsh executable not found. Set LX04_DSH_CMD to dsh.cmd / dsh binary path.")
        return 1
    cfg = BridgeConfig(
        ws_host=args.host,
        ws_port=args.port,
        reply_host=args.reply_host,
        reply_port=args.reply_port,
        mode="stub",
        webhook_url="",
        webhook_key="",
        access_token="",
        reply_token="",
        reply_timeout=float(args.timeout),
        runtime_dir=runtime_dir,
        speaker_apk_base_url="",
    )
    bridge = OneBotDshBridge(cfg)
    await bridge.start()
    logger.info("DSH bridge up onebot_ws=ws://%s:%s/ws timeout=%.0fs", args.host, args.port, args.timeout)
    try:
        while True:
            await asyncio.sleep(3600)
    except asyncio.CancelledError:
        pass
    finally:
        await bridge.stop()
    return 0


def main(argv: list[str] | None = None) -> None:
    try:
        raise SystemExit(asyncio.run(_amain(argv)))
    except KeyboardInterrupt:
        raise SystemExit(0)


if __name__ == "__main__":
    main()
