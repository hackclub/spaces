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
