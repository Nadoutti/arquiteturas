#!/usr/bin/env python3
"""Servidor local do Arquiteturas: arquivos estáticos e API sobre a pasta de desenhos.

Só usa a biblioteca padrão. Variáveis de ambiente:
    ARQUITETURAS_DIR       pasta dos desenhos (padrão: Documentos/arquiteturas)
    ARQUITETURAS_DATA_DIR  pasta do cache de miniaturas
    ARQUITETURAS_PORT      porta (padrão 8793)
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
HOST = "127.0.0.1"
PORT = int(os.environ.get("ARQUITETURAS_PORT") or 8793)
EXT = ".mmd"
TRASH = ".lixeira"
MAX_BODY = 16 * 1024 * 1024
MAX_THUMB = 256 * 1024
MAX_IMPORT_FILES = 200
MAX_IMPORT_SIZE = 1024 * 1024
LOCK = threading.RLock()
RESERVED = {"con", "prn", "aux", "nul", *(f"{n}{i}" for n in ("com", "lpt") for i in range(1, 10))}


# ---------- pastas ----------

def documents_dir():
    if os.name == "nt":
        import ctypes
        import uuid
        guid = uuid.UUID("{FDD39AD0-238F-46AF-ADB4-6C85480369C7}").bytes_le  # FOLDERID_Documents
        out = ctypes.c_wchar_p()
        if ctypes.windll.shell32.SHGetKnownFolderPath(guid, 0, None, ctypes.byref(out)) == 0:
            path = Path(out.value)
            ctypes.windll.ole32.CoTaskMemFree(out)
            return path
    for name in ("documents", "Documents", "Documentos"):
        if (Path.home() / name).is_dir():
            return Path.home() / name
    return Path.home() / "Documents"


def default_data_dir():
    if os.name == "nt":
        return Path(os.environ.get("APPDATA") or Path.home() / "AppData/Roaming") / "arquiteturas"
    return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share") / "arquiteturas"


DRAWINGS = Path(os.environ.get("ARQUITETURAS_DIR") or documents_dir() / "arquiteturas").expanduser()
DATA = Path(os.environ.get("ARQUITETURAS_DATA_DIR") or default_data_dir()).expanduser()


class ApiError(Exception):
    def __init__(self, status, error, **extra):
        super().__init__(error)
        self.status = status
        self.body = {"error": error, **extra}


def valid_name(s):
    """Nome aceito no Linux e no Windows."""
    return bool(s) and len(s.encode("utf-8")) <= 200 and s == s.strip() and s[0] != "." and s[-1] != "." \
        and not re.search(r'[<>:"/\\|?*\x00-\x1f]', s) and s.split(".")[0].strip().lower() not in RESERVED


def child(folder, name):
    """Filho de `folder` com esse nome, ignorando maiúsculas; None se não houver."""
    try:
        names = [p.name for p in folder.iterdir()]
    except (FileNotFoundError, NotADirectoryError):
        return None
    if name in names:
        return folder / name
    return next((folder / n for n in names if n.casefold() == name.casefold()), None)


def resolve(rel, kind):
    """Caminho relativo da API → caminho no disco. Lança ValueError se sair da pasta de desenhos."""
    parts = rel.split("/")
    if any(p in ("", ".", "..") or p.startswith(".") or "\\" in p or "\0" in p for p in parts):
        raise ValueError(rel)
    path = DRAWINGS
    for p in parts[:-1]:
        path = child(path, p) or path / p
    path = path / (parts[-1] + (EXT if kind == "drawing" else ""))
    if not path.resolve().is_relative_to(DRAWINGS.resolve()):
        raise ValueError(rel)
    return path


def target(rel, kind):
    """Como resolve, para caminhos que vão ser criados: exige nomes válidos."""
    if not all(valid_name(p) for p in rel.split("/")):
        raise ValueError(rel)
    return resolve(rel, kind)


def retry(fn):
    """No Windows, antivírus e OneDrive podem prender o arquivo por um instante."""
    for attempt in range(5):
        try:
            return fn()
        except PermissionError:
            if attempt == 4:
                raise
            time.sleep(0.1)


def atomic_write(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        retry(lambda: os.replace(tmp, path))
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def encodable(name):
    """No Linux, um nome de arquivo pode não ser UTF-8; esses não cabem na resposta da API."""
    try:
        name.encode("utf-8")
        return True
    except UnicodeEncodeError:
        return False


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


# ---------- desenhos ----------

def scan():
    DRAWINGS.mkdir(parents=True, exist_ok=True)
    folders, drawings = [], []
    for base, dirs, files in os.walk(DRAWINGS):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and encodable(d) and not (Path(base) / d).is_symlink())
        rel = Path(base).relative_to(DRAWINGS)
        folders += [(rel / d).as_posix() for d in dirs]
        for f in files:
            if f.startswith(".") or not f.lower().endswith(EXT) or not encodable(f):
                continue
            path = Path(base) / f
            try:
                if not path.resolve().is_relative_to(DRAWINGS.resolve()):
                    continue
                drawings.append({"path": (rel / f).as_posix()[:-len(EXT)], "mtime": path.stat().st_mtime,
                                 "hash": digest(path.read_bytes())})
            except OSError:
                continue
    return {"folders": sorted(folders), "drawings": sorted(drawings, key=lambda d: d["path"])}


def read_drawing(rel):
    path = resolve(rel, "drawing")
    try:
        raw = path.read_bytes()
    except (FileNotFoundError, IsADirectoryError):
        raise ApiError(404, "not found")
    try:
        return {"text": raw.decode("utf-8"), "hash": digest(raw)}
    except UnicodeDecodeError:
        raise ApiError(415, "not utf-8")


def write_drawing(rel, text, known):
    raw = text.encode("utf-8")
    with LOCK:
        if known is None:
            path = target(rel, "drawing")
            if child(path.parent, path.name):
                raise ApiError(409, "exists")
        else:
            path = resolve(rel, "drawing")
            current = path.read_bytes() if path.exists() else None
            if current is None:
                raise ApiError(409, "conflict", text=None, hash=None)
            if digest(current) != known:
                raise ApiError(409, "conflict", text=current.decode("utf-8", "replace"), hash=digest(current))
        atomic_write(path, raw)
    return {"hash": digest(raw)}


def make_folder(rel):
    with LOCK:
        path = target(rel, "folder")
        if child(path.parent, path.name):
            raise ApiError(409, "exists")
        path.mkdir(parents=True)
    return {}


def move(kind, a, b):
    with LOCK:
        src, dst = resolve(a, kind), target(b, kind)
        if not (src.is_dir() if kind == "folder" else src.is_file()):
            raise ApiError(404, "not found")
        if kind == "folder" and src.resolve() in dst.resolve().parents:
            raise ApiError(400, "inside itself")
        there = child(dst.parent, dst.name)
        if there and there != src:
            raise ApiError(409, "exists")
        dst.parent.mkdir(parents=True, exist_ok=True)
        retry(lambda: os.rename(src, dst))
    return {}


def trash_path(name):
    return DRAWINGS / TRASH / f"{datetime.now():%Y%m%d-%H%M%S-%f}-{name}"


def trash(kind, rel):
    with LOCK:
        src = resolve(rel, kind)
        if not (src.is_dir() if kind == "folder" else src.is_file()):
            raise ApiError(404, "not found")
        dst = trash_path(src.name)
        dst.parent.mkdir(exist_ok=True)
        retry(lambda: os.rename(src, dst))
    return {}


def keep(rel, text):
    """Guarda na lixeira uma versão que vai ser descartada num conflito."""
    atomic_write(trash_path(resolve(rel, "drawing").name), text.encode("utf-8"))
    return {}


# ---------- tema, miniaturas e importação ----------

def read_theme():
    path = DRAWINGS / "tema.txt"
    if not path.exists():
        atomic_write(path, (ROOT / "temas/estudos.txt").read_bytes())
    return {"text": path.read_bytes().decode("utf-8", "replace")}


def thumb_path(h):
    if not re.fullmatch(r"[0-9a-f]{64}", h):
        raise ValueError(h)
    return DATA / "thumbs" / f"{h}.json"


def in_home(text):
    path = Path(os.path.expanduser(text))
    if not path.is_absolute() or not path.resolve().is_relative_to(Path.home().resolve()):
        raise ValueError(text)
    return path


def is_importable(path):
    return path.suffix.lower() in (".md", ".mmd")


def import_files(text):
    path = in_home(text)
    if not path.exists():
        raise ApiError(404, "not found")
    if path.is_file():
        if not is_importable(path):
            raise ValueError(text)
        found = [path]
    else:
        found = []
        for base, dirs, files in os.walk(path):
            dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d != "node_modules")
            found += [Path(base) / f for f in sorted(files) if is_importable(Path(f)) and encodable(base + f)]
            if len(found) >= MAX_IMPORT_FILES:
                break
    out = []
    for f in found[:MAX_IMPORT_FILES]:
        try:
            in_home(str(f))
            if f.stat().st_size <= MAX_IMPORT_SIZE:
                out.append({"path": str(f), "text": f.read_bytes().decode("utf-8", "replace")})
        except (OSError, ValueError):
            continue
    return {"files": out}


def complete(text):
    cut = max(text.rfind("/"), text.rfind(os.sep)) + 1
    base, prefix = text[:cut], text[cut:].casefold()
    try:
        entries = sorted(in_home(base).iterdir(), key=lambda p: (not p.is_dir(), p.name.casefold()))
    except (OSError, ValueError):
        return {"options": []}
    out = []
    for p in entries:
        if not p.name.casefold().startswith(prefix) or (p.name.startswith(".") and not prefix.startswith(".")) \
                or not encodable(p.name):
            continue
        if p.is_dir():
            out.append(base + p.name + "/")
        elif is_importable(p):
            out.append(base + p.name)
    return {"options": out[:50]}


# ---------- HTTP ----------

class Handler(SimpleHTTPRequestHandler):
    # Tipos fixos: no Windows o Python lê do registro, que às vezes diz que .js é text/plain.
    extensions_map = {
        ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json",
        "": "application/octet-stream",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC), **kwargs)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _local(self):
        # Só aceita pedidos feitos ao próprio localhost (bloqueia DNS rebinding e outros sites).
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in hosts and (origin is None or origin in {f"http://{h}" for h in hosts})

    def _json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        size = int(self.headers.get("Content-Length") or 0)
        if size > MAX_BODY:
            raise ApiError(413, "too large")
        return self.rfile.read(size)

    def _api(self, method):
        url = urllib.parse.urlsplit(self.path)
        query = {k: v[0] for k, v in urllib.parse.parse_qs(url.query, keep_blank_values=True).items()}
        try:
            raw = self._body()
            if not self._local():
                raise ApiError(403, "forbidden")
            self._json(200, self._answer(method, url.path, query, raw))
        except ApiError as e:
            self._json(e.status, e.body)
        except (ValueError, KeyError, TypeError, AttributeError):
            self._json(400, {"error": "bad request"})
        except OSError as e:
            self._json(500, {"error": str(e)})

    def _answer(self, method, path, q, raw):
        route = (method, path[len("/api/"):])
        if route == ("GET", "tree"):
            return scan()
        if route == ("GET", "drawing"):
            return read_drawing(q["path"])
        if route == ("GET", "theme"):
            return read_theme()
        if route == ("GET", "import"):
            return import_files(q["path"])
        if route == ("GET", "complete"):
            return complete(q["path"])
        if route == ("GET", "thumb"):
            path = thumb_path(q["hash"])
            if not path.exists():
                raise ApiError(404, "not found")
            return json.loads(path.read_bytes())
        if route == ("PUT", "thumb"):
            path = thumb_path(q["hash"])
            if len(raw) > MAX_THUMB:
                raise ApiError(413, "too large")
            json.loads(raw)
            atomic_write(path, raw)
            return {}
        body = json.loads(raw) if raw else {}
        if route == ("PUT", "drawing"):
            return write_drawing(q["path"], body["text"], body["hash"])
        if route == ("POST", "folder"):
            return make_folder(body["path"])
        if route == ("POST", "keep"):
            return keep(body["path"], body["text"])
        if route in (("POST", "move"), ("POST", "trash")):
            if body["kind"] not in ("drawing", "folder"):
                raise ValueError(body["kind"])
            if route[1] == "move":
                return move(body["kind"], body["from"], body["to"])
            return trash(body["kind"], body["path"])
        raise ApiError(404, "not found")

    def _static(self, method):
        if not self._local():
            return self._json(403, {"error": "forbidden"})
        getattr(super(), method)()

    def do_GET(self):
        self._api("GET") if self.path.startswith("/api/") else self._static("do_GET")

    def do_HEAD(self):
        self._static("do_HEAD")

    def do_PUT(self):
        self._api("PUT")

    def do_POST(self):
        self._api("POST")


def make_server(port):
    return ThreadingHTTPServer((HOST, port), Handler)


# ---------- abrir o app ----------

def browser_candidates():
    """Navegadores que abrem o app numa janela própria (modo --app)."""
    names = ["chromium", "chromium-browser", "brave", "brave-browser", "google-chrome-stable", "google-chrome", "msedge", "chrome"]
    found = [shutil.which(n) for n in names]
    if os.name == "nt":
        for base in filter(None, map(os.environ.get, ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"))):
            found += [str(Path(base) / p) for p in ("Microsoft/Edge/Application/msedge.exe",
                                                     "Google/Chrome/Application/chrome.exe",
                                                     "BraveSoftware/Brave-Browser/Application/brave.exe")]
    return [f for f in found if f and Path(f).is_file()]


def open_app(url):
    for exe in browser_candidates():
        try:
            subprocess.Popen([exe, f"--app={url}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
        except OSError:
            continue
    webbrowser.open(url)


def already_running(url):
    try:
        with urllib.request.urlopen(url + "api/theme", timeout=1) as r:
            return r.status == 200
    except OSError:
        return False


def main():
    url = f"http://{HOST}:{PORT}/"
    want_open = "--open" in sys.argv[1:]
    # Checa antes de abrir a porta: no Windows dois servidores conseguem ocupar a mesma porta.
    if already_running(url):
        if want_open:
            open_app(url)
        else:
            print(f"O servidor já está rodando em {url}")
        return
    ThreadingHTTPServer.allow_reuse_address = os.name != "nt"
    try:
        srv = make_server(PORT)
    except OSError:
        print(f"Não consegui usar a porta {PORT}. Outro programa está usando? Tente ARQUITETURAS_PORT=8794.")
        sys.exit(1)
    DRAWINGS.mkdir(parents=True, exist_ok=True)
    print(f"Arquiteturas rodando em {url}\nDesenhos em {DRAWINGS}")
    if want_open:
        print("Deixe esta janela aberta enquanto usa o app. Para encerrar, feche-a ou aperte Ctrl+C.")
        threading.Timer(0.3, open_app, args=(url,)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
