ARG BASE_IMAGE=vcr.vercel.com/vercel/sandbox/universal:latest
FROM ${BASE_IMAGE}
ARG CODE_SERVER_VERSION
ARG CODE_SERVER_SHA256
USER root
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends openssh-client && rm -rf /var/lib/apt/lists/*
COPY install-code-server.sh /tmp/install-code-server.sh
RUN bash /tmp/install-code-server.sh && rm /tmp/install-code-server.sh
USER ubuntu
