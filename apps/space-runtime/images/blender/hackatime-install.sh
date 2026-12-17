#!/bin/bash
BLENDER=$(command -v blender || ls /opt/blender*/blender 2>/dev/null | head -n 1)
[ -n "$BLENDER" ] || exit 0
s6-setuidgid abc env HOME=/config "$BLENDER" --command extension install-file -r user_default -e /opt/blender-hackatime/blender_hackatime.zip > /tmp/blender-hackatime-install.log 2>&1 || true
MARK=/config/.config/blender/.spaces-viewport-aa-off
[ -f "$MARK" ] || { s6-setuidgid abc env HOME=/config "$BLENDER" -b --python-expr "import bpy; bpy.context.preferences.system.viewport_aa = 'OFF'; bpy.ops.wm.save_userpref()" >> /tmp/blender-hackatime-install.log 2>&1 && s6-setuidgid abc mkdir -p /config/.config/blender && s6-setuidgid abc touch "$MARK"; }
MARK=/config/.config/blender/.spaces-temp-dir
TEMP_DIR=/config/.local/share/blender-temp
[ -f "$MARK" ] || { s6-setuidgid abc mkdir -p "$TEMP_DIR" && s6-setuidgid abc env HOME=/config "$BLENDER" -b --python-exit-code 1 --python-expr "import bpy; bpy.context.preferences.filepaths.temporary_directory = '$TEMP_DIR/'; bpy.ops.wm.save_userpref()" >> /tmp/blender-hackatime-install.log 2>&1 && s6-setuidgid abc touch "$MARK"; }
[ -d "$TEMP_DIR" ] || s6-setuidgid abc mkdir -p "$TEMP_DIR"
MARK=/config/.config/blender/.spaces-opengl
[ -f "$MARK" ] || { s6-setuidgid abc env HOME=/config "$BLENDER" -b --python-exit-code 1 --python-expr "import bpy; bpy.context.preferences.system.gpu_backend = 'OPENGL'; bpy.ops.wm.save_userpref()" >> /tmp/blender-hackatime-install.log 2>&1 && s6-setuidgid abc mkdir -p /config/.config/blender && s6-setuidgid abc touch "$MARK"; }
