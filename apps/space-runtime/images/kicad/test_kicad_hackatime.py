import os
import tempfile
import unittest

import kicad_hackatime as kh


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


class Sent(list):
    def __call__(self, doc, write, when):
        self.append((doc.kind, doc.name, write, when))
        return True


class ParseTitle(unittest.TestCase):
    def test_editors(self):
        doc = kh.parse_title("pcbtest — Schematic Editor")
        self.assertEqual((doc.kind, doc.name, doc.modified), ("schematic", "pcbtest", False))
        doc = kh.parse_title("*pcbtest — PCB Editor")
        self.assertEqual((doc.kind, doc.name, doc.modified), ("pcb", "pcbtest", True))
        doc = kh.parse_title("*Device:R [Read Only Library] — Symbol Editor")
        self.assertEqual((doc.kind, doc.name, doc.modified), ("symbol", "Device:R", True))
        doc = kh.parse_title("mylib:USB_C — Footprint Editor")
        self.assertEqual((doc.kind, doc.name), ("footprint", "mylib:USB_C"))

    def test_subsheet_keeps_the_sheet_file_name(self):
        doc = kh.parse_title("power [/Power/] — Schematic Editor")
        self.assertEqual(doc.name, "power")

    def test_manager_and_other_windows(self):
        self.assertEqual(kh.parse_title("pcbtest — KiCad 10.0"), "manager")
        self.assertIsNone(kh.parse_title("KiCad 10.0"))
        self.assertIsNone(kh.parse_title("3D Viewer"))
        self.assertEqual(kh.parse_title("untitled [Unsaved] — Schematic Editor").name, "untitled")


class TrackerTest(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.sent = Sent()
        self.tracker = kh.Tracker(self.sent, clock=self.clock)

    def test_sends_on_focus_then_every_two_minutes_while_active(self):
        self.tracker.window(1, "pcbtest — Schematic Editor", "kicad", True)
        self.assertEqual(len(self.sent), 1)
        self.clock.now += 60
        self.tracker.tick()
        self.assertEqual(len(self.sent), 1)
        self.clock.now += 60
        self.tracker.tick()
        self.assertEqual(len(self.sent), 2)

    def test_idle_stops_heartbeats_and_activity_resumes_them(self):
        self.tracker.window(1, "pcbtest — Schematic Editor", "kicad", True)
        self.tracker.idle(True)
        self.clock.now += 600
        self.tracker.tick()
        self.assertEqual(len(self.sent), 1)
        self.tracker.idle(False)
        self.assertEqual(len(self.sent), 2)

    def test_switching_editor_sends_at_once(self):
        self.tracker.window(1, "pcbtest — Schematic Editor", "kicad", True)
        self.tracker.window(1, "pcbtest — Schematic Editor", "kicad", False)
        self.tracker.window(2, "pcbtest — PCB Editor", "kicad", True)
        self.assertEqual([entry[0] for entry in self.sent], ["schematic", "pcb"])

    def test_save_sends_a_write_even_when_idle(self):
        self.tracker.window(1, "*pcbtest — PCB Editor", "kicad", True)
        self.tracker.idle(True)
        self.tracker.window(1, "pcbtest — PCB Editor", "kicad", True)
        self.assertEqual(self.sent[-1][2], True)

    def test_dialogs_count_for_the_last_document_but_the_project_manager_does_not(self):
        self.tracker.window(1, "pcbtest — PCB Editor", "kicad", True)
        self.tracker.window(1, "pcbtest — PCB Editor", "kicad", False)
        self.tracker.window(2, "3D Viewer", "kicad", True)
        self.clock.now += 120
        self.tracker.tick()
        self.assertEqual([entry[0] for entry in self.sent], ["pcb", "pcb"])
        self.tracker.window(2, "3D Viewer", "kicad", False)
        self.tracker.window(3, "pcbtest — KiCad 10.0", "kicad", True)
        self.clock.now += 300
        self.tracker.tick()
        self.assertEqual(len(self.sent), 2)

    def test_other_apps_are_ignored(self):
        self.tracker.window(1, "notes — Schematic Editor", "foot", True)
        self.assertEqual(self.sent, [])

    def test_failed_send_is_retried_later(self):
        results = [False, True]
        calls = []

        def send(doc, write, when):
            calls.append(when)
            return results.pop(0)

        tracker = kh.Tracker(send, clock=self.clock)
        tracker.window(1, "pcbtest — Schematic Editor", "kicad", True)
        tracker.tick()
        self.assertEqual(len(calls), 1)
        self.clock.now += kh.RETRY_SECONDS
        tracker.tick()
        self.assertEqual(len(calls), 2)


class ResolverTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = self.tmp.name
        self.project = os.path.join(self.root, "boards", "blinky")
        os.makedirs(os.path.join(self.project, "parts.pretty"))
        for name in ("blinky.kicad_pro", "blinky.kicad_sch", "power.kicad_sch", "blinky.kicad_pcb", "parts.kicad_sym"):
            open(os.path.join(self.project, name), "w").close()
        open(os.path.join(self.project, "parts.pretty", "USB_C.kicad_mod"), "w").close()
        open(os.path.join(self.project, "~blinky.kicad_sch.lck"), "w").close()
        self.resolver = kh.Resolver(root=self.root)

    def tearDown(self):
        self.tmp.cleanup()

    def path(self, *parts):
        return os.path.join(self.project, *parts)

    def test_open_documents_come_from_lock_files(self):
        self.assertEqual(self.resolver.resolve(kh.parse_title("blinky — Schematic Editor")), self.path("blinky.kicad_sch"))

    def test_subsheets_and_unlocked_files_are_found_by_name(self):
        self.assertEqual(self.resolver.resolve(kh.parse_title("power [/Power/] — Schematic Editor")), self.path("power.kicad_sch"))
        self.assertEqual(self.resolver.resolve(kh.parse_title("blinky — PCB Editor")), self.path("blinky.kicad_pcb"))

    def test_libraries(self):
        self.assertEqual(self.resolver.resolve(kh.parse_title("parts:LED — Symbol Editor")), self.path("parts.kicad_sym"))
        self.assertEqual(
            self.resolver.resolve(kh.parse_title("*parts:USB_C — Footprint Editor")),
            self.path("parts.pretty", "USB_C.kicad_mod"),
        )
        self.assertIsNone(self.resolver.resolve(kh.parse_title("Device:R — Symbol Editor")))

    def test_project_name_comes_from_the_kicad_pro_file(self):
        self.assertEqual(kh.project_for(self.path("blinky.kicad_pcb")), "blinky")
        self.assertEqual(kh.project_for(self.path("parts.pretty", "USB_C.kicad_mod")), "blinky")


class EditsTest(unittest.TestCase):
    def write(self, path, lines):
        with open(path, "w") as out:
            out.write("".join(line + "\n" for line in lines))

    def test_lineno_is_the_first_changed_line(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "board.kicad_pcb")
            edits = kh.Edits()
            self.write(path, ["a", "b", "c", "d"])
            self.assertEqual(edits.read(path), (4, 1))
            self.write(path, ["a", "b", "X", "d", "e"])
            self.assertEqual(edits.read(path), (5, 3))
            self.assertEqual(edits.read(path), (5, 3))
            self.write(path, ["a", "b", "X", "d", "e", "f"])
            self.assertEqual(edits.read(path), (6, 6))
            self.assertEqual(edits.read(os.path.join(tmp, "missing.kicad_pcb")), (None, None))


class SenderArgs(unittest.TestCase):
    def test_heartbeat_fields(self):
        with tempfile.TemporaryDirectory() as tmp:
            open(os.path.join(tmp, "blinky.kicad_pro"), "w").close()
            path = os.path.join(tmp, "blinky.kicad_sch")
            with open(path, "w") as out:
                out.write("(kicad_sch\n)\n")
            sender = kh.Sender(kh.Resolver(root=tmp), cli="wakatime-cli")
            args = sender.args(kh.parse_title("blinky — Schematic Editor"), True, 1700000000.0, path)
            pairs = {}
            index = 1
            while index < len(args):
                if args[index].startswith("--write"):
                    pairs["--write"] = args[index].split("=", 1)[1]
                    index += 1
                else:
                    pairs[args[index]] = args[index + 1]
                    index += 2
            self.assertEqual(pairs["--entity"], path)
            self.assertEqual(pairs["--entity-type"], "file")
            self.assertEqual(pairs["--category"], "coding")
            self.assertEqual(pairs["--language"], "KiCAD Schematic")
            self.assertEqual(pairs["--project"], "blinky")
            self.assertEqual(pairs["--lines-in-file"], "2")
            self.assertEqual(pairs["--lineno"], "1")
            self.assertEqual(pairs["--write"], "true")
            self.assertTrue(pairs["--plugin"].startswith("kicad/"))


if __name__ == "__main__":
    unittest.main()
