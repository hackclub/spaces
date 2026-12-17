init 20 python:

    def spaces_setup_command():
        ap = renpy.arguments.ArgumentParser()
        ap.add_argument("projects")
        args = ap.parse_args()

        persistent.projects_directory = args.projects
        project.multipersistent.projects_directory = args.projects
        project.multipersistent.save()
        persistent.has_chosen_language = True
        renpy.save_persistent()

        return False

    renpy.arguments.register_command("spaces_setup", spaces_setup_command)

    def spaces_open_directory(self):
        import subprocess

        try:
            subprocess.Popen([ "codium", "--no-sandbox", "--disable-gpu", "--disable-workspace-trust", "--password-store=basic", self.directory ])
        except Exception:
            pass

    OpenDirectory.__call__ = spaces_open_directory

    spaces_active_project = [ None ]

    def spaces_record_active_project():
        current = project.current
        path = current.path if current is not None else ""

        if path == spaces_active_project[0]:
            return

        spaces_active_project[0] = path

        try:
            with open("/tmp/renpy-active-project", "w") as f:
                f.write(path)
        except Exception:
            pass

    config.interact_callbacks.append(spaces_record_active_project)
