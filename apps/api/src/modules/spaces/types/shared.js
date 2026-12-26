import { IMAGES, WAKATIME_CLI } from '../../../integrations/sandbox-tools.js';

export const WAKATIME_CLI_VERSION = WAKATIME_CLI.version;

export const WAKATIME_CLI_SHA256 = WAKATIME_CLI.sha256;

export const SELKIES_IMAGE = IMAGES.selkies;

export const OPENBOX_MENU = new URL('../../../../../space-runtime/images/shared/openbox-menu.xml', import.meta.url);

export const linuxserverVersions = (name, repo) => [
  {
    name,
    fromTemplate: true,
    note: 'linuxserver image, updated when its template rebuilds',
    latestUrl: `https://github.com/linuxserver/${repo}/releases`,
  },
];

export const wakatimeCliVersion = () => ({
  name: 'wakatime-cli',
  current: WAKATIME_CLI_VERSION,
  latestUrl: 'https://github.com/wakatime/wakatime-cli/releases/latest',
});

export const selkiesBaseVersion = () => ({
  name: 'Desktop base',
  base: true,
  current: SELKIES_IMAGE.split('/')
    .pop()
    .replace(/@sha256:(.{12}).*/, '@$1'),
  latestUrl: 'https://github.com/linuxserver/docker-baseimage-selkies/releases',
});

export const selkiesDesktopEnv = () => ({
  DISABLE_OPEN_TOOLS: 'true',
  SELKIES_COMMAND_ENABLED: 'false',
  SELKIES_PRINTING_ENABLED: 'false',
  HARDEN_OPENBOX: 'true',
  RESTART_APP: 'false',
  FILE_MANAGER_PATH: '/config',
  SELKIES_UI_SIDEBAR_SHOW_APPS: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_VIDEO_SETTINGS: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_SCREEN_SETTINGS: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_AUDIO_SETTINGS: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_STATS: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_SHORTCUTS: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_SHARING: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_GAMEPADS: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_SOFT_BUTTONS: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_GAMING_MODE: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_TRACKPAD: 'false|locked',
  SELKIES_UI_SIDEBAR_SHOW_WEBCAM: 'false|locked',
});

export const openboxResetFiles = () => [
  '.config/openbox/autostart',
  '.config/openbox/menu.xml',
  '.config/openbox/menu.xml.bak',
];

export const labwcResetFiles = () => [
  '.config/labwc/autostart',
  '.config/labwc/menu.xml',
  '.config/labwc/menu.xml.bak',
];

const SANDBOX_SUDO =
  "printf 'Defaults always_set_home\\nDefaults !env_reset\\nDefaults !fqdn\\n' > /etc/sudoers.d/vercel-sandbox && chmod 440 /etc/sudoers.d/vercel-sandbox";

const IMAGE_EXTRAS = {
  alpine: `RUN apk add --no-cache nodejs curl procps sudo && ${SANDBOX_SUDO}`,
  debian: `RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends nodejs curl procps sudo && rm -rf /var/lib/apt/lists/* && ${SANDBOX_SUDO}`,
};

export const desktopImage = ({ repository, tag, dockerfile, distro }) => ({
  repository,
  tag,
  image: `${repository}:${tag}`,
  dockerfile: `${dockerfile.trimEnd()}\n${IMAGE_EXTRAS[distro]}\n`,
});

export const withDesktopImage = (config, { repository, distro, imageOnly = false }) => {
  const image = desktopImage({
    repository,
    tag: config.build.tag.split(':').at(-1),
    dockerfile: config.build.dockerfile,
    distro,
  });
  return { ...config, prebuiltImage: image.image, desktopImage: image, imageOnly };
};
