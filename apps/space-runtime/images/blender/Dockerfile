FROM {{BASE_IMAGE}}
RUN sed -i -e 's#\(<keybind [^>]*>.*\)</keybind>#\1\n    </keybind>#' -e 's#\(<mousebind [^/>]*>.*\)</mousebind>#\1\n      </mousebind>#' /defaults/labwc.xml
ARG WAKATIME_CLI_VERSION={{WAKATIME_CLI_VERSION}}
ARG WAKATIME_CLI_SHA256={{WAKATIME_CLI_SHA256}}
ARG BLENDER_HACKATIME_VERSION={{BLENDER_HACKATIME_VERSION}}
ARG BLENDER_HACKATIME_SHA256={{BLENDER_HACKATIME_SHA256}}
RUN mkdir -p /opt/wakatime /opt/blender-hackatime && curl -fsSL --retry 5 --retry-all-errors --retry-delay 5 -o /tmp/wakatime.zip "https://github.com/wakatime/wakatime-cli/releases/download/${WAKATIME_CLI_VERSION}/wakatime-cli-linux-amd64.zip" && echo "${WAKATIME_CLI_SHA256}  /tmp/wakatime.zip" | sha256sum -c - && python3 -m zipfile -e /tmp/wakatime.zip /opt/wakatime && chmod 755 /opt/wakatime/wakatime-cli-linux-amd64 && curl -fsSL --retry 5 --retry-all-errors --retry-delay 5 -o /opt/blender-hackatime/blender_hackatime.zip "https://github.com/wally-hc/blender-hackatime/releases/download/v${BLENDER_HACKATIME_VERSION}/blender_hackatime-${BLENDER_HACKATIME_VERSION}.zip" && echo "${BLENDER_HACKATIME_SHA256}  /opt/blender-hackatime/blender_hackatime.zip" | sha256sum -c - && chmod -R a+rX /opt/blender-hackatime /opt/wakatime && rm -f /tmp/wakatime.zip
RUN mkdir -p /custom-cont-init.d && echo {{base64:install}} | base64 -d > /custom-cont-init.d/90-blender-hackatime && chmod 755 /custom-cont-init.d/90-blender-hackatime
