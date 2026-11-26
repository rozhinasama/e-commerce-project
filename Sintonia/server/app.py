import argparse
import base64
import binascii
from datetime import date
from contextlib import closing, contextmanager
import getpass
import hashlib
import hmac
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import ssl
from threading import Lock
import time
from urllib.parse import quote, urlsplit
import uuid

ROOT = Path(__file__).resolve().parent.parent
COOKIE = "sintonia_session"
SESSION_AGE = 7 * 24 * 3600
MAX_BODY = 4 * 1024 * 1024
FILE_LIMIT = 2 * 1024 * 1024
PROJECT_FILE_LIMIT = 25 * 1024 * 1024
INVITATION_WINDOW = 24 * 60 * 60 * 1000
ID_PATTERN = r"[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"
WORKSPACE_ROUTE = re.compile(rf"/api/workspaces/({ID_PATTERN})(?:/([a-f0-9]{{32}})(/download)?)?")
PERSON_PATTERN = r"p(?:[1-9]|[12]\d|30)|u-[a-f0-9]{32}"
PROFILE_DEFAULTS = {
    "name": "", "category": "یادگیری زبان", "skill": "انگلیسی", "level": "متوسط",
    "time": "۴ تا ۶ ساعت", "slot": "آخر هفته", "goal": "تمرین و استمرار",
    "mode": "آنلاین", "commit": "هفته‌ای دو جلسه", "style": "جلسه منظم",
    "output": "گزارش پیشرفت", "city": "", "interests": "", "experience": "",
    "tools": "", "bio": "",
}
FIELDS = {
    "category": 80, "skill": 80, "level": 80, "time": 80, "slot": 80,
    "goal": 80, "mode": 80, "commit": 80, "style": 80, "output": 80,
}
PROFILE_FIELDS = {
    **FIELDS, "name": 55, "city": 45, "interests": 160, "experience": 600,
    "tools": 160, "bio": 600,
}
PROJECT_FIELDS = {**FIELDS, "title": 80, "schedule": 110, "description": 600}

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, alias TEXT UNIQUE NOT NULL, password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    active INTEGER NOT NULL DEFAULT 1, plus INTEGER NOT NULL DEFAULT 0,
    locked_plus INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0,
    profile TEXT NOT NULL, projects TEXT NOT NULL DEFAULT '[]',
    demo_requests TEXT NOT NULL DEFAULT '[]', created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
    owner TEXT NOT NULL REFERENCES users(id), id TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY(owner, id),
    CHECK (json_valid(data) AND json_extract(data, '$.id') IS id)
);
CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS invitations (
    id TEXT PRIMARY KEY, sender TEXT NOT NULL REFERENCES users(id),
    recipient TEXT NOT NULL REFERENCES users(id), project TEXT NOT NULL,
    message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','accepted','declined','cancelled','departed')),
    created INTEGER NOT NULL,
    workspace_role TEXT NOT NULL DEFAULT 'editor' CHECK (workspace_role IN ('editor','viewer')),
    CHECK (sender <> recipient)
);
CREATE INDEX IF NOT EXISTS invitations_recipient ON invitations(recipient);
CREATE INDEX IF NOT EXISTS invitations_sender_created ON invitations(sender, created);
CREATE UNIQUE INDEX IF NOT EXISTS active_invitation
    ON invitations(sender, recipient, project) WHERE status IN ('pending', 'accepted');
CREATE TABLE IF NOT EXISTS workspace_items (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL REFERENCES users(id), project TEXT NOT NULL,
    author TEXT NOT NULL REFERENCES users(id), created INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('file', 'goal', 'event')),
    title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '',
    starts TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0,
    file_data BLOB
);
CREATE INDEX IF NOT EXISTS workspace_project ON workspace_items(owner, project);
CREATE TRIGGER IF NOT EXISTS invitation_project_insert BEFORE INSERT ON invitations
WHEN new.project <> '' AND NOT EXISTS
    (SELECT 1 FROM projects WHERE owner=new.sender AND id=new.project)
BEGIN SELECT RAISE(ABORT,'invitation project is missing'); END;
CREATE TRIGGER IF NOT EXISTS invitation_project_update BEFORE UPDATE OF sender,project ON invitations
WHEN new.project <> '' AND NOT EXISTS
    (SELECT 1 FROM projects WHERE owner=new.sender AND id=new.project)
BEGIN SELECT RAISE(ABORT,'invitation project is missing'); END;
CREATE TRIGGER IF NOT EXISTS workspace_project_insert BEFORE INSERT ON workspace_items
WHEN NOT EXISTS (SELECT 1 FROM projects WHERE owner=new.owner AND id=new.project)
BEGIN SELECT RAISE(ABORT,'workspace project is missing'); END;
CREATE TRIGGER IF NOT EXISTS workspace_project_update BEFORE UPDATE OF owner,project ON workspace_items
WHEN NOT EXISTS (SELECT 1 FROM projects WHERE owner=new.owner AND id=new.project)
BEGIN SELECT RAISE(ABORT,'workspace project is missing'); END;
CREATE TRIGGER IF NOT EXISTS project_reference_delete BEFORE DELETE ON projects
WHEN EXISTS (SELECT 1 FROM invitations WHERE sender=old.owner AND project=old.id) OR
     EXISTS (SELECT 1 FROM workspace_items WHERE owner=old.owner AND project=old.id)
BEGIN SELECT RAISE(ABORT,'project is still referenced'); END;
CREATE TRIGGER IF NOT EXISTS project_identity_update BEFORE UPDATE OF owner,id ON projects
WHEN new.owner IS NOT old.owner OR new.id IS NOT old.id
BEGIN SELECT RAISE(ABORT,'project identity is immutable'); END;
"""


class Problem(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


def require(condition, message="دادهٔ ارسالی معتبر نیست.", status=400):
    if not condition:
        raise Problem(status, message)


def encoded(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def open_database(path):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


@contextmanager
def transaction(path, write):
    with closing(open_database(path)) as db, db:
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db


def initialize_database(db):
    db.execute("PRAGMA journal_mode = WAL")
    with db:
        db.executescript("BEGIN IMMEDIATE;\n" + SCHEMA)
        if db.execute("PRAGMA user_version").fetchone()[0] < 1:
            columns = {column["name"] for column in db.execute("PRAGMA table_info(invitations)")}
            if "workspace_role" not in columns:
                db.execute("ALTER TABLE invitations ADD COLUMN workspace_role TEXT NOT NULL DEFAULT 'editor' "
                           "CHECK (workspace_role IN ('editor','viewer'))")
            for user in db.execute("SELECT id, projects FROM users"):
                for project in json.loads(user["projects"]):
                    write_project(db, user["id"], project)
            for table, owner in (("invitations", "sender"), ("workspace_items", "owner")):
                orphan = db.execute(
                    f"SELECT 1 FROM {table} c WHERE c.project <> '' AND NOT EXISTS "
                    f"(SELECT 1 FROM projects p WHERE p.owner=c.{owner} AND p.id=c.project) LIMIT 1"
                ).fetchone()
                if orphan:
                    raise sqlite3.IntegrityError(f"Missing project referenced by {table}")
            db.execute("PRAGMA user_version = 1")


def text(value, max_length, *, required=False):
    require(isinstance(value, str) and len(value) <= max_length)
    clean = value.strip()
    require(not any(0xD800 <= ord(char) <= 0xDFFF for char in clean))
    require(not required or bool(clean))
    return clean


def fields(data, limits, required=()):
    require(isinstance(data, dict))
    return {key: text(data.get(key, ""), limit, required=key in required)
            for key, limit in limits.items()}


def identifier(value, pattern=ID_PATTERN):
    require(isinstance(value, str) and re.fullmatch(pattern, value) is not None)
    return value


def number(value, low, high):
    require(type(value) is int and low <= value <= high)
    return value


def flag(value):
    require(type(value) is bool)
    return value


def timestamp():
    return int(time.time() * 1000)


def alias_for(value):
    alias = text(value, 80).lower().replace("ي", "ی").replace("ك", "ک")
    require(3 <= len(alias) <= 80 and all(c.isalnum() or c in "_.@-" for c in alias),
            "شناسه باید دست‌کم سه حرف، عدد یا نشانهٔ مجاز داشته باشد.")
    return alias


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    result = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt),
                            n=2**15, r=8, p=1, maxmem=64 * 1024 * 1024)
    return f"{salt}:{result.hex()}"


def new_user(db, data, role="user"):
    alias = alias_for(data.get("alias"))
    name = text(data.get("name"), 55, required=True)
    password = text_password(data.get("password"))
    require(len(password) >= 10, "گذرواژه باید دست‌کم ۱۰ نویسه داشته باشد.")
    require(not db.execute("SELECT 1 FROM users WHERE alias=?", (alias,)).fetchone(),
            "این شناسه قبلاً ثبت شده است.", 409)
    user_id = uuid.uuid4().hex
    db.execute("INSERT INTO users(id,alias,password,profile,role,created) VALUES(?,?,?,?,?,?)",
               (user_id, alias, password_hash(password), encoded({**PROFILE_DEFAULTS, "name": name}),
                role, timestamp()))
    return get_user(db, user_id)


def text_password(value):
    require(isinstance(value, str) and len(value) <= 128,
            "گذرواژه باید حداکثر ۱۲۸ نویسه داشته باشد.")
    require(not any(0xD800 <= ord(char) <= 0xDFFF for char in value), "گذرواژه معتبر نیست.")
    return value


def get_user(db, user_id):
    return db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()


def get_project(projects, project_id):
    return next((project for project in projects if project["id"] == project_id), None)


def read_projects(db, owner):
    return [json.loads(item["data"]) for item in db.execute(
        "SELECT data FROM projects WHERE owner=? ORDER BY rowid", (owner,)
    )]


def read_project(db, owner, project_id):
    record = db.execute("SELECT data FROM projects WHERE owner=? AND id=?",
                        (owner, project_id)).fetchone()
    return json.loads(record["data"]) if record else None


def write_project(db, owner, project):
    db.execute("INSERT INTO projects(owner,id,data) VALUES(?,?,?) "
               "ON CONFLICT(owner,id) DO UPDATE SET data=excluded.data",
               (owner, project["id"], encoded(project)))


def public_person(row, detailed=False):
    profile = json.loads(row["profile"])
    if detailed:
        result = {key: profile.get(key, "") for key in PROFILE_FIELDS}
    else:
        result = {key: profile.get(key, "") for key in ("name", "city")}
    # Directory records stay small even when users upload large profile images.
    return {"id": "u-" + row["id"], **result, "real": True}


def invitation_usage(db, row):
    count = db.execute("SELECT COUNT(*) FROM invitations WHERE sender=? AND created>?",
                       (row["id"], timestamp() - INVITATION_WINDOW)).fetchone()[0]
    return {"used": count, "limit": 30 if row["plus"] else 5}


def account_data(db, row):
    real_requests = []
    shared_projects = []
    for request in db.execute(
        "SELECT * FROM invitations WHERE sender=? OR recipient=? ORDER BY created",
        (row["id"], row["id"]),
    ):
        outgoing = request["sender"] == row["id"]
        other = get_user(db, request["recipient"] if outgoing else request["sender"])
        project = read_project(db, request["sender"], request["project"]) if request["project"] else None
        if not outgoing and project and request["status"] == "accepted":
            shared_projects.append({
                **{key: project[key] for key in ("title", "description", "category", "skill",
                                                "schedule", "slot", "mode", "goal", "output", "archived")},
                "id": request["id"], "owner": public_person(other)["name"],
                "workspace": bool(other["plus"] and other["active"]),
            })
        real_requests.append({
            "id": request["id"], "person": "u-" + other["id"],
            "contact": public_person(other), "direction": "outgoing" if outgoing else "incoming",
            "project": request["project"] if outgoing else "",
            "projectTitle": project["title"] if project else "",
            "message": request["message"], "status": request["status"],
            "created": request["created"], "real": True, "workspaceRole": request["workspace_role"],
        })
    requests = sorted(json.loads(row["demo_requests"]) + real_requests, key=lambda item: item["created"])
    projects = read_projects(db, row["id"])
    partner_ids = {person[2:] for project in projects for person in project["partners"] if person.startswith("u-")}
    contacts = [public_person(get_user(db, other)) for other in partner_ids]
    if not row["plus"]:
        projects = [{**project, "plan": None} for project in projects]
    return {"invitationUsage": invitation_usage(db, row), "id": row["id"], "alias": row["alias"], "role": row["role"], "plus": bool(row["plus"]),
            "plusLocked": bool(row["locked_plus"]), "revision": row["revision"],
            "profile": json.loads(row["profile"]), "projects": projects, "requests": requests,
            "contacts": contacts, "shared": shared_projects}


def verify_upload(data, allowed):
    require(isinstance(data, str) and len(data) <= 1_398_150, "حجم فایل بیش از یک مگابایت است.")
    header, sep, payload = data.partition(",")
    require(sep and header in allowed, "فرمت فایل معتبر نیست.")
    try:
        decoded = base64.b64decode(payload, validate=True)
    except (ValueError, binascii.Error):
        raise Problem(400, "فایل معتبر نیست.")
    require(0 < len(decoded) <= 1024**2 and allowed[header](decoded), "محتوای فایل معتبر نیست.")
    return data


def verified_profile(data):
    profile = fields(data, PROFILE_FIELDS, ("name", "skill"))
    profile["discoverable"] = flag(data.get("discoverable", False))
    if "photo" in data:
        profile["photo"] = verify_upload(data["photo"], {
            "data:image/jpeg;base64": lambda file: file.startswith(b"\xff\xd8\xff"),
            "data:image/png;base64": lambda file: file.startswith(b"\x89PNG\r\n\x1a\n"),
            "data:image/webp;base64": lambda file: file.startswith(b"RIFF") and file[8:12] == b"WEBP",
        })
    if "resume" in data:
        resume = fields(data["resume"], {"name": 255}, ("name",))
        resume["data"] = verify_upload(data["resume"].get("data"), {
            "data:application/pdf;base64": lambda file: file.startswith(b"%PDF-"),
        })
        profile["resume"] = resume
    return profile


def verified_plan(data):
    if data is None:
        return None
    require(isinstance(data, dict))
    days = number(data.get("days"), 7, 30)
    tasks = data.get("tasks")
    require(days in (7, 14, 30) and isinstance(tasks, list) and len(tasks) == days)
    result = []
    for task in tasks:
        entry = fields(task, {"text": 1500}, ("text",))
        entry["done"] = flag(task.get("done"))
        if "english" in task:
            entry["english"] = text(task["english"], 1500, required=True)
        result.append(entry)
    return {"days": days, "tasks": result, "source": text(data.get("source", ""), 80)}


def verified_projects(items, old_projects, plus):
    require(isinstance(items, list) and len(items) <= 200, "حداکثر ۲۰۰ پروژه می‌توان ذخیره کرد.")
    projects = []
    seen = set()
    originals = {project["id"]: project for project in old_projects}
    for item in items:
        project = fields(item, PROJECT_FIELDS, ("title", "skill", "schedule", "description"))
        project_id = identifier(item.get("id"))
        require(project_id not in seen)
        seen.add(project_id)
        original = originals.get(project_id, {})
        capacity = number(item.get("capacity"), 2, 30)
        require(plus or capacity <= 2 or capacity == original.get("capacity"),
                "ساخت پروژهٔ گروهی به Plus نیاز دارد.", 409)
        for key in ("partners", "departed"):
            people = item.get(key)
            require(isinstance(people, list) and len(people) <= 100)
            people = [identifier(person, PERSON_PATTERN) for person in people]
            require(len(set(people)) == len(people))
            require({p for p in people if p.startswith("u-")} ==
                    {p for p in original.get(key, []) if p.startswith("u-")})
            project[key] = people
        require(len(project["partners"]) < capacity, "ظرفیت نمی‌تواند از تعداد اعضای فعلی کمتر باشد.", 409)
        require(not set(project["partners"]) & set(project["departed"]))
        require(plus or len(project["partners"]) < 2 or
                set(project["partners"]).issubset(original.get("partners", [])),
                "افزودن عضو به پروژهٔ گروهی به Plus نیاز دارد.", 409)
        plan = item.get("plan")
        require(plus or plan is None, "مسیر من و دستیار به Plus نیاز دارد.", 403)
        project.update(id=project_id, capacity=capacity,
                       plan=verified_plan(plan) if plus else original.get("plan"),
                       created=number(item.get("created"), 0, 9_000_000_000_000_000),
                       archived=flag(item.get("archived")))
        if "lesson" in item:
            project["lesson"] = text(item["lesson"], 450)
        projects.append(project)
    return projects


def verified_demo_requests(items, projects):
    require(isinstance(items, list) and len(items) <= 500, "حداکثر ۵۰۰ درخواست نمونه می‌توان ذخیره کرد.")
    requests = []
    seen = set()
    for item in items:
        entry = fields(item, {"message": 500, "direction": 8, "status": 10, "project": 36}, ("message",))
        entry["id"] = identifier(item.get("id"))
        require(entry["id"] not in seen and entry["direction"] in ("incoming", "outgoing"))
        seen.add(entry["id"])
        require(entry["status"] in ("pending", "accepted", "declined", "cancelled", "departed"))
        require(not entry["project"] or get_project(projects, entry["project"]))
        entry["person"] = identifier(item.get("person"), r"p(?:[1-9]|[12]\d|30)")
        entry["created"] = number(item.get("created"), 0, 9_000_000_000_000_000)
        requests.append(entry)
    return requests


def save_account(db, row, body):
    revision = number(body.get("revision"), 0, 9_000_000_000_000_000)
    require(revision == row["revision"], "اطلاعات حساب تغییر کرده است. تغییر را دوباره اعمال کن.", 409)
    require(body.keys() <= {"revision", "profile", "projects", "requests"})
    if "profile" in body:
        changes = body["profile"]
        require(isinstance(changes, dict) and changes.keys() <= (PROFILE_FIELDS.keys() | {"discoverable", "photo", "resume"}))
        profile = {**json.loads(row["profile"]), **changes}
        for key in ("photo", "resume"):
            if profile.get(key) is None:
                profile.pop(key, None)
        db.execute("UPDATE users SET profile=? WHERE id=?", (encoded(verified_profile(profile)), row["id"]))
    if "projects" in body:
        old_projects = read_projects(db, row["id"])
        changes = verified_projects(body["projects"], old_projects, row["plus"])
        existing = {project["id"] for project in old_projects}
        require(len(existing | {project["id"] for project in changes}) <= 200,
                "حداکثر ۲۰۰ پروژه می‌توان ذخیره کرد.")
        for project in changes:
            write_project(db, row["id"], project)
    if "requests" in body:
        requests = verified_demo_requests(body["requests"], read_projects(db, row["id"]))
        db.execute("UPDATE users SET demo_requests=? WHERE id=?", (encoded(requests), row["id"]))
    db.execute("UPDATE users SET revision=revision+1 WHERE id=?", (row["id"],))


def project_for_invite(projects, project_id, partner, plus):
    project = get_project(projects, identifier(project_id))
    require(project and not project["archived"] and len(project["partners"]) + 1 < project["capacity"]
            and (plus or len(project["partners"]) + 1 < 2)
            and partner not in project["partners"] and partner not in project["departed"],
            "پروژه برای افزودن این همراه ظرفیت آزاد ندارد.", 409)
    return project


def send_invitation(db, row, body):
    recipient = identifier(body.get("person"), r"u-[a-f0-9]{32}")[2:]
    other = get_user(db, recipient)
    require(other and other["active"] and recipient != row["id"] and
            json.loads(other["profile"]).get("discoverable"), "این همراه در دسترس نیست.", 404)
    message = text(body.get("message"), 500, required=True)
    project_id = text(body.get("project", ""), 36)
    if project_id:
        project_for_invite(read_projects(db, row["id"]), project_id, "u-" + recipient, row["plus"])
    usage = invitation_usage(db, row)
    require(usage["used"] < usage["limit"], "سهمیهٔ ارسال درخواست در ۲۴ ساعت گذشته پر شده است.", 429)
    try:
        db.execute("INSERT INTO invitations(id,sender,recipient,project,message,created) VALUES(?,?,?,?,?,?)",
                   (uuid.uuid4().hex, row["id"], recipient, project_id, message, timestamp()))
    except sqlite3.IntegrityError as exc:
        raise Problem(409, "برای این همراه و پروژه یک درخواست فعال وجود دارد.") from exc


def update_invitation(db, row, request_id, body):
    request = db.execute("SELECT * FROM invitations WHERE id=?", (request_id,)).fetchone()
    require(request and row["id"] in (request["sender"], request["recipient"]), "درخواست پیدا نشد.", 404)
    action = body.get("status")
    owner = row["id"] == request["sender"]
    initial = request["status"]
    project_id = request["project"]
    if "workspaceRole" in body:
        sender = row
        role = body["workspaceRole"]
        require(owner and initial == "accepted" and project_id and sender["plus"],
                "تغییر دسترسی فقط برای سازندهٔ پروژهٔ Plus مجاز است.", 403)
        require(role in ("editor", "viewer"))
        db.execute("UPDATE invitations SET workspace_role=? WHERE id=?", (role, request_id))
        return
    if action == "attach":
        require(owner and initial == "accepted" and not project_id, "این درخواست قابل اتصال نیست.", 409)
        project_id = identifier(body.get("project"))
        status = "accepted"
    elif action == "departed":
        require(owner and initial == "accepted" and project_id, "این همراه قابل حذف نیست.", 409)
        status = action
    else:
        permitted = ("cancelled",) if owner else ("accepted", "declined")
        require(initial == "pending" and action in permitted, "این تغییر مجاز نیست.", 409)
        status = action

    if project_id and status in ("accepted", "departed"):
        sender = get_user(db, request["sender"])
        other = get_user(db, request["recipient"])
        projects = read_projects(db, sender["id"])
        person = "u-" + other["id"]
        if status == "accepted":
            require(sender["active"] and other["active"], "حساب یکی از طرفین غیرفعال است.", 409)
            project = project_for_invite(projects, project_id, person, sender["plus"])
            project["partners"].append(person)
        else:
            project = get_project(projects, project_id)
            require(project and not project["archived"] and person in project["partners"],
                    "این همراه در پروژه فعال نیست.", 409)
            project["partners"].remove(person)
            project["departed"].append(person)
        write_project(db, sender["id"], project)
        db.execute("UPDATE users SET revision=revision+1 WHERE id=?", (sender["id"],))
    try:
        db.execute("UPDATE invitations SET status=?, project=? WHERE id=?", (status, project_id, request_id))
    except sqlite3.IntegrityError as exc:
        raise Problem(409, "برای این همراه و پروژه یک درخواست فعال وجود دارد.") from exc


def workspace_project(db, row, reference):
    owner = row
    can_edit = True
    project = read_project(db, row["id"], reference)
    if project is None:
        invite = db.execute(
            "SELECT sender, project, workspace_role FROM invitations WHERE id=? AND recipient=? AND status='accepted'",
            (reference, row["id"]),
        ).fetchone()
        require(invite and invite["project"], "فضای پروژه پیدا نشد.", 404)
        owner = get_user(db, invite["sender"])
        project = read_project(db, owner["id"], invite["project"])
        can_edit = invite["workspace_role"] == "editor"
        require(project and "u-" + row["id"] in project["partners"], "فضای پروژه پیدا نشد.", 404)
    require(owner["active"] and owner["plus"], "فضای مشترک پروژه به Plus سازنده نیاز دارد.", 403)
    return owner["id"], project, can_edit


def workspace_list(db, owner, project, can_edit):
    items = []
    for item in db.execute(
        """SELECT w.id, w.kind, w.title, w.body, w.due, w.starts, w.done, w.created, w.author,
                  length(w.file_data) AS size, json_extract(u.profile, '$.name') AS author_name
           FROM workspace_items w JOIN users u ON u.id=w.author
           WHERE w.owner=? AND w.project=? ORDER BY w.created DESC, w.rowid""",
        (owner, project["id"]),
    ):
        items.append(dict(item))
    return {"items": items, "archived": project["archived"], "owner": owner,
            "fileLimit": FILE_LIMIT, "storageLimit": PROJECT_FILE_LIMIT, "canEdit": can_edit and not project["archived"]}


def workspace_date(value, required=False):
    value = text(value, 10, required=required)
    if value:
        try:
            require(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value))
            parsed = date.fromisoformat(value)
            require(1900 <= parsed.year <= 2199, "سال انتخاب‌شده خارج از بازهٔ تقویم است.")
        except ValueError as exc:
            raise Problem(400, "تاریخ انتخاب‌شده معتبر نیست.") from exc
    return value


def workspace_file(body):
    name = text(body.get("title"), 180, required=True)
    require(not any(char in name for char in "/\\") and all(ord(char) >= 32 for char in name))
    extension = Path(name).suffix.lower()
    allowed = {".pdf", ".txt", ".md", ".csv", ".docx", ".xlsx", ".pptx", ".png", ".jpg", ".jpeg", ".webp", ".zip", ".mp3", ".m4a", ".wav"}
    require(extension in allowed, "نوع فایل پشتیبانی نمی‌شود.")
    payload = body.get("data")
    require(isinstance(payload, str) and len(payload) <= ((FILE_LIMIT + 2) // 3) * 4,
            "حجم هر فایل باید حداکثر ۲ مگابایت باشد.", 413)
    try:
        data = base64.b64decode(payload, validate=True)
    except ValueError as exc:
        raise Problem(400, "فایل معتبر نیست.") from exc
    require(0 < len(data) <= FILE_LIMIT, "حجم هر فایل باید بین ۱ بایت و ۲ مگابایت باشد.", 413)
    return name, data


def add_workspace_item(db, owner, project, row, body):
    kind = body.get("kind")
    require(kind in ("goal", "event", "file"))
    if kind == "goal" and "titles" in body:
        titles = body["titles"]
        require(isinstance(titles, list) and 1 <= len(titles) <= 20, "هر بار بین ۱ تا ۲۰ کار ثبت کن.")
        titles = [text(title, 120, required=True) for title in titles]
    else:
        titles = None
    count = db.execute("SELECT count(*) FROM workspace_items WHERE owner=? AND project=? AND kind=?",
                       (owner, project["id"], kind)).fetchone()[0]
    require(count + (len(titles) if titles else 1) <= 100,
            "ظرفیت این بخش از فضای مشترک تکمیل شده است.", 409)
    data = None
    details = due = starts = ""
    if kind == "file":
        title, data = workspace_file(body)
        used = db.execute("SELECT coalesce(sum(length(file_data)),0) FROM workspace_items WHERE owner=? AND project=?",
                          (owner, project["id"])).fetchone()[0]
        require(used + len(data) <= PROJECT_FILE_LIMIT, "فضای فایل‌های این پروژه پر شده است.", 409)
    elif titles is None:
        title = text(body.get("title"), 120, required=True)
        details = text(body.get("body", ""), 1200)
        due = workspace_date(body.get("due", ""), required=kind == "event")
        if kind == "event":
            starts = text(body.get("starts", ""), 5)
            require(not starts or re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", starts))
    created = timestamp()
    db.executemany(
        """INSERT INTO workspace_items(id,owner,project,author,created,kind,title,body,due,starts,file_data)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
        [(uuid.uuid4().hex, owner, project["id"], row["id"], created, kind, label, details, due, starts, data)
         for label in (titles or [title])],
    )


def workspace_route(db, row, route, method, body):
    reference, item_id, download = route.groups()
    owner, project, can_edit = workspace_project(db, row, reference)
    if method != "GET":
        require(can_edit, "دسترسی تو به فضای پروژه فقط برای مشاهده است.", 403)
    if method == "GET" and not item_id:
        return workspace_list(db, owner, project, can_edit)
    if method == "POST" and not item_id:
        require(not project["archived"], "فضای پروژهٔ پایان‌یافته فقط خواندنی است.", 409)
        add_workspace_item(db, owner, project, row, body)
        return workspace_list(db, owner, project, can_edit)
    if item_id:
        item = db.execute("SELECT * FROM workspace_items WHERE id=? AND owner=? AND project=?",
                          (item_id, owner, project["id"])).fetchone()
        require(item, "این مورد در پروژه پیدا نشد.", 404)
        if method == "GET" and download and item["kind"] == "file":
            return item["title"], item["file_data"]
        if method == "PATCH" and not download:
            require(not project["archived"], "فضای پروژهٔ پایان‌یافته فقط خواندنی است.", 409)
            if "done" in body and item["kind"] == "goal":
                db.execute("UPDATE workspace_items SET done=? WHERE id=?", (flag(body["done"]), item_id))
            elif "title" in body and item["kind"] == "goal":
                require(row["id"] in (owner, item["author"]), "فقط نویسندهٔ کار یا مدیر پروژه می‌تواند آن را ویرایش کند.", 403)
                db.execute("UPDATE workspace_items SET title=?, body=?, due=? WHERE id=?",
                           (text(body["title"], 120, required=True), text(body.get("body", item["body"]), 1200),
                            workspace_date(body.get("due", item["due"])), item_id))
            elif body.get("remove") is True:
                require(row["id"] in (owner, item["author"]), "فقط سازندهٔ مورد یا مدیر پروژه می‌تواند آن را حذف کند.", 403)
                db.execute("DELETE FROM workspace_items WHERE id=?", (item_id,))
            else:
                raise Problem(400, "این تغییر معتبر نیست.")
            return workspace_list(db, owner, project, can_edit)
    raise Problem(404, "این مسیر پیدا نشد.")


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, db_path):
        self.db_path = db_path
        self.auth_attempts = {}
        self.auth_lock = Lock()
        super().__init__(address, Handler)

    def limit_auth(self, address):
        now = time.monotonic()
        with self.auth_lock:
            self.auth_attempts = {ip: entry for ip, entry in self.auth_attempts.items() if now < entry[0]}
            expiry, count = self.auth_attempts.get(address, (now + 60, 0))
            require(count < 30, "تعداد تلاش‌ها زیاد است. یک دقیقه دیگر دوباره امتحان کن.", 429)
            self.auth_attempts[address] = (expiry, count + 1)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.dispatch()

    def do_POST(self):
        self.dispatch()

    def do_PUT(self):
        self.dispatch()

    def do_PATCH(self):
        self.dispatch()

    def dispatch(self):
        try:
            host = self.headers.get("Host", "").lower()
            require(re.fullmatch(r"(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?", host),
                    "نام میزبان مجاز نیست.", 403)
            path = urlsplit(self.path).path
            if path.startswith("/api/"):
                self.api(path)
            elif self.command == "GET":
                self.static(path)
            else:
                raise Problem(404, "این مسیر پیدا نشد.")
        except Problem as exc:
            self.reply(exc.status, {"error": exc.message})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (sqlite3.Error, OSError, ValueError) as exc:
            self.log_error("%s", exc)
            self.reply(500, {"error": "خطای داخلی سرور. دوباره امتحان کن."})

    def output(self, status, payload, content_type, cookie=None, nonce=None, filename=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; "
                         "form-action 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; "
                         + ("script-src 'self' 'nonce-" + nonce + "'" if nonce else "script-src 'self'"))
        if cookie:
            self.send_header("Set-Cookie", cookie)
        if filename:
            self.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + quote(filename, safe=""))
        self.end_headers()
        self.wfile.write(payload)

    def reply(self, status, data, cookie=None):
        self.output(status, encoded(data).encode(), "application/json; charset=utf-8", cookie)

    def static(self, path):
        if path == "/localization.js":
            source = ROOT / "work" / "sintonia"
            payload = b"\n".join((source / file).read_bytes() for file in ("translations.js", "locale.js"))
            self.output(200, payload, "text/javascript; charset=utf-8")
            return
        static = {
            "/": (ROOT / "outputs" / "Sintonia.html", "text/html; charset=utf-8"),
            "/admin": (ROOT / "server" / "admin.html", "text/html; charset=utf-8"),
            "/admin/": (ROOT / "server" / "admin.html", "text/html; charset=utf-8"),
            "/appearance.js": (ROOT / "work" / "sintonia" / "appearance.js", "text/javascript; charset=utf-8"),
            "/admin.js": (ROOT / "server" / "admin.js", "text/javascript; charset=utf-8"),
            "/admin.css": (ROOT / "server" / "admin.css", "text/css; charset=utf-8"),
        }
        require(path in static, "این صفحه پیدا نشد.", 404)
        file, content_type = static[path]
        payload = file.read_bytes()
        nonce = None
        if path == "/":
            nonce = secrets.token_urlsafe(18)
            payload = payload.replace(b'<meta charset=', b'<meta name="sintonia-online" content="true"><meta charset=', 1)
            payload = payload.replace(b"<script>", f'<script nonce="{nonce}">'.encode())
        self.output(200, payload, content_type, nonce=nonce)

    def body(self):
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        require(self.headers.get("Sec-Fetch-Site") not in ("cross-site", "same-site") and
                (not origin or origin in (f"http://{host}", f"https://{host}")),
                "مبدأ این درخواست مجاز نیست.", 403)
        require(self.headers.get_content_type() == "application/json", "درخواست باید JSON باشد.", 415)
        length = self.headers.get("Content-Length", "")
        require(length.isascii() and length.isdecimal() and len(length) <= 10, "حجم درخواست معتبر نیست.", 411)
        require(int(length) <= MAX_BODY, "حجم درخواست بیش از حد مجاز است.", 413)
        try:
            data = json.loads(self.rfile.read(int(length)).decode("utf-8"))
        except (ValueError, RecursionError):
            raise Problem(400, "درخواست JSON معتبر نیست.")
        require(isinstance(data, dict))
        return data

    def session_key(self):
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get("Cookie", ""))
        except (ValueError, TypeError):
            return None
        token = cookie.get(COOKIE)
        return hashlib.sha256(token.value.encode()).hexdigest() if token else None

    def session_cookie(self, token="", age=0):
        scheme = "; Secure" if isinstance(self.connection, ssl.SSLSocket) else ""
        return f"{COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={age}{scheme}"

    def create_session(self, db, row):
        raw = secrets.token_urlsafe(32)
        db.execute("DELETE FROM sessions WHERE token=? OR expires<=?", (self.session_key(), int(time.time())))
        db.execute("INSERT INTO sessions VALUES(?,?,?)",
                   (hashlib.sha256(raw.encode()).hexdigest(), row["id"], int(time.time()) + SESSION_AGE))
        return self.session_cookie(raw, SESSION_AGE)

    def api(self, path):
        write = self.command != "GET"
        body = self.body() if write else {}
        if self.command == "POST" and path in ("/api/register", "/api/login"):
            self.server.limit_auth(self.client_address[0])
        with transaction(self.server.db_path, write) as db:
            row = db.execute(
                "SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id "
                "WHERE token=? AND expires>? AND active=1", (self.session_key(), int(time.time())),
            ).fetchone()
            if write and path not in ("/api/register", "/api/login") and row:
                require(self.headers.get("X-Sintonia-Account") == row["id"],
                        "حساب فعال عوض شده است. صفحه را تازه کن.", 412)
            workspace = WORKSPACE_ROUTE.fullmatch(path)
            if workspace:
                require(row, "برای ادامه وارد حساب شو.", 401)
                result = workspace_route(db, row, workspace, self.command, body)
            else:
                status, payload, cookie = self.route(db, path, row, body)
        if workspace:
            if isinstance(result, tuple):
                filename, content = result
                self.output(200, content, "application/octet-stream", filename=filename)
            else:
                self.reply(200, result)
        else:
            self.reply(status, payload, cookie)

    def route(self, db, path, row, body):
        route = (self.command, path)
        if route == ("POST", "/api/register"):
            registered = new_user(db, body)
            return 201, {"account": account_data(db, registered)}, self.create_session(db, registered)
        if route == ("POST", "/api/login"):
            alias = alias_for(body.get("alias"))
            password = text_password(body.get("password"))
            account = db.execute("SELECT * FROM users WHERE alias=?", (alias,)).fetchone()
            salt = account["password"].split(":")[0] if account else "0" * 32
            candidate = password_hash(password, salt)
            require(account and hmac.compare_digest(candidate, account["password"]),
                    "شناسه یا گذرواژه اشتباه است.", 401)
            require(account["active"], "این حساب غیرفعال است.", 403)
            return 200, {"account": account_data(db, account)}, self.create_session(db, account)
        if route == ("POST", "/api/logout"):
            db.execute("DELETE FROM sessions WHERE token=?", (self.session_key(),))
            return 200, {}, self.session_cookie()
        if route == ("GET", "/api/session"):
            return 200, {"account": account_data(db, row) if row else None}, None

        require(row, "برای ادامه وارد حساب شو.", 401)
        if path.startswith("/api/admin/"):
            require(row["role"] == "admin", "این بخش فقط برای مدیر است.", 403)
            return 200, self.admin(db, path, row, body), None
        if route == ("GET", "/api/people"):
            people = [public_person(other, detailed=True) for other in db.execute(
                "SELECT * FROM users WHERE active=1 AND id<>? AND json_extract(profile,'$.discoverable')=1 "
                "ORDER BY created DESC LIMIT 200", (row["id"],)
            )]
            return 200, {"people": people}, None
        if route == ("PUT", "/api/account"):
            save_account(db, row, body)
        elif route == ("POST", "/api/plus"):
            require(not row["locked_plus"], "مدیر وضعیت Plus این حساب را تعیین کرده است.", 403)
            db.execute("UPDATE users SET plus=1, revision=revision+1 WHERE id=? AND plus=0", (row["id"],))
        elif route == ("POST", "/api/invitations"):
            send_invitation(db, row, body)
        elif self.command == "PATCH" and re.fullmatch(r"/api/invitations/[a-f0-9]{32}", path):
            update_invitation(db, row, path.rsplit("/", 1)[-1], body)
        else:
            raise Problem(404, "این مسیر پیدا نشد.")
        return 200, {"account": account_data(db, get_user(db, row["id"]))}, None

    def admin(self, db, path, row, body):
        if self.command == "GET" and path == "/api/admin/users":
            users = []
            for account in db.execute("SELECT * FROM users ORDER BY created DESC"):
                users.append({
                    "id": account["id"], "alias": account["alias"],
                    "name": json.loads(account["profile"])["name"], "role": account["role"],
                    "active": bool(account["active"]), "plus": bool(account["plus"]),
                    "projects": db.execute("SELECT count(*) FROM projects WHERE owner=?", (account["id"],)).fetchone()[0], "created": account["created"],
                })
            requests = db.execute("SELECT COUNT(*) FROM invitations").fetchone()[0]
            return {"users": users, "requests": requests}
        if self.command == "PATCH" and re.fullmatch(r"/api/admin/users/[a-f0-9]{32}", path):
            target = get_user(db, path.rsplit("/", 1)[-1])
            require(target, "حساب پیدا نشد.", 404)
            require(target["role"] == "user", "تغییر حساب مدیر از این صفحه مجاز نیست.", 409)
            require(body.keys() in ({"active"}, {"plus"}))
            if "active" in body:
                active = flag(body["active"])
                db.execute("UPDATE users SET active=? WHERE id=?", (active, target["id"]))
                if not active:
                    db.execute("DELETE FROM sessions WHERE user_id=?", (target["id"],))
            else:
                plus = flag(body["plus"])
                db.execute("UPDATE users SET plus=?, locked_plus=1, revision=revision+1 WHERE id=?",
                           (plus, target["id"]))
            return {}
        raise Problem(404, "این مسیر پیدا نشد.")


def main():
    parser = argparse.ArgumentParser(description="Sintonia local server")
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "sintonia.sqlite3")
    commands = parser.add_subparsers(dest="command", required=True)
    serve = commands.add_parser("serve")
    serve.add_argument("--port", type=int, default=8000)
    admin = commands.add_parser("create-admin")
    admin.add_argument("alias")
    admin.add_argument("--name", default="مدیر سینتونیا")
    args = parser.parse_args()
    # Files may contain private profile data and password hashes.
    os.umask(0o077)
    args.db.parent.mkdir(parents=True, exist_ok=True)
    with closing(open_database(args.db)) as db:
        initialize_database(db)
    if args.command == "create-admin":
        password = getpass.getpass("گذرواژهٔ مدیر: ")
        if password != getpass.getpass("تکرار گذرواژه: "):
            parser.error("گذرواژه‌ها یکسان نیستند.")
        try:
            with transaction(args.db, True) as db:
                new_user(db, {"alias": args.alias, "name": args.name, "password": password}, "admin")
        except Problem as exc:
            parser.error(exc.message)
        print("حساب مدیر ساخته شد.")
        return
    with Server(("127.0.0.1", args.port), args.db) as server:
        print(f"Sintonia: http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
