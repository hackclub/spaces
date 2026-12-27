FROM {{BASE_IMAGE}}
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-color-emoji libgl1-mesa-dri && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /etc/chromium/policies/managed /opt/slick && echo {{base64:policies}} | base64 -d > /etc/chromium/policies/managed/spaces.json && chmod 644 /etc/chromium/policies/managed/spaces.json && echo {{base64:run}} | base64 -d > /opt/slick/run && chmod 755 /opt/slick/run && echo /opt/slick/run > /defaults/autostart && echo {{base64:menu}} | base64 -d > /defaults/menu.xml
