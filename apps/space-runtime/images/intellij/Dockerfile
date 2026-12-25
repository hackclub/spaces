FROM {{BASE_IMAGE}}
ARG IDEA_VERSION={{IDEA_VERSION}}
ARG IDEA_SHA256={{IDEA_SHA256}}
ARG WAKATIME_PLUGIN_URL={{WAKATIME_PLUGIN_URL}}
ARG WAKATIME_PLUGIN_SHA256={{WAKATIME_PLUGIN_SHA256}}
ARG WAKATIME_CLI_VERSION={{WAKATIME_CLI_VERSION}}
ARG WAKATIME_CLI_SHA256={{WAKATIME_CLI_SHA256}}
RUN mkdir -p /usr/share/man/man1 && apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates curl unzip git gh openssh-client fonts-liberation openjdk-25-jdk maven && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /opt/idea/app && curl -fsSL --retry 5 --retry-all-errors --retry-delay 5 -o /tmp/idea.tar.gz "https://github.com/JetBrains/intellij-community/releases/download/idea%2F${IDEA_VERSION}/idea-${IDEA_VERSION}.tar.gz" && echo "${IDEA_SHA256}  /tmp/idea.tar.gz" | sha256sum -c - && tar -xzf /tmp/idea.tar.gz -C /opt/idea/app --strip-components=1 && rm -f /tmp/idea.tar.gz
RUN mkdir -p /opt/wakatime /opt/idea/plugins && curl -fsSL --retry 5 --retry-all-errors --retry-delay 5 -o /opt/idea/plugins/WakaTime.jar "${WAKATIME_PLUGIN_URL}" && echo "${WAKATIME_PLUGIN_SHA256}  /opt/idea/plugins/WakaTime.jar" | sha256sum -c - && curl -fsSL --retry 5 --retry-all-errors --retry-delay 5 -o /tmp/wakatime.zip "https://github.com/wakatime/wakatime-cli/releases/download/${WAKATIME_CLI_VERSION}/wakatime-cli-linux-amd64.zip" && echo "${WAKATIME_CLI_SHA256}  /tmp/wakatime.zip" | sha256sum -c - && unzip -q /tmp/wakatime.zip -d /opt/wakatime && chmod 755 /opt/wakatime/wakatime-cli-linux-amd64 && chmod -R a+rX /opt/wakatime /opt/idea/plugins && rm -f /tmp/wakatime.zip
RUN echo {{base64:run}} | base64 -d > /opt/idea/run && echo {{base64:wakatimeCli}} | base64 -d > /opt/idea/wakatime-cli && chmod 755 /opt/idea/run /opt/idea/wakatime-cli && printf "\\nide.no.platform.update=true\\n" >> /opt/idea/app/bin/idea.properties && sed -i 's|<application class="\*"><maximized>|<application type="normal" class="*"><maximized>|' /etc/xdg/openbox/rc.xml && grep -q 'type="normal" class="\*"><maximized>' /etc/xdg/openbox/rc.xml && echo /opt/idea/run > /defaults/autostart && echo {{base64:menu}} | base64 -d > /defaults/menu.xml
