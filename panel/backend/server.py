"""AID Research Panel — API + static file server.

Run:  python panel/backend/server.py   (or panel\run.bat)
Then open http://127.0.0.1:8765

Serves the frontend as one flat tree from web/ (shared shell), panel/web/ (this
feature), news/web/ (the News tracker) and factors/web/ (Fund key factors), plus
news/data/news.json at /data/news.json and factors/data/ at /data/factors/.

No database: every report lives in panel/data/reports/<id>/ as
  meta.json      card metadata (title, sector, quarter, keywords, ...)
  content.json   parsed blocks + exhibit index
  images/        extracted figures
  source.<ext>   the uploaded file, kept so the report can be re-parsed
"""
from __future__ import annotations

import base64
import csv
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

import ai_assist  # noqa: E402  (report generation with Skills + the editing chat)
import report_edit  # noqa: E402  (a report edited on the page)
import translate as translator  # noqa: E402  (a report's twin in the other language)
from parsers import IMAGE_EXTS, SLIDES_EXT, UPLOAD_EXTS, fill_from_file_name, parse_report  # noqa: E402

DATA = ROOT / "data"
REPORTS = DATA / "reports"
SECTORS_FILE = DATA / "sectors.json"
REPO = ROOT.parent  # repository root: web/ (shared shell), panel/, news/
WEB = ROOT / "web"  # panel frontend: app.js, i18n.js, static_data.js, login.html
STATIC_DIRS = (REPO / "web", WEB, REPO / "news" / "web", REPO / "factors" / "web", REPO / "macro" / "web")  # served flat; first match wins
FACTORS = REPO / "factors"  # fund key factors: data/, incoming/, scripts/extract_factors.py
MACRO = REPO / "macro"  # macro / market slide briefs: data/, incoming/, scripts/extract_macro.py
# written by news/scripts/update_news.py: in NEWS_DATA_DIR when set (the company server keeps its
# news outside the git checkout, so `git pull` never brings GitHub's copy in), else in the repository
NEWS_DATA = (Path(os.environ["NEWS_DATA_DIR"]).expanduser() if os.environ.get("NEWS_DATA_DIR", "").strip()
             else REPO / "news" / "data") / "news.json"
NEWS_REPO_DATA = REPO / "news" / "data" / "news.json"
REPORTS.mkdir(parents=True, exist_ok=True)

DEFAULT_SECTORS = [
    {"id": "private_credit", "code": "PC", "name_en": "Private Credit", "name_cn": "私募信贷", "region": "North America",
     "coverage_en": ["Private credit", "Direct lending", "BDC", "MM CLO"], "coverage_cn": ["私募信贷", "直接贷款", "商业发展公司 BDC", "中型市场贷款抵押债券 MM CLO"], "status": "active"},
    {"id": "software_otf", "code": "SW", "name_en": "Software & OTF", "name_cn": "软件与科技融资", "region": "Global",
     "coverage_en": ["Software", "Technology lending", "OTF / BDC"], "coverage_cn": ["软件", "科技贷款", "OTF / BDC"], "status": "active"},
    {"id": "infrastructure", "code": "INF", "name_en": "Infrastructure", "name_cn": "基础设施", "region": "Global",
     "coverage_en": ["Infrastructure debt", "Energy transition", "Digital infra"], "coverage_cn": ["基础设施债务", "能源转型", "数字基础设施"], "status": "active"},
    {"id": "aviation", "code": "AVI", "name_en": "Aviation", "name_cn": "航空", "region": "Global",
     "coverage_en": ["Aircraft leasing", "Aviation finance", "Aerospace"], "coverage_cn": ["飞机租赁", "航空金融", "航空航天"], "status": "active"},
]

app = FastAPI(title="AID Research Panel")

# ------------------------------------------------------------------- login
# The site asks for a shared password. DEFAULT_PASSWORD is used unless the
# PANEL_PASSWORD environment variable overrides it; PANEL_PASSWORD=open turns
# the sign-in off (fine on a laptop at http://127.0.0.1).
DEFAULT_PASSWORD = "JunsonAID!"
PANEL_PASSWORD = os.environ.get("PANEL_PASSWORD", "").strip() or DEFAULT_PASSWORD
if PANEL_PASSWORD.lower() == "open":
    PANEL_PASSWORD = ""
SECRET_KEY = os.environ.get("SECRET_KEY", "").strip() or hashlib.sha256(("aid-panel:" + PANEL_PASSWORD).encode()).hexdigest()
SESSION_COOKIE = "aid_session"
SESSION_DAYS = 30
# The two sign-in switches: this one (True = the password form works) and autoAzureLogin in
# web/config.js (true = the sign-in page goes straight to Microsoft). To swap back: False here,
# true there. The "Auto Sign" button on the sign-in page works either way.
PASSWORD_LOGIN_ENABLED = False
PUBLIC_PATHS = {"/login.html", "/api/login", "/api/health", "/api/auth/login", "/api/auth/loginCallback"}


def auth_enabled() -> bool:
    return bool(PANEL_PASSWORD)


def make_token() -> str:
    exp = str(int(time.time()) + SESSION_DAYS * 86400)
    sig = hmac.new(SECRET_KEY.encode(), ("ok:" + exp).encode(), hashlib.sha256).hexdigest()
    return exp + "." + sig


def make_user_token(user_id: str) -> str:
    expires_at = str(int(time.time()) + SESSION_DAYS * 86400)
    signed = f"ok:{expires_at}:{user_id}"
    signature = hmac.new(SECRET_KEY.encode(), signed.encode(), hashlib.sha256).hexdigest()
    return f"{expires_at}.{signature}.{user_id}"


def token_ok(token: str | None) -> bool:
    if not token or "." not in token:
        return False
    pieces = token.split(".", 2)
    expires_at = pieces[0]
    signature = pieces[1] if len(pieces) > 1 else ""
    user_id = pieces[2] if len(pieces) == 3 else ""
    if not expires_at.isdigit() or int(expires_at) < time.time():
        return False
    signed = f"ok:{expires_at}:{user_id}" if user_id else f"ok:{expires_at}"
    good = hmac.new(SECRET_KEY.encode(), signed.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(good, signature)


def is_https(request: Request) -> bool:
    return request.url.scheme == "https" or request.headers.get("x-forwarded-proto", "").lower() == "https"


# ----------------------------------------------------------- sign-in history
# Every successful sign-in adds one line to panel/data/logins/login_history.csv: when, who (the
# account Microsoft verified, as the company portal names it) and how. The file stays on the
# machine that runs the server: it is in .gitignore, so it is never committed or published, and
# `git pull` never touches it. LOGIN_LOG_DIR moves it elsewhere. A session lasts SESSION_DAYS, so
# a line is a sign-in, not a visit: someone who is still signed in adds none.
LOGIN_LOG = (Path(os.environ["LOGIN_LOG_DIR"]).expanduser() if os.environ.get("LOGIN_LOG_DIR", "").strip()
             else DATA / "logins") / "login_history.csv"
LOGIN_LOG_COLUMNS = ("time", "user", "email", "name", "method")
_login_log_lock = threading.Lock()


def token_claims(token: str) -> dict[str, Any]:
    """What a JWT says about its holder ({} for any other token). Read for the sign-in history
    only: the portal has already verified the sign-in, so the signature is not checked here."""
    pieces = (token or "").split(".")
    if len(pieces) != 3:
        return {}
    try:
        raw = base64.urlsafe_b64decode(pieces[1] + "=" * (-len(pieces[1]) % 4))
        claims = json.loads(raw.decode("utf-8"))
    except Exception:
        return {}
    return claims if isinstance(claims, dict) else {}


def first_claim(claims: dict[str, Any], keys: tuple[str, ...]) -> str:
    for key in keys:
        value = claims.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


def record_login(user: str, method: str, email: str = "", name: str = "") -> None:
    """Append one sign-in to the history. A sign-in never fails because the line could not be written."""
    if not email and "@" in user:
        email = user
    row = [datetime.now().astimezone().isoformat(timespec="seconds"), user, email, name, method]
    try:
        with _login_log_lock:
            LOGIN_LOG.parent.mkdir(parents=True, exist_ok=True)
            new = not LOGIN_LOG.exists() or LOGIN_LOG.stat().st_size == 0
            # utf-8-sig on a new file only, so Excel reads Chinese names; later lines are plain UTF-8
            with LOGIN_LOG.open("a", encoding="utf-8-sig" if new else "utf-8", newline="") as handle:
                writer = csv.writer(handle)
                if new:
                    writer.writerow(LOGIN_LOG_COLUMNS)
                writer.writerow(row)
    except Exception as error:
        print(f"[login history] could not record the sign-in of {user!r}: {error}", file=sys.stderr, flush=True)


@app.middleware("http")
async def require_login(request: Request, call_next):
    if not auth_enabled():
        return await call_next(request)
    path = request.url.path
    if path in PUBLIC_PATHS or token_ok(request.cookies.get(SESSION_COOKIE)):
        return await call_next(request)
    if path.startswith("/api/"):
        return JSONResponse({"error": "login required"}, status_code=401)
    if path.endswith((".css", ".js", ".png", ".ico", ".svg")):
        return await call_next(request)
    return RedirectResponse("/login.html", status_code=302)


@app.post("/api/login")
async def api_login(request: Request, payload: dict[str, Any]):
    if not PASSWORD_LOGIN_ENABLED:
        raise HTTPException(403, "password login is disabled")
    if not auth_enabled():
        return {"ok": True}
    given = str(payload.get("password", ""))
    if not hmac.compare_digest(given.encode(), PANEL_PASSWORD.encode()):
        time.sleep(0.8)  # slow down guessing
        raise HTTPException(401, "wrong password")
    record_login("(shared password)", "password")
    resp = JSONResponse({"ok": True})
    resp.set_cookie(SESSION_COOKIE, make_token(), max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax", secure=is_https(request))
    return resp


@app.post("/api/logout")
def api_logout():
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(SESSION_COOKIE)
    return resp


@app.get("/api/health")
def api_health():
    return {"ok": True, "auth": auth_enabled()}


# ------------------------------------------------------- JMS Azure sign-in
# Same shape as report center: this app never talks to Azure. Auto Sign posts
# here, we ask portal-service for the Microsoft redirect, and portal sends the
# browser back to /api/auth/loginCallback. Portal host is UAT; prev Azure login is restricted.
PORTAL_LOGIN_URL = os.environ.get("PORTAL_LOGIN_URL", "https://junson.cloud/portal-service/unified_login").strip()
PORTAL_LOGIN_VALIDATE_URL = os.environ.get("PORTAL_LOGIN_VALIDATE_URL", "https://junson.cloud/portal-service/unified_login_validate").strip()
LOGIN_CALLBACK_URL = os.environ.get("LOGIN_CALLBACK_URL", "").strip()
AZURE_PENDING_SECONDS = 30 * 60
_azure_pending: dict[str, dict[str, Any]] = {}
_azure_pending_lock = threading.Lock()
_truststore_ready = False


def ensure_truststore() -> None:
    global _truststore_ready
    if _truststore_ready:
        return
    try:
        import truststore  # type: ignore  (TLS-inspecting corporate proxies)
        truststore.inject_into_ssl()
    except Exception:
        pass
    _truststore_ready = True


def external_origin(request: Request) -> str:
    forwarded_proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip()
    forwarded_host = request.headers.get("x-forwarded-host", "").split(",")[0].strip()
    scheme = forwarded_proto or request.url.scheme
    host = forwarded_host or request.headers.get("host", request.url.netloc)
    return f"{scheme}://{host}"


def azure_callback_url(request: Request) -> str:
    if LOGIN_CALLBACK_URL:
        return LOGIN_CALLBACK_URL
    return f"{external_origin(request)}/api/auth/loginCallback"


def safe_return_url(request: Request, candidate: str) -> str:
    origin = external_origin(request)
    fallback = f"{origin}/"
    if not candidate:
        return fallback
    parsed = urllib.parse.urlparse(candidate)
    if parsed.scheme or parsed.netloc:
        if f"{parsed.scheme}://{parsed.netloc}" != origin:
            return fallback
        path = parsed.path or "/"
        if not path.startswith("/"):
            return fallback
        query = f"?{parsed.query}" if parsed.query else ""
        fragment = f"#{parsed.fragment}" if parsed.fragment else ""
        return f"{origin}{path}{query}{fragment}"
    if candidate.startswith("/") and not candidate.startswith("//"):
        return f"{origin}{candidate}"
    return fallback


def login_fail(message: str) -> RedirectResponse:
    quoted = urllib.parse.quote(message[:300] or "Login failed")
    return RedirectResponse(f"/login.html?result=fail&msg={quoted}", status_code=302)


def remember_azure_login(validate_str: str, return_url: str) -> None:
    now = time.time()
    with _azure_pending_lock:
        expired = [key for key, item in _azure_pending.items() if float(item["expires_at"]) < now]
        for key in expired:
            _azure_pending.pop(key, None)
        _azure_pending[validate_str] = {"return_url": return_url, "expires_at": now + AZURE_PENDING_SECONDS}


def take_azure_login(validate_str: str) -> dict[str, Any] | None:
    now = time.time()
    with _azure_pending_lock:
        item = _azure_pending.pop(validate_str, None)
    if not item or float(item["expires_at"]) < now:
        return None
    return item


class PortalNoRedirect(urllib.request.HTTPRedirectHandler):
    """Portal puts the Microsoft address in the JSON body. Do not follow it from the server."""

    def redirect_request(self, incoming_request, file_pointer, status_code, message, headers, new_url):
        return None


def post_portal_json(url: str, payload: dict[str, Any]) -> dict[str, Any]:
    ensure_truststore()
    body = json.dumps(payload).encode("utf-8")
    portal_request = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json;charset=UTF-8", "Accept": "application/json"},
        method="POST",
    )
    opener = urllib.request.build_opener(PortalNoRedirect)
    try:
        with opener.open(portal_request, timeout=20) as portal_response:
            raw = portal_response.read().decode("utf-8")
    except urllib.error.HTTPError as http_error:
        raw = http_error.read().decode("utf-8", errors="replace")
        if http_error.code not in {200, 302} or not raw.lstrip().startswith("{"):
            raise RuntimeError(f"portal http {http_error.code}: {raw[:300]}") from http_error
    except urllib.error.URLError as url_error:
        raise RuntimeError(f"portal unreachable: {url_error.reason}") from url_error
    parsed = json.loads(raw)
    if not isinstance(parsed, dict):
        raise RuntimeError("portal returned an unexpected body")
    return parsed


def portal_data(body: dict[str, Any]) -> Any:
    data = body.get("data")
    if isinstance(data, str) and data[:1] in "{[":
        try:
            return json.loads(data)
        except json.JSONDecodeError:
            return data
    return data


@app.post("/api/auth/login")
async def azure_login(
    request: Request,
    loginWay: str = Form(""),
    loginAfterCallbackUrl: str = Form(""),
    logout: str = Form(""),
):
    if loginWay != "AZURE_AD":
        return login_fail("Unsupported login way")
    if not PORTAL_LOGIN_URL:
        return login_fail("PORTAL_LOGIN_URL is not configured")
    validate_str = str(uuid.uuid4())
    return_url = safe_return_url(request, loginAfterCallbackUrl)
    remember_azure_login(validate_str, return_url)
    payload = {
        "login_way": "AZURE_AD",
        "login_after_callback_url": azure_callback_url(request),
        "validate_str": validate_str,
        "logout": "1" if logout == "1" else "",
        "try_login": "",
        "account": "",
        "password": "",
        "azure_state": "",
    }
    try:
        body = await run_in_threadpool(post_portal_json, PORTAL_LOGIN_URL, payload)
    except Exception as error:
        take_azure_login(validate_str)
        return login_fail(str(error))
    if str(body.get("code")) not in {"0"}:
        take_azure_login(validate_str)
        return login_fail(str(body.get("msg") or "Azure login was rejected"))
    data = portal_data(body)
    if not isinstance(data, dict) or str(data.get("status")) != "1":
        take_azure_login(validate_str)
        message = data.get("message") if isinstance(data, dict) else body.get("msg")
        return login_fail(str(message or "Azure login was rejected"))
    redirect_url = str(data.get("redirect_url") or "")
    parsed_redirect = urllib.parse.urlparse(redirect_url)
    if parsed_redirect.scheme not in {"http", "https"} or not parsed_redirect.netloc:
        take_azure_login(validate_str)
        return login_fail("Portal did not return a login address")
    return RedirectResponse(redirect_url, status_code=302)


@app.get("/api/auth/loginCallback")
async def azure_login_callback(request: Request):
    status = request.query_params.get("status") or ""
    portal_token = request.query_params.get("token") or ""
    user_id = request.query_params.get("userId") or ""
    message = request.query_params.get("msg") or ""
    validate_str = request.query_params.get("validateStr") or ""
    pending = take_azure_login(validate_str)
    if not pending:
        return login_fail("Login expired, please try Auto Sign again")
    return_url = str(pending["return_url"])
    if status != "1" or not portal_token or not user_id:
        return login_fail(message or "Azure sign-in failed")
    if not PORTAL_LOGIN_VALIDATE_URL:
        return login_fail("PORTAL_LOGIN_VALIDATE_URL is not configured")
    payload = {
        "status": status,
        "token": portal_token,
        "user_id": user_id,
        "msg": message,
        "validate_str": validate_str,
    }
    try:
        body = await run_in_threadpool(post_portal_json, PORTAL_LOGIN_VALIDATE_URL, payload)
    except Exception as error:
        return login_fail(str(error))
    if str(body.get("code")) not in {"0"}:
        return login_fail(str(body.get("msg") or "Login verification failed"))
    access_token = portal_data(body)
    if not isinstance(access_token, str) or not access_token.strip():
        return login_fail("Login verification failed")
    claims = token_claims(access_token)
    record_login(
        user_id,
        "microsoft",
        email=first_claim(claims, ("email", "mail", "preferred_username", "upn", "unique_name", "userPrincipalName")),
        name=first_claim(claims, ("name", "display_name", "displayName", "user_name", "userName", "nickname")),
    )
    response = RedirectResponse(return_url, status_code=302)
    response.set_cookie(
        SESSION_COOKIE,
        make_user_token(user_id),
        max_age=SESSION_DAYS * 86400,
        httponly=True,
        samesite="lax",
        secure=is_https(request),
    )
    return response


# ----------------------------------------------------------------- utilities
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def current_quarter() -> tuple[int, int]:
    d = datetime.now()
    return d.year, (d.month - 1) // 3 + 1


def period_label(year: int, quarter: int) -> str:
    return f"{quarter}Q{year}"


def period_key(year: int, quarter: int) -> int:
    return year * 10 + quarter


def load_sectors() -> list[dict[str, Any]]:
    if not SECTORS_FILE.exists():
        SECTORS_FILE.write_text(json.dumps(DEFAULT_SECTORS, ensure_ascii=False, indent=2), encoding="utf-8")
    return json.loads(SECTORS_FILE.read_text(encoding="utf-8"))


def save_sectors(sectors: list[dict[str, Any]]):
    SECTORS_FILE.write_text(json.dumps(sectors, ensure_ascii=False, indent=2), encoding="utf-8")


def read_meta(d: Path) -> dict[str, Any] | None:
    f = d / "meta.json"
    if not f.exists():
        return None
    try:
        return json.loads(f.read_text(encoding="utf-8"))
    except Exception:
        return None


def all_meta() -> list[dict[str, Any]]:
    out = []
    for d in REPORTS.iterdir():
        if d.is_dir() and not d.name.startswith("."):
            m = read_meta(d)
            if m:
                out.append(m)
    out.sort(key=lambda m: (m.get("period_key", 0), m.get("uploaded_at", "")), reverse=True)
    return out


def report_dir(rid: str) -> Path:
    if not re.fullmatch(r"[A-Za-z0-9_\-]+", rid):
        raise HTTPException(400, "bad id")
    d = REPORTS / rid
    if not d.is_dir():
        raise HTTPException(404, "report not found")
    return d


def report_key(m: dict[str, Any]) -> tuple:
    """One edition per sector + sub-sector + quarter + type + language; a new upload with the same key
    replaces the old one (not in a fund's AID analysis, which keeps every upload). The sub-sector ("section": internal review / quarterly updates) exists for
    portfolio funds only and is empty elsewhere."""
    # a dated report (a weekly update) is one edition per date; in a sector that holds several
    # reports per date (special topics) the title tells them apart, so a re-upload replaces only its own
    topic = " ".join((m.get("title") or "").lower().split()) if m.get("sector") in MULTI_PER_DATE else ""
    # a fund's AID analyses (section "internal") are separate reports, however many a quarter has:
    # each is its own key (its id; a translation takes its original's), so an upload replaces none
    own = (m.get("translated_from") or m.get("id") or "") if m.get("section") == "internal" else ""
    return (m.get("sector"), m.get("section") or "", m.get("year"), m.get("quarter"), m.get("nature"), m.get("language"), m.get("date") or "", topic, own)


MULTI_PER_DATE = {"macro_analysis", "macro_topics"}  # sectors whose reports of one date are separate reports, told apart by title


def remove_duplicates(meta: dict[str, Any]) -> list[str]:
    """Delete every other report that has the same key as `meta` (and the translations made of
    it). Returns the removed ids."""
    removed = []
    for other in all_meta():
        if other.get("id") != meta.get("id") and report_key(other) == report_key(meta):
            shutil.rmtree(REPORTS / other["id"], ignore_errors=True)
            removed.append(other["id"])
            removed += remove_twins(other["id"], keep=meta.get("id"))
    return removed


# ------------------------------------------------------------------ translations
# Every uploaded report gets a twin in the other language (Chinese <-> English), translated by
# Claude in the background (translate.py): an ordinary report whose meta names its original
# ("translated_from"). An edition of the other language that a person uploads always wins: it
# replaces the translation, and a translation never replaces it. AUTO_TRANSLATE=0 turns the
# automatic translation off (the reader's EN / 中文 switch still asks for one).
AUTO_TRANSLATE = os.environ.get("AUTO_TRANSLATE", "1").strip().lower() not in {"0", "false", "no", "off"}
TRANSLATE_DELAY = float(os.environ.get("TRANSLATE_DELAY", "20"))  # seconds; an AI job's other editions land first
_TR_LOCK = threading.Lock()
_TR_RUNNING: set[str] = set()
_TR_TIMERS: dict[str, threading.Timer] = {}


def reads_as_pdf(meta: dict[str, Any]) -> bool:
    """A fund's quarterly update in portfolio management, uploaded as a PDF: the reader shows the
    PDF's own pages (panel/web/app.js), so it gets no translation (there is no text view to read
    one in). Its text is still extracted for search and the AI chat."""
    if (meta.get("source_ext") or "").lower() != ".pdf" or meta.get("section") != "quarterly":
        return False
    sector = next((s for s in load_sectors() if s.get("id") == meta.get("sector")), None)
    return bool(sector) and sector.get("space") == "portfolio"


def twins_of(rid: str) -> list[dict[str, Any]]:
    return [m for m in all_meta() if m.get("translated_from") == rid]


def remove_twins(rid: str, keep: str | None = None) -> list[str]:
    """Delete the translations made of report rid."""
    gone = []
    for m in twins_of(rid):
        if m["id"] != keep:
            shutil.rmtree(REPORTS / m["id"], ignore_errors=True)
            gone.append(m["id"])
    return gone


def _uploaded_twin(meta: dict[str, Any]) -> dict[str, Any] | None:
    """An edition of the same report in the other language that a person uploaded (or Claude
    wrote with a Skill), if any."""
    want = report_key(dict(meta, language=translator.other(meta.get("language") or "cn")))
    return next((o for o in all_meta() if o["id"] != meta["id"] and not o.get("translated_from") and report_key(o) == want), None)


def translate_report(rid: str, wait: bool = True) -> dict[str, Any]:
    """Make (or make again) the translated twin of report rid. Returns the twin's meta, or
    {"skipped": why} / {"error": what}."""
    d = REPORTS / rid
    meta = read_meta(d) if d.is_dir() else None
    if not meta:
        return {"skipped": "report not found"}
    if meta.get("translated_from"):
        return {"skipped": "this report is itself a translation"}
    if reads_as_pdf(meta):
        return {"skipped": "a fund's quarterly update is read as its PDF"}
    if not ai_assist.enabled():
        return {"skipped": "ANTHROPIC_API_KEY is not set on the server"}
    mine = _uploaded_twin(meta)
    if mine:
        return {"skipped": "the other language was uploaded", "twin": mine["id"]}
    with _TR_LOCK:
        if rid in _TR_RUNNING:
            return {"skipped": "already translating"}
        _TR_RUNNING.add(rid)
    try:
        src, dst, strings = translator.translation_map(d)
        done = translator.translate_strings(strings, src, dst)
        return _install_twin(rid, done, "mock" if ai_assist.mock() else ai_assist.model_name())
    except Exception as exc:  # the original stays as it is; the switch can ask again
        print(f"translate {rid}: {exc}", file=sys.stderr)
        return {"error": str(exc)}
    finally:
        with _TR_LOCK:
            _TR_RUNNING.discard(rid)


def _install_twin(rid: str, done: dict[str, str], by: str) -> dict[str, Any]:
    d = REPORTS / rid
    meta = read_meta(d) if d.is_dir() else None
    if not meta:
        return {"skipped": "the report was removed meanwhile"}
    new_id = f"{meta['sector']}-{meta['year']}Q{meta['quarter']}-{meta['nature']}-{uuid.uuid4().hex[:8]}"
    tmp = REPORTS / f".tr-{new_id}"
    shutil.rmtree(tmp, ignore_errors=True)
    try:
        twin = translator.build_twin(d, tmp, done, new_id, by)
    except Exception:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    with _TR_LOCK:
        if not d.is_dir():
            shutil.rmtree(tmp, ignore_errors=True)
            return {"skipped": "the report was removed meanwhile"}
        clash = [o for o in all_meta() if report_key(o) == report_key(twin)]
        mine = _uploaded_twin(meta) or next((o for o in clash if not o.get("translated_from")), None)
        if mine:  # a person's edition arrived while Claude was translating: theirs stays
            shutil.rmtree(tmp, ignore_errors=True)
            return {"skipped": "the other language was uploaded", "twin": mine["id"]}
        for o in clash + twins_of(rid):
            shutil.rmtree(REPORTS / o["id"], ignore_errors=True)
        tmp.rename(REPORTS / new_id)
    return twin


def schedule_translation(rid: str, delay: float | None = None):
    """Translate report rid in the background after a short wait; a new request for the same
    report within the wait (a run of chat edits) restarts it."""
    if not AUTO_TRANSLATE or not ai_assist.enabled():
        return

    def run():
        with _TR_LOCK:
            _TR_TIMERS.pop(rid, None)
        out = translate_report(rid)
        print(f"translate {rid}: {out.get('id') or out}", file=sys.stderr)

    with _TR_LOCK:
        old = _TR_TIMERS.pop(rid, None)
        if old:
            old.cancel()
        t = threading.Timer(TRANSLATE_DELAY if delay is None else delay, run)
        t.daemon = True
        _TR_TIMERS[rid] = t
        t.start()


def quarter_count(metas: list[dict[str, Any]]) -> int:
    """How many quarters a sector covers: languages and full/summary editions of one quarter count once."""
    return len({(m.get("year"), m.get("quarter")) for m in metas})


def parse_period(s: str | None) -> int | None:
    """Accept '2Q2026', '2026Q2', '2026-2' -> 20262."""
    if not s:
        return None
    m = re.fullmatch(r"\s*(\d)Q(\d{4})\s*", s, re.I) or re.fullmatch(r"\s*(\d{4})Q(\d)\s*", s, re.I)
    if m:
        a, b = m.groups()
        year, q = (int(b), int(a)) if len(a) == 1 else (int(a), int(b))
        return period_key(year, q)
    m = re.fullmatch(r"\s*(\d{4})[-/](\d)\s*", s)
    if m:
        return period_key(int(m.group(1)), int(m.group(2)))
    raise HTTPException(400, f"bad period: {s}")


# ------------------------------------------------------------------- sectors
@app.get("/api/sectors")
def api_sectors():
    sectors = load_sectors()
    metas = all_meta()
    for s in sectors:
        mine = [m for m in metas if m.get("sector") == s["id"]]
        s["report_count"] = quarter_count(mine)
        s["file_count"] = len(mine)
        s["latest_period"] = mine[0]["period"] if mine else None
        s["latest_period_key"] = mine[0]["period_key"] if mine else None
        s["periods"] = sorted({m["period"] for m in mine}, key=lambda p: parse_period(p), reverse=True)
        s["languages"] = sorted({m["language"] for m in mine})
        s["natures"] = sorted({m["nature"] for m in mine})
    return sectors


@app.post("/api/sectors")
def api_add_sector(payload: dict[str, Any]):
    sectors = load_sectors()
    name_en = (payload.get("name_en") or "").strip()
    if not name_en:
        raise HTTPException(400, "name_en required")
    # the site may send the id it chose (a fund of the other portfolio sub-sector with the same
    # name gets a suffix); otherwise the id is the name's slug
    given = str(payload.get("id") or "").strip()
    sid = given if re.fullmatch(r"[a-z0-9_]{1,80}", given) else (re.sub(r"[^a-z0-9]+", "_", name_en.lower()).strip("_") or f"sector_{uuid.uuid4().hex[:6]}")
    if any(s["id"] == sid for s in sectors):
        raise HTTPException(409, "sector exists")
    code = (payload.get("code") or "".join(w[0] for w in name_en.split()[:3])).upper()[:4]
    sectors.append({
        "id": sid, "code": code, "name_en": name_en, "name_cn": (payload.get("name_cn") or name_en).strip(),
        # an empty region is kept as given (portfolio funds have none); only a missing one defaults
        "region": payload["region"] if payload.get("region") is not None else "Global",
        "coverage_en": payload.get("coverage_en") or [], "coverage_cn": payload.get("coverage_cn") or [],
        "status": payload.get("status") or "active",
        # which dashboard lists it: "research" (the default) or "portfolio" (Portfolio management)
        "space": payload.get("space") or "research",
    })
    if payload.get("section"):  # the portfolio sub-sector the fund belongs to
        sectors[-1]["section"] = str(payload["section"])
    if payload.get("category"):  # the strategy group a fund is shown under (Private Credit, ABF, ...)
        sectors[-1]["category"] = str(payload["category"])
    save_sectors(sectors)
    return sectors[-1]


@app.put("/api/sectors-order")
def api_order_sectors(payload: dict[str, Any]):
    """Reorder sectors: payload {"order": [sector ids in the desired order]}."""
    sectors = load_sectors()
    order = [x for x in payload.get("order", []) if isinstance(x, str)]
    by_id = {s["id"]: s for s in sectors}
    if set(order) != set(by_id):
        raise HTTPException(400, "order must list every sector id exactly once")
    new = [by_id[i] for i in order]
    save_sectors(new)
    return new


@app.put("/api/sectors/{sid}")
def api_update_sector(sid: str, payload: dict[str, Any]):
    sectors = load_sectors()
    for s in sectors:
        if s["id"] == sid:
            if "name_en" in payload and not (payload["name_en"] or "").strip():
                raise HTTPException(400, "name_en required")
            for k in ("code", "name_en", "name_cn", "region", "coverage_en", "coverage_cn", "status", "space", "section", "category"):
                if k in payload and payload[k] is not None:
                    s[k] = payload[k]
            save_sectors(sectors)
            return s
    raise HTTPException(404, "sector not found")


@app.delete("/api/sectors/{sid}")
def api_delete_sector(sid: str):
    sectors = load_sectors()
    if any(m.get("sector") == sid for m in all_meta()):
        raise HTTPException(409, "sector still has reports")
    new = [s for s in sectors if s["id"] != sid]
    if len(new) == len(sectors):
        raise HTTPException(404, "sector not found")
    save_sectors(new)
    return {"ok": True}


# ------------------------------------------------------------------- reports
@app.get("/api/reports")
def api_reports(sector: str | None = None, year: int | None = None, quarter: int | None = None,
                nature: str | None = None, language: str | None = None,
                period_from: str | None = None, period_to: str | None = None, q: str | None = None,
                limit: int | None = None):
    metas = all_meta()
    pf, pt = parse_period(period_from), parse_period(period_to)
    out = []
    for m in metas:
        if sector and m.get("sector") != sector:
            continue
        if year and m.get("year") != year:
            continue
        if quarter and m.get("quarter") != quarter:
            continue
        if nature and m.get("nature") != nature:
            continue
        if language and m.get("language") != language:
            continue
        if pf and m.get("period_key", 0) < pf:
            continue
        if pt and m.get("period_key", 0) > pt:
            continue
        if q:
            hay = " ".join([m.get("title", ""), " ".join(m.get("keywords", [])), m.get("source_name", "")]).lower()
            if q.lower() not in hay:
                continue
        out.append(m)
    if limit:
        out = out[:limit]
    return out


@app.get("/api/reports/recent")
def api_recent(limit: int = 6, language: str | None = None, nature: str | None = None):
    metas = all_meta()
    if language:
        metas = [m for m in metas if m.get("language") == language]
    if nature:
        metas = [m for m in metas if m.get("nature") == nature]
    metas.sort(key=lambda m: m.get("uploaded_at", ""), reverse=True)
    return metas[:limit]


@app.get("/api/reports/{rid}")
def api_report(rid: str):
    d = report_dir(rid)
    meta = read_meta(d)
    content = json.loads((d / "content.json").read_text(encoding="utf-8"))
    return {"meta": meta, "content": content}


@app.put("/api/reports/{rid}")
def api_update_report(rid: str, payload: dict[str, Any]):
    d = report_dir(rid)
    meta = read_meta(d) or {}
    for k in ("title", "nature", "language", "sector"):
        if k in payload and payload[k]:
            meta[k] = payload[k]
    if "section" in payload:  # the portfolio sub-sector; empty for research reports
        meta["section"] = str(payload.get("section") or "")
    if "keywords" in payload:
        kws = payload["keywords"]
        if isinstance(kws, str):
            kws = [k.strip() for k in re.split(r"[,，;；]", kws) if k.strip()]
        meta["keywords"] = kws
    if "year" in payload and "quarter" in payload:
        y, qq = int(payload["year"]), int(payload["quarter"])
        if not (1 <= qq <= 4):
            raise HTTPException(400, "quarter must be 1-4")
        meta.update(year=y, quarter=qq, period=period_label(y, qq), period_key=period_key(y, qq))
    meta["updated_at"] = now_iso()
    (d / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    meta["replaced"] = remove_duplicates(meta)
    # its translation follows: the same sector, quarter and type at once, the words when Claude is done
    for twin in twins_of(rid):
        for k in ("sector", "section", "year", "quarter", "period", "period_key", "nature", "date"):
            if k in meta:
                twin[k] = meta[k]
        (REPORTS / twin["id"] / "meta.json").write_text(json.dumps(twin, ensure_ascii=False, indent=2), encoding="utf-8")
    if not meta.get("translated_from") and ("title" in payload or "keywords" in payload or "language" in payload):
        schedule_translation(rid)
    return meta


@app.put("/api/reports/{rid}/content")
def api_update_content(rid: str, payload: dict[str, Any]):
    """The report as edited on the page (the reader's editing mode): {blocks, title?}. Blocks the
    page sends back unchanged stay exactly as they were; see report_edit.py."""
    d = report_dir(rid)
    meta = read_meta(d) or {}
    old = json.loads((d / "content.json").read_text(encoding="utf-8"))
    img_dir = d / "images"
    images = {f.name for f in img_dir.iterdir() if f.is_file()} if img_dir.is_dir() else set()
    try:
        meta, content = report_edit.apply(meta, old, payload.get("blocks"), payload.get("title"), images,
                                          report_edit.table_renderer(img_dir), now_iso())
    except report_edit.EditError as e:
        raise HTTPException(400, str(e))
    (d / "content.json").write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")
    (d / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    # the translation follows the edited original (an uploaded edition of the other language stays)
    if not meta.get("translated_from") and twins_of(rid):
        schedule_translation(rid)
    return {"meta": meta, "content": content}


EDIT_IMAGE_TYPES = {b"\x89PNG": ".png", b"\xff\xd8\xff": ".jpg", b"GIF8": ".gif", b"RIFF": ".webp"}


@app.post("/api/reports/{rid}/images")
async def api_add_image(rid: str, file: UploadFile = File(...)):
    """A picture inserted into the report in the editing mode: stored next to the report's own
    pictures; the block that shows it is saved with the content (PUT .../content)."""
    d = report_dir(rid)
    data = await file.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "the picture is larger than 10 MB")
    ext = next((e for magic, e in EDIT_IMAGE_TYPES.items() if data.startswith(magic)), None)
    if not ext or (ext == ".webp" and data[8:12] != b"WEBP"):
        raise HTTPException(400, "only PNG, JPEG, GIF or WebP pictures")
    name = f"edit_{uuid.uuid4().hex[:10]}{ext}"
    (d / "images").mkdir(exist_ok=True)
    (d / "images" / name).write_bytes(data)
    return {"name": name}


@app.delete("/api/reports/{rid}")
def api_delete_report(rid: str):
    d = report_dir(rid)
    shutil.rmtree(d)
    return {"ok": True, "removed": remove_twins(rid)}


@app.post("/api/reports/{rid}/translate")
async def api_translate(rid: str):
    """The report in the other language: its translation (made now by Claude if there is none
    yet), or the edition of the other language that was uploaded."""
    meta = read_meta(report_dir(rid)) or {}
    if meta.get("translated_from"):  # already a translation: its original is the other language
        orig = read_meta(REPORTS / meta["translated_from"]) if (REPORTS / meta["translated_from"]).is_dir() else None
        if orig:
            return orig
    have = next((m for m in twins_of(rid)), None) or _uploaded_twin(meta)
    if have:
        return have
    out = await run_in_threadpool(translate_report, rid)
    if out.get("id"):
        return out
    if out.get("twin"):
        return read_meta(REPORTS / out["twin"])
    if "ANTHROPIC_API_KEY" in str(out.get("skipped", "")):
        raise HTTPException(503, out["skipped"])
    raise HTTPException(409 if out.get("skipped") else 422, out.get("skipped") or out.get("error") or "translation failed")


@app.post("/api/reports/{rid}/reparse")
def api_reparse(rid: str):
    d = report_dir(rid)
    meta = read_meta(d) or {}
    src = next((p for p in d.iterdir() if p.name.startswith("source.")), None)
    if not src:
        raise HTTPException(404, "source file missing")
    img_dir = d / "images"
    shutil.rmtree(img_dir, ignore_errors=True)
    parsed = parse_report(src, img_dir)
    _write_content(d, meta, parsed, keep_title=True)
    if not meta.get("translated_from"):
        schedule_translation(rid)
    return read_meta(d)


@app.get("/api/reports/{rid}/images/{name}")
def api_image(rid: str, name: str):
    d = report_dir(rid)
    if not re.fullmatch(r"[A-Za-z0-9_.\-]+", name):
        raise HTTPException(400, "bad name")
    f = d / "images" / name
    if not f.exists():
        raise HTTPException(404, "image not found")
    return FileResponse(f)


@app.get("/api/reports/{rid}/source")
def api_source(rid: str):
    d = report_dir(rid)
    meta = read_meta(d) or {}
    src = next((p for p in d.iterdir() if p.name.startswith("source.")), None)
    if not src:
        raise HTTPException(404, "source file missing")
    return FileResponse(src, filename=meta.get("source_name") or src.name)


def _write_content(d: Path, meta: dict[str, Any], parsed: dict[str, Any], keep_title: bool = False):
    content = {"blocks": parsed["blocks"], "exhibits": parsed["exhibits"], "stats": parsed["stats"]}
    (d / "content.json").write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")
    if not keep_title or not meta.get("title"):
        meta["title"] = parsed["title"]
    if not meta.get("keywords"):
        meta["keywords"] = parsed["keywords"]
    if not meta.get("language"):
        meta["language"] = parsed["language"]
    meta["stats"] = parsed["stats"]
    meta["exhibit_count"] = len(parsed["exhibits"])
    for k in ("subtitle", "masthead", "coverage", "publish_date"):
        if parsed.get(k):
            meta[k] = parsed[k]
    meta["toc"] = [{"level": b["level"], "text": b["text"]} for b in parsed["blocks"] if b["type"] == "heading"][:60]
    first = next((b["text"] for b in parsed["blocks"] if b["type"] == "paragraph" and len(b.get("text", "")) > 60), "")
    meta["summary"] = first[:220]
    (d / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")


def ingest_report(src_path: Path, source_name: str, sector: str, year: int | None, quarter: int | None,
                  nature: str = "full", language: str = "", title: str = "", keywords: str = "", section: str = "",
                  date: str = "") -> dict[str, Any]:
    """Store one .docx / .pdf (or a picture, kept as a one-slide report) as a report: copy it into a new report folder, parse it, write meta +
    content, and replace any earlier edition with the same sector, quarter, type and language (and
    date, for a dated report such as a weekly update).
    Used by the upload endpoint and by AI generation."""
    sectors = load_sectors()
    if not any(s["id"] == sector for s in sectors):
        raise HTTPException(400, "unknown sector")
    cy, cq = current_quarter()
    year = year or cy
    quarter = quarter or cq
    if not (1 <= quarter <= 4):
        raise HTTPException(400, "quarter must be 1-4")
    if nature not in ("full", "summary"):
        raise HTTPException(400, "nature must be full or summary")
    ext = Path(source_name or "").suffix.lower()
    if ext not in UPLOAD_EXTS + (SLIDES_EXT,):
        raise HTTPException(400, UNSUPPORTED)

    rid = f"{sector}-{year}Q{quarter}-{nature}-{uuid.uuid4().hex[:8]}"
    d = REPORTS / rid
    d.mkdir(parents=True)
    src = d / f"source{ext}"
    shutil.copyfile(src_path, src)
    try:
        parsed = fill_from_file_name(parse_report(src, d / "images"), source_name)
    except Exception as e:  # keep the data folder clean on failure
        shutil.rmtree(d, ignore_errors=True)
        raise HTTPException(422, f"Could not parse report: {e}")

    kws = [k.strip() for k in re.split(r"[,，;；]", keywords or "") if k.strip()]
    meta = {
        "id": rid,
        "title": (title or "").strip(),
        "sector": sector,
        "year": year,
        "quarter": quarter,
        "period": period_label(year, quarter),
        "period_key": period_key(year, quarter),
        "nature": nature,
        "language": language if language in ("en", "cn") else "",
        "section": (section or "").strip(),
        "keywords": kws,
        "source_name": source_name,
        "source_ext": ext,
        "uploaded_at": now_iso(),
    }
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", (date or "").strip()):
        meta["date"] = date.strip()
    _write_content(d, meta, parsed, keep_title=bool(meta["title"]))
    saved = read_meta(d) or meta
    # same sector + quarter + type + language already present: this upload replaces it (an AID
    # analysis never replaces another: see report_key)
    saved["replaced"] = remove_duplicates(saved)
    # and the other language follows in the background (unless that edition was uploaded too)
    schedule_translation(rid)
    saved["translating"] = AUTO_TRANSLATE and ai_assist.enabled() and not _uploaded_twin(saved) and not reads_as_pdf(saved)
    return saved


UNSUPPORTED = "Only .docx, .pdf and .pptx reports or images (.png .jpg .webp .gif .bmp) are supported"


@app.post("/api/upload")
async def api_upload(file: list[UploadFile] = File(...), sector: str = Form(...), year: int | None = Form(None),
                     quarter: int | None = Form(None), nature: str = Form("full"), language: str = Form(""),
                     title: str = Form(""), keywords: str = Form(""), section: str = Form(""), date: str = Form("")):
    """One report from one file; or from several pictures (a fund's slides), which become one
    report with a slide each, in the order sent (kept together as source.zip)."""
    files = [f for f in file if f.filename]
    if not files:
        raise HTTPException(400, "no file")
    exts = [Path(f.filename or "").suffix.lower() for f in files]
    if any(ext not in UPLOAD_EXTS for ext in exts):
        raise HTTPException(400, UNSUPPORTED)
    if len(files) > 1 and any(ext not in IMAGE_EXTS for ext in exts):
        raise HTTPException(400, "Several files can be uploaded together only when all are images (one slide each)")
    tag = uuid.uuid4().hex[:8]
    if len(files) == 1:
        tmp = REPORTS / f".upload-{tag}{exts[0]}"
        source_name = files[0].filename or f"report{exts[0]}"
        with tmp.open("wb") as fh:
            shutil.copyfileobj(files[0].file, fh)
    else:
        tmp = REPORTS / f".upload-{tag}{SLIDES_EXT}"
        source_name = Path(files[0].filename).stem + SLIDES_EXT
        with zipfile.ZipFile(tmp, "w") as zf:  # names keep the order: 01-..., 02-...
            for i, (f, ext) in enumerate(zip(files, exts), start=1):
                zf.writestr(f"{i:02d}-{Path(f.filename).stem[:60]}{ext}", f.file.read())
    try:
        # off the event loop: reading pictures waits on Claude for a while
        return await run_in_threadpool(ingest_report, tmp, source_name, sector, year, quarter, nature, language, title, keywords, section, date)
    finally:
        tmp.unlink(missing_ok=True)


# -------------------------------------------------------------------- AI: generation + chat
def _ai_err(exc: Exception) -> HTTPException:
    if isinstance(exc, ai_assist.MissingKeyError):
        return HTTPException(503, str(exc))
    return HTTPException(422, str(exc))


@app.get("/api/ai/config")
def ai_config():
    """Which sectors can be generated by a Skill, and whether the API is usable on this server."""
    try:
        skills = ai_assist.load_skills()
    except ai_assist.AIError as exc:
        raise _ai_err(exc)
    return {"enabled": ai_assist.enabled(), "mock": ai_assist.mock(), "model": ai_assist.model_name(),
            "sectors": {sid: v.get("name") or v["skill_id"] for sid, v in skills.items()}}


@app.post("/api/ai/generate")
async def ai_generate(files: list[UploadFile] = File(...), sector: str = Form(...), year: int = Form(0), quarter: int = Form(0),
                      language: str = Form("en"), title: str = Form(""), date: str = Form(""), week: str = Form("")):
    """Start a generation job from the dropped source files (multipart, like a manual upload). A dated
    job (the Macro / Market weekly update) gives a date instead of a year and quarter."""
    s = next((x for x in load_sectors() if x["id"] == sector), None)
    if not s:
        raise HTTPException(400, "unknown sector")
    job_id, d = ai_assist.new_job_dir()
    saved = []
    for up in files:
        name = Path(up.filename or "").name
        if not name:
            continue
        dest = d / "in" / name
        with dest.open("wb") as fh:
            shutil.copyfileobj(up.file, fh)
        saved.append(dest)

    def ingest(path, source_name, sector_id, y, q, nature, lang, ttl, keywords, date_=""):
        return ingest_report(Path(path), source_name, sector_id, y, q, nature, lang, ttl, keywords, "", date_)

    try:
        job = ai_assist.start_generation(job_id, {"sector": sector, "year": year, "quarter": quarter, "language": language, "title": title, "date": date, "week": week},
                                         saved, ingest, s.get("name_en") or sector)
    except ai_assist.AIError as exc:
        shutil.rmtree(d, ignore_errors=True)
        raise _ai_err(exc)
    return {"ok": True, "job": job["id"]}


@app.post("/api/ai/jobs/{job_id}/recover")
def ai_job_recover(job_id: str):
    """A failed job whose documents Claude had written: fetch them and add them to the panel."""
    def ingest(path, source_name, sector_id, y, q, nature, lang, ttl, keywords, date_=""):
        return ingest_report(Path(path), source_name, sector_id, y, q, nature, lang, ttl, keywords, "", date_)

    try:
        return ai_assist.recover_job(job_id, ingest)
    except ai_assist.AIError as exc:
        raise _ai_err(exc)


@app.get("/api/ai/jobs/{job_id}")
def ai_job(job_id: str):
    try:
        return ai_assist.job_status(job_id)
    except ai_assist.AIError as exc:
        raise HTTPException(404, str(exc))


@app.get("/api/ai/jobs/{job_id}/files/{name}")
def ai_job_file(job_id: str, name: str):
    """One generated document, for the page to save into the folder the user picked."""
    try:
        f = ai_assist.job_file(job_id, name)
    except ai_assist.AIError as exc:
        raise HTTPException(404, str(exc))
    return FileResponse(f, filename=f.name, media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document")


@app.post("/api/ai/chat")
def ai_chat(payload: dict[str, Any]):
    """One reply of the editing chat: {report_id, messages: [{role, content}, ...]}. Edits are saved
    into the report at once; the answer says whether the report changed."""
    rid = str(payload.get("report_id") or "")
    if not rid:
        raise HTTPException(400, "open a report first: the chat edits the report on screen")
    d = report_dir(rid)
    msgs = payload.get("messages") or []
    if not isinstance(msgs, list):
        raise HTTPException(400, "messages must be a list")
    try:
        out = ai_assist.chat(d, msgs)
    except ai_assist.AIError as exc:
        raise _ai_err(exc)
    if out.get("changed") and not (read_meta(d) or {}).get("translated_from"):
        schedule_translation(rid, delay=90)  # after the run of edits, the translation follows
    return out


@app.get("/api/meta")
def api_meta():
    y, q = current_quarter()
    metas = all_meta()
    years = sorted({m["year"] for m in metas} | {y}, reverse=True)
    return {"current_year": y, "current_quarter": q, "years": years, "report_count": len(metas), "auth": auth_enabled()}


@app.get("/data/news.json")
def news_data():
    """News tracker data; the GitHub Pages build copies the same file to data/news.json."""
    if not NEWS_DATA.exists() and NEWS_REPO_DATA.exists():  # NEWS_DATA_DIR set, no run yet: the repository's copy
        return FileResponse(NEWS_REPO_DATA, media_type="application/json")
    if not NEWS_DATA.exists():
        raise HTTPException(404, "news data not found; run news/scripts/update_news.py")
    return FileResponse(NEWS_DATA, media_type="application/json")


# -------------------------------------------------------------------- news refresh on this server
# The "Refresh news" button runs news/scripts/update_news.py here (today's news) instead of
# dispatching the GitHub workflow, which only the static site needs. One run at a time; the
# script inherits this process's environment (ANTHROPIC_API_KEY, HF_TOKEN) and interpreter.
NEWS_SCRIPT = REPO / "news" / "scripts" / "update_news.py"
NEWS_REFRESH_TIMEOUT = 150 * 60  # batch mode waits on Claude's Message Batches (usually under an hour)
_news_lock = threading.Lock()
_news_job: dict[str, Any] = {"state": "idle"}


def _news_job_view() -> dict[str, Any]:
    with _news_lock:
        return dict(_news_job)


def _run_news_refresh() -> None:
    cmd = [sys.executable, str(NEWS_SCRIPT), "--recent-days", "1"]
    ok, log = False, ""
    try:
        proc = subprocess.run(cmd, cwd=str(REPO), capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=NEWS_REFRESH_TIMEOUT)
        ok = proc.returncode == 0
        log = (proc.stderr or "") + (proc.stdout or "")
    except subprocess.TimeoutExpired:
        log = f"update_news.py did not finish within {NEWS_REFRESH_TIMEOUT // 60} minutes"
    except Exception as e:  # noqa: BLE001
        log = f"could not run update_news.py: {e}"
    with _news_lock:
        _news_job.update({"state": "done" if ok else "error", "ok": ok, "finished_at": datetime.now(timezone.utc).isoformat(),
                          "log": log.strip()[-3000:]})


@app.post("/api/news/refresh")
def news_refresh_start():
    """Start today's news update on this server (no-op when one is already running)."""
    if not NEWS_SCRIPT.exists():
        raise HTTPException(404, "news updater not found")
    with _news_lock:
        if _news_job.get("state") != "running":
            _news_job.clear()
            _news_job.update({"state": "running", "ok": None, "started_at": datetime.now(timezone.utc).isoformat(), "finished_at": None, "log": ""})
            threading.Thread(target=_run_news_refresh, daemon=True).start()
        return dict(_news_job)


@app.get("/api/news/refresh")
def news_refresh_status():
    return _news_job_view()


# -------------------------------------------------------------------- fund key factors
def _factors_module():
    """factors/scripts/extract_factors.py, imported on first use (it needs the anthropic package)."""
    scripts = str(FACTORS / "scripts")
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    import extract_factors
    return extract_factors


@app.get("/data/factors/{path:path}")
def factors_data(path: str):
    """Fund key factors data and source images; the GitHub Pages build copies them to data/factors/."""
    base = (FACTORS / "data").resolve()
    f = (base / path).resolve()
    if not f.is_file() or not f.is_relative_to(base):
        raise HTTPException(404, "not found")
    return FileResponse(f)


@app.post("/api/factors/upload")
def factors_upload(file: UploadFile = File(...), tab: str = Form(...), year: int = Form(...), month: int = Form(...)):
    """Read an uploaded image with Claude and save it as that month's data (replacing any earlier upload)."""
    ef = _factors_module()
    by_type = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif"}
    ext = Path(file.filename or "").suffix.lower() or by_type.get(file.content_type or "", "")
    try:
        doc = ef.extract(tab, year, month, file.file.read(), ext)
    except ef.MissingKeyError as exc:
        raise HTTPException(503, f"{exc}. Set ANTHROPIC_API_KEY before starting the server.")
    except ef.ExtractionError as exc:
        raise HTTPException(422, str(exc))
    return {"ok": True, "tab": doc["tab"], "year": doc["year"], "month": doc["month"], "warnings": doc.get("warnings") or []}


@app.post("/api/factors/{tab}/{ym}/translate")
def factors_translate(tab: str, ym: str):
    """Create the English labels of a month that still shows Chinese (Claude translates them)."""
    ef = _factors_module()
    try:
        doc = ef.translate_month(tab, ym)
    except ef.MissingKeyError as exc:
        raise HTTPException(503, f"{exc}. Set ANTHROPIC_API_KEY before starting the server.")
    except ef.ExtractionError as exc:
        raise HTTPException(422, str(exc))
    return {"ok": True, "count": len(doc.get("en") or {})}


@app.post("/api/factors/{tab}/{ym}/move")
def factors_move(tab: str, ym: str, payload: dict[str, Any]):
    """File a month under another date: {"year": 2026, "month": 9, "replace": false}."""
    ef = _factors_module()
    try:
        doc = ef.move_month(tab, ym, int(payload.get("year") or 0), int(payload.get("month") or 0), bool(payload.get("replace")))
    except (TypeError, ValueError):
        raise HTTPException(422, "year and month must be numbers")
    except ef.ExtractionError as exc:
        raise HTTPException(409 if "already has data" in str(exc) else 422, str(exc))
    return {"ok": True, "tab": doc["tab"], "year": doc["year"], "month": doc["month"]}


@app.put("/api/factors/{tab}/{ym}/notes")
def factors_notes(tab: str, ym: str, payload: dict[str, Any]):
    """Save a month's notes and which of its warnings they explain: {"notes": [...], "dismissed": [...]}."""
    ef = _factors_module()
    try:
        doc = ef.set_notes(tab, ym, payload.get("notes") or [], payload.get("dismissed") or [])
    except ef.ExtractionError as exc:
        raise HTTPException(422, str(exc))
    return {"ok": True, "notes": doc["notes"], "dismissed": doc["dismissed"]}


@app.put("/api/factors/{tab}/{ym}/tables")
def factors_tables(tab: str, ym: str, payload: dict[str, Any]):
    """Save tables edited on the page (fund performance, annual performance, annual budget): {"tables": [...]}."""
    ef = _factors_module()
    try:
        doc = ef.set_tables(tab, ym, payload.get("tables"))
    except ef.ExtractionError as exc:
        raise HTTPException(422, str(exc))
    return {"ok": True, "doc": doc}


@app.put("/api/factors/{tab}/{ym}/chart")
def factors_chart(tab: str, ym: str, payload: dict[str, Any]):
    """Save budget completion bars edited on the page: {"sections": [...], "legend": {...}}."""
    ef = _factors_module()
    if tab != "budget":
        raise HTTPException(422, "only the budget completion charts can be edited this way")
    try:
        doc = ef.set_budget(ym, payload.get("sections"), payload.get("legend"))
    except ef.ExtractionError as exc:
        raise HTTPException(422, str(exc))
    return {"ok": True, "doc": doc}


# -------------------------------------------------------------------- macro / market
def _macro_module():
    """macro/scripts/extract_macro.py, imported on first use (it needs the anthropic package)."""
    for scripts in (str(MACRO / "scripts"), str(FACTORS / "scripts")):
        if scripts not in sys.path:
            sys.path.insert(0, scripts)
    import extract_macro
    return extract_macro


@app.get("/data/macro/{path:path}")
def macro_data(path: str):
    """Macro / Market briefs and their slide images; the GitHub Pages build copies them to data/macro/."""
    base = (MACRO / "data").resolve()
    f = (base / path).resolve()
    if not f.is_file() or not f.is_relative_to(base):
        raise HTTPException(404, "not found")
    return FileResponse(f)


@app.post("/api/macro/upload")
def macro_upload(files: list[UploadFile] = File(...), year: int = Form(...), month: int = Form(...), title: str = Form(""), topic: str = Form("rates")):
    """Read the dropped slide images with Claude, in the order given, and save them as the month's brief
    of the topic (weekly updates, rate expectations), replacing any earlier upload for that month."""
    em = _macro_module()
    if topic not in em.TOPICS:
        raise HTTPException(400, f"topic must be one of {', '.join(em.TOPICS)}")
    by_type = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif"}
    images = []
    for up in files:
        ext = Path(up.filename or "").suffix.lower() or by_type.get(up.content_type or "", "")
        images.append((up.file.read(), ext))
    try:
        doc = em.extract(year, month, title, images, topic=topic)
    except em.MissingKeyError as exc:
        raise HTTPException(503, f"{exc}. Set ANTHROPIC_API_KEY before starting the server.")
    except em.ExtractionError as exc:
        raise HTTPException(422, str(exc))
    return {"ok": True, "topic": topic, "year": doc["year"], "month": doc["month"], "pages": len(doc["pages"]), "warnings": doc.get("warnings") or []}


@app.post("/api/macro/{topic}/{ym}/translate")
def macro_translate(topic: str, ym: str):
    """Create the English labels of a brief that still shows Chinese (Claude translates them)."""
    em = _macro_module()
    if topic not in em.TOPICS:
        raise HTTPException(400, f"topic must be one of {', '.join(em.TOPICS)}")
    try:
        doc = em.translate_month(ym, topic=topic)
    except em.MissingKeyError as exc:
        raise HTTPException(503, f"{exc}. Set ANTHROPIC_API_KEY before starting the server.")
    except em.ExtractionError as exc:
        raise HTTPException(422, str(exc))
    return {"ok": True, "count": len(doc.get("en") or {})}


@app.put("/api/macro/{topic}/{key}")
def macro_edit(topic: str, key: str, payload: dict[str, Any]):
    """Save a slide brief as edited on its page: {title, pages, warnings}."""
    em = _macro_module()
    try:
        doc = em.set_doc(topic, key, payload)
    except em.ExtractionError as exc:
        raise HTTPException(400, str(exc))
    return {"ok": True, "doc": doc}


# -------------------------------------------------------------------- static
@app.exception_handler(HTTPException)
async def http_exc(_, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


@app.middleware("http")
async def no_cache_static(request, call_next):
    """Frontend files change between versions; make browsers revalidate them."""
    response = await call_next(request)
    if not request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-cache"
    return response


# ------------------------------------------------------------------ Fund Pitch
# The Fund Pitch site (https://gallon00920.github.io/fund-pitch/, repository Gallon00920/fund-pitch)
# is part of this website at /fund-pitch/, its investor page only. Its files are fetched live from
# that repository (where its admins save new funds), so this site and github.io always show the
# same thing; a copy kept a minute in memory saves a fetch per click. When GitHub cannot be reached
# the copy in fundpitch/web/ (refreshed by fundpitch/sync.py) is served. fundpitch/portal.html is
# added to its page: it removes sign-in and the admin tools, and adds the tab back to the portal.
FUNDPITCH = REPO / "fundpitch"
FUNDPITCH_SOURCE = os.environ.get("FUNDPITCH_SOURCE", "https://raw.githubusercontent.com/Gallon00920/fund-pitch/main/").strip()
FUNDPITCH_LIVE = os.environ.get("FUNDPITCH_LIVE", "1").strip().lower() not in {"0", "false", "no", "off"}
FUNDPITCH_TTL = float(os.environ.get("FUNDPITCH_TTL", "60") or 60)
FUNDPITCH_TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                   ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                   ".svg": "image/svg+xml", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2"}
_fp_cache: dict[str, tuple[float, bytes]] = {}
_fp_lock = threading.Lock()


def _fundpitch_bytes(name: str) -> bytes | None:
    """One file of the Fund Pitch site: from GitHub (a minute's copy kept), else fundpitch/web/."""
    now = time.time()
    with _fp_lock:
        hit = _fp_cache.get(name)
    if hit and now - hit[0] < FUNDPITCH_TTL:
        return hit[1]
    if FUNDPITCH_LIVE and FUNDPITCH_SOURCE:
        try:
            ensure_truststore()
            req = urllib.request.Request(FUNDPITCH_SOURCE + urllib.parse.quote(name), headers={"User-Agent": "research-portal", "Cache-Control": "no-cache"})
            with urllib.request.urlopen(req, timeout=8) as r:
                data = r.read()
            with _fp_lock:
                _fp_cache[name] = (now, data)
            return data
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return None
        except Exception as exc:  # offline: the last copy fetched, else the one in the repository
            print(f"fund-pitch: {name}: GitHub not reachable ({exc}); serving the local copy", file=sys.stderr)
    if hit:
        return hit[1]
    base = (FUNDPITCH / "web").resolve()
    f = (base / name).resolve()
    return f.read_bytes() if f.is_file() and f.is_relative_to(base) else None


@app.get("/fund-pitch")
def fundpitch_root():
    return RedirectResponse("/fund-pitch/", status_code=302)


@app.get("/fund-pitch/{path:path}")
def fundpitch_files(path: str):
    name = path or "index.html"
    ext = Path(name).suffix.lower()
    # the investor page only: the page, its styles, scripts, pictures and fund data
    if not (name == "index.html" or (re.fullmatch(r"(css|js|assets|data)/[A-Za-z0-9_.\-/]+", name) and ".." not in name)) or ext not in FUNDPITCH_TYPES:
        raise HTTPException(404, "not found")
    data = _fundpitch_bytes(name)
    if data is None:
        raise HTTPException(404, "not found")
    if name == "index.html":
        glue = (FUNDPITCH / "portal.html").read_text(encoding="utf-8")
        page = data.decode("utf-8")
        page = page.replace("</body>", glue + "\n</body>", 1) if "</body>" in page else page + glue
        data = page.encode("utf-8")
    from fastapi.responses import Response

    return Response(data, media_type=FUNDPITCH_TYPES[ext], headers={"Cache-Control": "no-cache"})


@app.get("/{path:path}")
def static_file(path: str):
    """Frontend files from web/, panel/web/, news/web/ and factors/web/ as one flat tree (index.html at /)."""
    name = path or "index.html"
    for d in STATIC_DIRS:
        base = d.resolve()
        f = (base / name).resolve()
        if f.is_file() and f.is_relative_to(base):
            # the PDF reader's module scripts must be sent as JavaScript (browsers refuse them
            # otherwise), whatever the server's own list of file types says
            return FileResponse(f, media_type=STATIC_TYPES.get(f.suffix.lower()))
    raise HTTPException(404, "not found")


STATIC_TYPES = {".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm", ".bcmap": "application/octet-stream"}


if __name__ == "__main__":
    import uvicorn

    if not auth_enabled():
        print("PANEL_PASSWORD=open: the panel is open to anyone who can reach it (fine for local use).")
    elif PANEL_PASSWORD == DEFAULT_PASSWORD:
        print("Sign-in uses the built-in password; set PANEL_PASSWORD to change it.")
    uvicorn.run("server:app", host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8765")), reload=False, app_dir=str(ROOT / "backend"))
