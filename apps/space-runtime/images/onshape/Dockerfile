FROM {{BASE_IMAGE}}
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends chromium fonts-liberation libgl1-mesa-dri && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /etc/chromium/policies/managed /opt/onshape && echo {{base64:policies}} | base64 -d > /etc/chromium/policies/managed/spaces.json && chmod 644 /etc/chromium/policies/managed/spaces.json && echo {{base64:run}} | base64 -d > /opt/onshape/run && chmod 755 /opt/onshape/run && echo /opt/onshape/run > /defaults/autostart && echo {{base64:menu}} | base64 -d > /defaults/menu.xml
