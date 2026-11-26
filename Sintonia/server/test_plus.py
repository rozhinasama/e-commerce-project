import base64
from contextlib import closing
from http.cookiejar import CookieJar
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPCookieProcessor, Request
import uuid

from app import SCHEMA, Server, open_database, transaction


class Client:
    def __init__(self, url):
        self.url = url
        self.account_id = None
        self.opener = build_opener(HTTPCookieProcessor(CookieJar()))

    def call(self, path, status=200, method="GET", body=None, *, binary=False):
        data = json.dumps(body or {}).encode() if method != "GET" else None
        headers = {"Content-Type": "application/json"} if data is not None else {}
        if self.account_id and data is not None:
            headers["X-Sintonia-Account"] = self.account_id
        request = Request(self.url + "/api/" + path, data=data, method=method, headers=headers)
        try:
            response = self.opener.open(request)
        except HTTPError as error:
            response = error
        with response:
            payload = response.read()
            if response.status != status:
                raise AssertionError(f"{method} {path}: expected {status}, got {response.status}: {payload!r}")
            if binary:
                return payload, response.headers["Content-Disposition"]
            return json.loads(payload)

    def register(self, alias):
        account = self.call("register", 201, "POST",
                            {"alias": alias, "name": alias, "password": "example-password"})["account"]
        self.account_id = account["id"]
        return account

    def account(self):
        return self.call("session")["account"]

    def save(self, account, status=200):
        data = {key: account[key] for key in ("profile", "projects", "revision")}
        data["requests"] = [request for request in account["requests"] if not request.get("real")]
        return self.call("account", status, "PUT", data).get("account")


def project():
    return {"id": uuid.uuid4().hex, "title": "گروه تمرین", "skill": "مکالمه", "schedule": "شنبه",
            "description": "تمرین هفتگی", "capacity": 3, "archived": False, "created": 1,
            "partners": [], "departed": [], "plan": None}


class PlusTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db_path = Path(self.temp.name) / "integration.sqlite3"
        with closing(open_database(self.db_path)) as db:
            db.executescript(SCHEMA)
        self.server = Server(("127.0.0.1", 0), self.db_path)
        self.addCleanup(self.server.server_close)
        self.thread = Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.thread.join)
        self.addCleanup(self.server.shutdown)

    def client(self):
        return Client(f"http://127.0.0.1:{self.server.server_port}")

    def test_project_members_share_files_goals_and_calendar(self):
        owner, member, outsider = self.client(), self.client(), self.client()
        account = owner.register("owner")
        member_account = member.register("member")
        outsider.register("outsider")
        member_account["profile"]["discoverable"] = True
        member.save(member_account)
        account["projects"].append(project())
        owner.save(account, 409)
        free_project = {**project(), "capacity": 2}
        account["projects"] = [free_project]
        account = owner.save(account)
        path = "workspaces/" + free_project["id"]
        owner.call(path, 403)
        account["projects"][0]["plan"] = {"days": 7, "tasks": [{"text": "تمرین", "done": False} for _ in range(7)]}
        owner.save(account, 403)
        account = owner.call("plus", 200, "POST")["account"]
        account["projects"][0]["capacity"] = 3
        account["projects"][0]["plan"] = {"days": 7, "tasks": [{"text": "تمرین", "done": False} for _ in range(7)]}
        owner.save(account)
        owner.call("invitations", 200, "POST",
                   {"project": free_project["id"], "person": "u-" + member_account["id"], "message": "همکاری"})
        invitation = member.account()["requests"][0]["id"]
        member_path = "workspaces/" + invitation
        member.call(member_path, 404)
        member.call("invitations/" + invitation, 200, "PATCH", {"status": "accepted"})
        outsider.call(member_path, 404)
        outsider.call(path, 404)
        data = "فایل تمرین".encode()
        owner.call(path, 200, "POST", {"kind": "file", "title": "تمرین.txt",
                                      "data": base64.b64encode(data).decode()})
        file = member.call(member_path)["items"][0]
        content, disposition = member.call(member_path + "/" + file["id"] + "/download", binary=True)
        self.assertEqual(content, data)
        self.assertTrue(disposition.startswith("attachment;"))
        owner.call("invitations/" + invitation, 200, "PATCH", {"workspaceRole": "viewer"})
        self.assertFalse(member.call(member_path)["canEdit"])
        self.assertEqual(member.call(member_path + "/" + file["id"] + "/download", binary=True)[0], data)
        member.call(member_path, 403, "POST", {"kind": "goal", "titles": ["تمرین"]})
        owner.call("invitations/" + invitation, 200, "PATCH", {"workspaceRole": "editor"})
        self.assertTrue(member.call(member_path)["canEdit"])
        outsider.call(member_path + "/" + file["id"] + "/download", 404)
        member.call(member_path + "/" + file["id"], 403, "PATCH", {"remove": True})
        member.call(member_path, 200, "POST", {"kind": "event", "title": "جلسه", "due": "2026-11-29", "starts": "17:30"})
        member.call(member_path, 400, "POST", {"kind": "goal", "titles": ["تمرین", " "]})
        goals = member.call(member_path, 200, "POST",
                            {"kind": "goal", "titles": ["انجام تمرین", "مرور واژه‌ها"]})["items"]
        goals = [item for item in goals if item["kind"] == "goal"]
        self.assertEqual([item["title"] for item in goals], ["انجام تمرین", "مرور واژه‌ها"])
        goal_path = path + "/" + goals[0]["id"]
        owner.call(goal_path, 200, "PATCH", {"title": "ویرایش تمرین"})
        items = owner.call(goal_path, 200, "PATCH", {"done": True})["items"]
        edited = next(item for item in items if item["id"] == goals[0]["id"])
        self.assertTrue(edited["done"])
        self.assertEqual(edited["title"], "ویرایش تمرین")
        self.assertEqual(next(item for item in items if item["kind"] == "event")["starts"], "17:30")
        owner.call(path, 400, "POST", {"kind": "event", "title": "جلسه", "due": "2026-02-30"})
        owner.call("invitations/" + invitation, 200, "PATCH", {"status": "departed"})
        member.call(member_path + "/" + file["id"] + "/download", 404)
        account = owner.account()
        account["projects"][0]["archived"] = True
        owner.save(account)
        self.assertTrue(owner.call(path)["archived"])
        owner.call(goal_path, 409, "PATCH", {"done": False})
        with transaction(self.db_path, True) as db:
            db.execute("UPDATE users SET plus=0 WHERE id=?", (account["id"],))
        free = owner.account()
        self.assertIsNone(free["projects"][0]["plan"])
        free["profile"]["city"] = "تهران"
        owner.save(free)
        upgraded = owner.call("plus", 200, "POST")["account"]
        self.assertEqual(upgraded["projects"][0]["plan"]["days"], 7)

    def test_quota_counts_cancelled_requests_and_resets_after_24_hours(self):
        sender, recipient = self.client(), self.client()
        sender.register("sender")
        account = recipient.register("recipient")
        account["profile"]["discoverable"] = True
        recipient.save(account)
        body = {"person": "u-" + account["id"], "message": "درخواست همکاری"}
        for _ in range(5):
            sent = sender.call("invitations", 200, "POST", body)["account"]
            invitation = next(request["id"] for request in sent["requests"] if request["status"] == "pending")
            sender.call("invitations/" + invitation, 200, "PATCH", {"status": "cancelled"})
        self.assertEqual(sender.account()["invitationUsage"], {"used": 5, "limit": 5})
        sender.call("invitations", 429, "POST", body)
        sender.call("plus", 200, "POST")
        sender.call("invitations", 200, "POST", body)
        self.assertEqual(sender.account()["invitationUsage"], {"used": 6, "limit": 30})
        with transaction(self.db_path, True) as db:
            db.execute("UPDATE invitations SET created=0")
        self.assertEqual(sender.account()["invitationUsage"], {"used": 0, "limit": 30})

    def test_partial_project_write_retains_other_records(self):
        owner = self.client()
        account = owner.register("owner")
        owner.account_id = None
        owner.call("account", 412, "PUT", {"revision": account["revision"], "profile": {"name": "بررسی"}})
        self.assertEqual(owner.account()["profile"], account["profile"])
        owner.account_id = account["id"]
        first, second = [{**project(), "capacity": 2} for _ in range(2)]
        account = owner.call("account", 200, "PUT",
                             {"revision": account["revision"], "projects": [first, second]})["account"]
        first["title"] = "عنوان جدید"
        updated = owner.call("account", 200, "PUT",
                             {"revision": account["revision"], "projects": [first]})["account"]
        self.assertEqual(updated["profile"], account["profile"])
        self.assertEqual([(p["id"],p["title"]) for p in updated["projects"]],
                         [(first["id"],first["title"]), (second["id"],second["title"])])


if __name__ == "__main__":
    unittest.main()
