FROM {{BASE_IMAGE}}
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends foot thunar mousepad xdg-utils git curl nano htop unzip && rm -rf /var/lib/apt/lists/*
RUN echo {{base64:autostart}} | base64 -d > /defaults/autostart_wayland
