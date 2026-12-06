import os
import socket
import struct
import subprocess
import sys
import time

VERSION = "0.1.0"
HEARTBEAT_INTERVAL = 120.0
RETRY_SECONDS = 30.0
IDLE_AFTER_MS = 30000
LOCK_RESCAN_SECONDS = 15.0
SEARCH_DEPTH = 6
RECONNECT_SECONDS = 3.0
CLI = os.environ.get("KICAD_HACKATIME_CLI", "/opt/wakatime/wakatime-cli-linux-amd64")
ROOT = os.environ.get("KICAD_HACKATIME_ROOT", os.path.expanduser("~"))

EDITORS = {
    "Schematic Editor": ("schematic", ".kicad_sch", "KiCAD Schematic"),
    "PCB Editor": ("pcb", ".kicad_pcb", "KiCAD PCB"),
    "Symbol Editor": ("symbol", ".kicad_sym", "KiCAD Symbol"),
    "Footprint Editor": ("footprint", ".kicad_mod", "KiCAD Footprint"),
}
SEPARATOR = " — "
SKIPPED_DIRS = {"node_modules", "__pycache__"}


class Document:
    def __init__(self, kind, name, modified):
        self.kind = kind
        self.name = name
        self.modified = modified

    @property
    def key(self):
        return (self.kind, self.name)

    @property
    def extension(self):
        return next(ext for kind, ext, _ in EDITORS.values() if kind == self.kind)

    @property
    def language(self):
        return next(language for kind, _, language in EDITORS.values() if kind == self.kind)


def parse_title(title):
    if SEPARATOR not in title:
        return None
    left, editor = title.rsplit(SEPARATOR, 1)
    editor = editor.strip()
    if editor not in EDITORS:
        return "manager" if editor.startswith("KiCad") else None
    modified = left.startswith("*")
    if modified:
        left = left[1:]
    name = left.split(" [", 1)[0].strip()
    if not name:
        return None
    return Document(EDITORS[editor][0], name, modified)


class Resolver:
    def __init__(self, root=ROOT, clock=time.monotonic):
        self.root = root
        self.clock = clock
        self.locks = {}
        self.scanned_at = None

    def walk(self):
        base_depth = self.root.rstrip(os.sep).count(os.sep)
        for folder, dirs, files in os.walk(self.root):
            depth = folder.rstrip(os.sep).count(os.sep) - base_depth
            dirs[:] = [] if depth >= SEARCH_DEPTH else [d for d in dirs if not d.startswith(".") and d not in SKIPPED_DIRS]
            yield folder, dirs, files

    def scan_locks(self, force=False):
        now = self.clock()
        if not force and self.scanned_at is not None and now - self.scanned_at < LOCK_RESCAN_SECONDS:
            return
        self.scanned_at = now
        locks = {}
        for folder, _, files in self.walk():
            for name in files:
                if name.startswith("~") and name.endswith(".lck"):
                    target = os.path.join(folder, name[1:-4])
                    if os.path.isfile(target):
                        locks[os.path.basename(target)] = target
        self.locks = locks

    def open_folders(self):
        return sorted({os.path.dirname(path) for path in self.locks.values()})

    def find(self, relative):
        for folder in self.open_folders():
            candidate = os.path.join(folder, relative)
            if os.path.isfile(candidate):
                return candidate
        for folder, _, _ in self.walk():
            candidate = os.path.join(folder, relative)
            if os.path.isfile(candidate):
                return candidate
        return None

    def resolve(self, doc):
        if doc.kind in ("schematic", "pcb"):
            filename = doc.name + doc.extension
            self.scan_locks()
            if filename not in self.locks:
                self.scan_locks(force=True)
            return self.locks.get(filename) or self.find(filename)
        library, _, item = doc.name.partition(":")
        if not item:
            return None
        self.scan_locks()
        if doc.kind == "symbol":
            return self.find(library + ".kicad_sym")
        return self.find(os.path.join(library + ".pretty", item + ".kicad_mod"))


def project_for(path):
    folder = os.path.dirname(path)
    if folder.endswith(".pretty"):
        folder = os.path.dirname(folder)
    try:
        projects = sorted(name for name in os.listdir(folder) if name.endswith(".kicad_pro"))
    except OSError:
        projects = []
    if projects:
        return projects[0][: -len(".kicad_pro")]
    return os.path.basename(folder) or None


class Edits:
    def __init__(self):
        self.files = {}

    def read(self, path):
        try:
            with open(path, "rb") as source:
                lines = [hash(line) for line in source.read().splitlines()]
        except OSError:
            return None, None
        previous, lineno = self.files.get(path, (None, 1))
        if previous is not None and previous != lines:
            lineno = next((index for index, (old, new) in enumerate(zip(previous, lines)) if old != new), min(len(previous), len(lines))) + 1
        self.files[path] = (lines, lineno)
        return len(lines), lineno


class Window:
    def __init__(self):
        self.title = ""
        self.app_id = ""
        self.activated = False
        self.doc = None


class Tracker:
    def __init__(self, send, clock=time.time):
        self.send = send
        self.clock = clock
        self.windows = {}
        self.focused = None
        self.last_doc = None
        self.active = True
        self.last_key = None
        self.last_sent = None
        self.failed = None

    def window(self, handle, title, app_id, activated):
        window = self.windows.setdefault(handle, Window())
        parsed = parse_title(title) if app_id == "kicad" else None
        previous = window.doc if isinstance(window.doc, Document) else None
        window.title, window.app_id, window.activated = title, app_id, activated
        window.doc = parsed
        if activated:
            self.focused = handle
        elif self.focused == handle:
            self.focused = None
        if isinstance(parsed, Document):
            if activated:
                self.last_doc = parsed
            if previous and previous.key == parsed.key and previous.modified and not parsed.modified:
                self.emit(parsed, write=True)
                return
        self.maybe_send()

    def closed(self, handle):
        self.windows.pop(handle, None)
        if self.focused == handle:
            self.focused = None

    def idle(self, idle):
        self.active = not idle
        self.maybe_send()

    def tick(self):
        self.maybe_send()

    def current(self):
        window = self.windows.get(self.focused)
        if window is None or window.app_id != "kicad":
            return None
        if isinstance(window.doc, Document):
            return window.doc
        if window.doc == "manager":
            return None
        return self.last_doc

    def maybe_send(self):
        if not self.active:
            return
        doc = self.current()
        if doc is None:
            return
        now = self.clock()
        if self.failed and self.failed[0] == doc.key and now - self.failed[1] < RETRY_SECONDS:
            return
        if doc.key != self.last_key or self.last_sent is None or now - self.last_sent >= HEARTBEAT_INTERVAL:
            self.emit(doc, write=False)

    def emit(self, doc, write):
        now = self.clock()
        if self.send(doc, write, now):
            self.last_key = doc.key
            self.last_sent = now
            self.failed = None
        else:
            self.failed = (doc.key, now)


def kicad_version():
    try:
        out = subprocess.run(["kicad-cli", "version"], capture_output=True, text=True, timeout=30).stdout.strip()
        return out.split()[0] if out else "unknown"
    except (OSError, subprocess.SubprocessError):
        return "unknown"


class Sender:
    def __init__(self, resolver, cli=CLI, log=None):
        self.resolver = resolver
        self.cli = cli
        self.log = log or (lambda message: None)
        self.plugin = f"kicad/{kicad_version()} kicad-hackatime/{VERSION}"
        self.running = []
        self.edits = Edits()

    def args(self, doc, write, when, path):
        args = [
            self.cli,
            "--entity", path,
            "--entity-type", "file",
            "--category", "coding",
            "--language", doc.language,
            "--plugin", self.plugin,
            "--time", f"{when:.3f}",
            "--write=true" if write else "--write=false",
        ]
        project = project_for(path)
        if project:
            args += ["--project", project]
        lines, lineno = self.edits.read(path)
        if lines is not None:
            args += ["--lines-in-file", str(lines), "--lineno", str(lineno)]
        return args

    def __call__(self, doc, write, when):
        self.running = [process for process in self.running if process.poll() is None]
        path = self.resolver.resolve(doc)
        if not path:
            self.log(f"could not find the file for {doc.name}{doc.extension}")
            return False
        try:
            self.running.append(
                subprocess.Popen(
                    self.args(doc, write, when, path),
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            )
        except OSError as exc:
            self.log(f"could not run wakatime-cli: {exc}")
            return False
        return True


TOPLEVEL_MANAGER = "zwlr_foreign_toplevel_manager_v1"
IDLE_NOTIFIER = "ext_idle_notifier_v1"
SEAT = "wl_seat"
ACTIVATED = 2


def pack_string(text):
    raw = text.encode() + b"\0"
    return struct.pack("<I", len(raw)) + raw + b"\0" * (-len(raw) % 4)


def read_string(data, offset):
    size = struct.unpack_from("<I", data, offset)[0]
    offset += 4
    text = data[offset : offset + size - 1].decode(errors="replace") if size else ""
    return text, offset + ((size + 3) & ~3)


class Wayland:
    def __init__(self, tracker, path):
        self.tracker = tracker
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.connect(path)
        self.sock.settimeout(1.0)
        self.next_id = 2
        self.kinds = {1: "display"}
        self.bound = {}
        self.pending = {}
        self.buffer = b""
        self.registry = self.new("registry")
        self.request(1, 1, struct.pack("<I", self.registry))

    def new(self, kind):
        object_id = self.next_id
        self.next_id += 1
        self.kinds[object_id] = kind
        return object_id

    def request(self, object_id, opcode, payload=b""):
        self.sock.sendall(struct.pack("<II", object_id, ((8 + len(payload)) << 16) | opcode) + payload)

    def bind(self, name, interface, version):
        object_id = self.new(interface)
        self.bound[interface] = object_id
        self.request(self.registry, 0, struct.pack("<I", name) + pack_string(interface) + struct.pack("<II", version, object_id))
        if SEAT in self.bound and IDLE_NOTIFIER in self.bound and "idle" not in self.bound:
            idle = self.new("idle")
            self.bound["idle"] = idle
            self.request(self.bound[IDLE_NOTIFIER], 1, struct.pack("<III", idle, IDLE_AFTER_MS, self.bound[SEAT]))

    def run(self):
        while True:
            try:
                chunk = self.sock.recv(65536)
                if not chunk:
                    raise ConnectionError("the compositor closed the connection")
                self.buffer += chunk
            except socket.timeout:
                pass
            self.dispatch()
            self.tracker.tick()

    def dispatch(self):
        while len(self.buffer) >= 8:
            object_id, word = struct.unpack_from("<II", self.buffer)
            size, opcode = word >> 16, word & 0xFFFF
            if size < 8 or len(self.buffer) < size:
                return
            body, self.buffer = self.buffer[8:size], self.buffer[size:]
            self.event(object_id, self.kinds.get(object_id), opcode, body)

    def event(self, object_id, kind, opcode, body):
        if kind == "display" and opcode == 0:
            message, _ = read_string(body, 8)
            raise ConnectionError(f"protocol error: {message}")
        if kind == "registry" and opcode == 0:
            name = struct.unpack_from("<I", body)[0]
            interface, offset = read_string(body, 4)
            version = struct.unpack_from("<I", body, offset)[0]
            wanted = {SEAT: 1, IDLE_NOTIFIER: 1, TOPLEVEL_MANAGER: 3}.get(interface)
            if wanted and interface not in self.bound:
                self.bind(name, interface, min(version, wanted))
        elif kind == TOPLEVEL_MANAGER and opcode == 0:
            handle = struct.unpack_from("<I", body)[0]
            self.kinds[handle] = "toplevel"
            self.pending[handle] = {"title": "", "app_id": "", "activated": False}
        elif kind == "toplevel":
            self.toplevel(object_id, opcode, body)
        elif kind == "idle":
            self.tracker.idle(opcode == 0)

    def toplevel(self, handle, opcode, body):
        state = self.pending.setdefault(handle, {"title": "", "app_id": "", "activated": False})
        if opcode == 0:
            state["title"] = read_string(body, 0)[0]
        elif opcode == 1:
            state["app_id"] = read_string(body, 0)[0]
        elif opcode == 4:
            size = struct.unpack_from("<I", body)[0]
            state["activated"] = ACTIVATED in struct.unpack_from(f"<{size // 4}I", body, 4)
        elif opcode == 5:
            self.tracker.window(handle, state["title"], state["app_id"], state["activated"])
        elif opcode == 6:
            self.tracker.closed(handle)
            self.pending.pop(handle, None)
            self.kinds.pop(handle, None)
            self.request(handle, 7)


def wayland_path():
    runtime = os.environ.get("XDG_RUNTIME_DIR", "")
    return os.path.join(runtime, os.environ.get("WAYLAND_DISPLAY", "wayland-0"))


def main():
    logged = []

    def log(message):
        if not logged or logged[-1] != message:
            logged[:] = [message]
            print(f"kicad-hackatime: {message}", file=sys.stderr, flush=True)

    resolver = Resolver()
    sender = Sender(resolver, log=log)
    while True:
        try:
            Wayland(Tracker(sender), wayland_path()).run()
        except (OSError, ConnectionError, struct.error) as exc:
            log(str(exc))
        time.sleep(RECONNECT_SECONDS)


if __name__ == "__main__":
    main()
