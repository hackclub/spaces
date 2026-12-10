import subprocess
import renpy

class Editor(renpy.editor.Editor):
    has_projects = True

    def begin(self, new_window=False, **kwargs):
        self.args = []

    def open_project(self, project):
        self.args.append(project)

    def open(self, filename, line=None, **kwargs):
        if line:
            self.args.extend(["--goto", "{}:{}".format(filename, line)])
        else:
            self.args.append(filename)

    def end(self, **kwargs):
        subprocess.Popen(["codium", "--no-sandbox", "--disable-gpu", "--disable-workspace-trust", "--password-store=basic", "--reuse-window"] + self.args)
