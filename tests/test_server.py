import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
TMP = Path(tempfile.mkdtemp())
os.environ.update(ARQUITETURAS_DIR=str(TMP / "d"), ARQUITETURAS_DATA_DIR=str(TMP / "c"),
                  HOME=str(TMP / "home"), USERPROFILE=str(TMP / "home"))
import server  # noqa: E402


def tearDownModule():
    shutil.rmtree(TMP, ignore_errors=True)


class ServerTest(unittest.TestCase):
    def setUp(self):
        for name in ("d", "c", "home"):
            shutil.rmtree(TMP / name, ignore_errors=True)
            (TMP / name).mkdir()
        self.dir = TMP / "d"
        self.srv = server.make_server(0)
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()

    def call(self, method, route, body=None, headers=None, **query):
        url = f"http://127.0.0.1:{self.port}{route}"
        if query:
            url += "?" + urllib.parse.urlencode(query)
        data = None if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode())
        req = urllib.request.Request(url, data, {"Content-Type": "application/json", **(headers or {})}, method=method)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            with e:
                return e.code, json.loads(e.read())

    def put(self, path, text, hash=None):
        return self.call("PUT", "/api/drawing", {"text": text, "hash": hash}, path=path)

    def tree(self):
        return self.call("GET", "/api/tree")[1]

    def test_create_read_update(self):
        status, made = self.put("loja/deploy", "ação")
        self.assertEqual(status, 200)
        self.assertEqual(self.call("GET", "/api/drawing", path="loja/deploy")[1], {"text": "ação", "hash": made["hash"]})
        self.assertEqual(self.put("loja/deploy", "b\n", made["hash"])[0], 200)
        self.assertEqual((self.dir / "loja/deploy.mmd").read_bytes(), b"b\n")
        self.assertEqual(self.call("GET", "/api/drawing", path="nada")[0], 404)

    def test_stale_hash_conflicts(self):
        _, made = self.put("a", "um")
        (self.dir / "a.mmd").write_text("por fora")
        status, body = self.put("a", "dois", made["hash"])
        self.assertEqual((status, body["error"], body["text"]), (409, "conflict", "por fora"))
        self.assertEqual((self.dir / "a.mmd").read_text(), "por fora")
        self.assertEqual(self.put("a", "dois", body["hash"])[0], 200)

    def test_deleted_file_conflicts(self):
        _, made = self.put("a", "um")
        (self.dir / "a.mmd").unlink()
        self.assertEqual(self.put("a", "dois", made["hash"]), (409, {"error": "conflict", "text": None, "hash": None}))

    def test_create_existing_is_409(self):
        self.put("deploy", "um")
        self.assertEqual(self.put("Deploy", "dois"), (409, {"error": "exists"}))
        self.put("loja/x", "")
        self.assertEqual(self.put("LOJA/y", "")[0], 200)
        self.assertIn("loja/y", [d["path"] for d in self.tree()["drawings"]])

    def test_tree_lists_empty_folders(self):
        self.assertEqual(self.call("POST", "/api/folder", {"path": "loja/vazia"})[0], 200)
        self.assertEqual(self.call("POST", "/api/folder", {"path": "Loja"}), (409, {"error": "exists"}))
        self.put("a", "x")
        self.call("GET", "/api/theme")
        self.call("POST", "/api/trash", {"kind": "drawing", "path": "a"})
        self.put("loja/b", "x")
        t = self.tree()
        self.assertEqual(t["folders"], ["loja", "loja/vazia"])
        self.assertEqual([d["path"] for d in t["drawings"]], ["loja/b"])
        self.assertEqual(set(t["drawings"][0]), {"path", "mtime", "hash"})

    def test_non_utf8_listed_not_opened(self):
        (self.dir / "ruim.mmd").write_bytes(b"\xff\xfe\x00")
        self.assertEqual(self.tree()["drawings"][0]["path"], "ruim")
        self.assertEqual(self.call("GET", "/api/drawing", path="ruim")[0], 415)

    @unittest.skipIf(os.name == "nt", "só o Linux aceita nomes assim")
    def test_undecodable_name_is_skipped(self):
        os.mkdir(os.fsencode(self.dir) + b"/past\xe9")
        open(os.fsencode(self.dir) + b"/caf\xe9.mmd", "w").close()
        self.put("bom", "x")
        t = self.tree()
        self.assertEqual((t["folders"], [d["path"] for d in t["drawings"]]), ([], ["bom"]))

    def test_keep_copies_to_trash(self):
        self.assertEqual(self.call("POST", "/api/keep", {"path": "loja/a", "text": "oi"})[0], 200)
        kept = list((self.dir / ".lixeira").iterdir())
        self.assertEqual([p.read_text() for p in kept], ["oi"])
        self.assertTrue(kept[0].name.endswith("-a.mmd"))
        self.assertEqual(self.call("POST", "/api/keep", {"path": "../a", "text": "oi"})[0], 400)

    def move(self, kind, a, b):
        return self.call("POST", "/api/move", {"kind": kind, "from": a, "to": b})[0]

    def test_move_and_case_rename(self):
        self.put("a", "x")
        self.put("b", "y")
        self.assertEqual(self.move("drawing", "a", "B"), 409)
        self.assertEqual(self.move("drawing", "a", "p/a"), 200)
        self.assertEqual(self.move("drawing", "p/a", "p/A"), 200)
        self.assertEqual(self.move("folder", "p", "P"), 200)
        self.assertEqual((self.dir / "P/A.mmd").read_text(), "x")
        self.assertEqual(self.move("drawing", "nada", "z"), 404)

    def test_move_folder_into_itself(self):
        self.put("p/a", "x")
        self.assertEqual(self.move("folder", "p", "p/q"), 400)
        self.assertTrue((self.dir / "p/a.mmd").exists())

    def test_trash_keeps_content(self):
        for text in ("um", "dois"):
            self.put("a", text)
            self.assertEqual(self.call("POST", "/api/trash", {"kind": "drawing", "path": "a"})[0], 200)
        self.put("p/b", "três")
        self.call("POST", "/api/trash", {"kind": "folder", "path": "p"})
        self.assertEqual(self.tree(), {"folders": [], "drawings": []})
        kept = sorted(p.read_text(encoding="utf-8") for p in (self.dir / ".lixeira").rglob("*.mmd"))
        self.assertEqual(kept, ["dois", "três", "um"])

    def test_root_is_never_trashed_or_moved(self):
        self.put("a", "x")
        for path in ("", ".", "/"):
            self.assertEqual(self.call("POST", "/api/trash", {"kind": "folder", "path": path})[0], 400)
            self.assertEqual(self.move("folder", path, "z"), 400)

    def test_rejects_bad_names(self):
        for bad in ("a:b", "CON", "con.x", "fim.", " a", ".x", "", "a\\b", "a//b", "x" * 300):
            self.assertEqual(self.put(bad, "")[0], 400, bad)
            self.assertEqual(self.call("POST", "/api/folder", {"path": bad})[0], 400, bad)

    @unittest.skipIf(os.name == "nt", "link simbólico exige permissão no Windows")
    def test_rejects_escape(self):
        out = TMP / "fora"
        out.mkdir(exist_ok=True)
        (out / "x.mmd").write_text("segredo")
        (self.dir / "link").symlink_to(out)
        for bad in ("../fora/x", str(out / "x"), "link/x"):
            self.assertEqual(self.call("GET", "/api/drawing", path=bad)[0], 400, bad)
            self.assertEqual(self.put(bad, "y")[0], 400, bad)
        self.assertEqual((out / "x.mmd").read_text(), "segredo")
        self.assertEqual(self.tree()["drawings"], [])

    def test_bad_body_is_400(self):
        self.assertEqual(self.call("PUT", "/api/drawing", b"{", path="a")[0], 400)
        self.assertEqual(self.call("PUT", "/api/drawing", {"text": 3, "hash": None}, path="a")[0], 400)

    def test_host_and_origin(self):
        self.assertEqual(self.call("GET", "/api/tree", headers={"Host": "mau.com"})[0], 403)
        self.assertEqual(self.call("GET", "/api/tree", headers={"Origin": "http://mau.com"})[0], 403)
        self.assertEqual(self.call("PUT", "/api/drawing", {"text": "", "hash": None},
                                   {"Origin": "http://mau.com"}, path="a")[0], 403)
        ok = {"Origin": f"http://127.0.0.1:{self.port}"}
        self.assertEqual(self.call("GET", "/api/tree", headers=ok)[0], 200)

    def test_thumb_roundtrip_and_limits(self):
        h = "a" * 64
        self.assertEqual(self.call("GET", "/api/thumb", hash=h)[0], 404)
        self.assertEqual(self.call("PUT", "/api/thumb", {"w": 1}, hash=h)[0], 200)
        self.assertEqual(self.call("GET", "/api/thumb", hash=h), (200, {"w": 1}))
        self.assertEqual(self.call("GET", "/api/thumb", hash="../x")[0], 400)
        self.assertEqual(self.call("PUT", "/api/thumb", {"w": "x" * 300000}, hash=h)[0], 413)

    def test_import_scope(self):
        home = TMP / "home"
        (home / "p/.git").mkdir(parents=True)
        (home / "p/node_modules").mkdir()
        for f in ("a.md", "b.mmd", "c.txt", ".git/d.md", "node_modules/e.md"):
            (home / "p" / f).write_text("oi")
        self.assertEqual(self.call("GET", "/api/import", path="~/p/a.md")[1]["files"][0]["text"], "oi")
        files = self.call("GET", "/api/import", path="~/p")[1]["files"]
        self.assertEqual(sorted(Path(f["path"]).name for f in files), ["a.md", "b.mmd"])
        self.assertEqual(self.call("GET", "/api/import", path="~/p/c.txt")[0], 400)
        self.assertEqual(self.call("GET", "/api/import", path=str(TMP))[0], 400)
        self.assertEqual(self.call("GET", "/api/import", path="~/nada")[0], 404)
        self.assertEqual(self.call("GET", "/api/complete", path="~/p/")[1]["options"], ["~/p/node_modules/", "~/p/a.md", "~/p/b.mmd"])
        self.assertEqual(self.call("GET", "/api/complete", path="~/p/B")[1]["options"], ["~/p/b.mmd"])
        self.assertEqual(self.call("GET", "/api/complete", path="/")[1]["options"], [])

    def test_theme_created_once(self):
        text = self.call("GET", "/api/theme")[1]["text"]
        self.assertIn("#f2c14e", text)
        (self.dir / "tema.txt").write_text("fundo = #000")
        self.assertEqual(self.call("GET", "/api/theme")[1]["text"], "fundo = #000")

    def test_static_files(self):
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/") as r:
            self.assertIn("text/html", r.headers["Content-Type"])


if __name__ == "__main__":
    unittest.main()
