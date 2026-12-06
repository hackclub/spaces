FROM {{BASE_IMAGE}}
ARG WAKATIME_CLI_VERSION={{WAKATIME_CLI_VERSION}}
ARG WAKATIME_CLI_SHA256={{WAKATIME_CLI_SHA256}}
RUN mkdir -p /opt/wakatime /opt/kicad-hackatime /custom-services.d && curl -fsSL --retry 5 --retry-all-errors --retry-delay 5 -o /tmp/wakatime.zip "https://github.com/wakatime/wakatime-cli/releases/download/${WAKATIME_CLI_VERSION}/wakatime-cli-linux-amd64.zip" && echo "${WAKATIME_CLI_SHA256}  /tmp/wakatime.zip" | sha256sum -c - && python3 -m zipfile -e /tmp/wakatime.zip /opt/wakatime && chmod 755 /opt/wakatime/wakatime-cli-linux-amd64 && rm -f /tmp/wakatime.zip
RUN echo {{base64:tracker}} | base64 -d > /opt/kicad-hackatime/kicad_hackatime.py && echo {{base64:service}} | base64 -d > /custom-services.d/kicad-hackatime && chmod 755 /custom-services.d/kicad-hackatime && chmod -R a+rX /opt/kicad-hackatime /opt/wakatime
