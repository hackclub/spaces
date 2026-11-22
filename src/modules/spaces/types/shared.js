export const WAKATIME_CLI_VERSION = "v2.28.4";

export const SELKIES_IMAGE = "ghcr.io/linuxserver/baseimage-selkies:debiantrixie";

export const OPENBOX_MENU = new URL("../../../../space-images/shared/openbox-menu.xml", import.meta.url);

export const linuxserverVersions = (name, repo) => [
  { name, fromTemplate: true, note: "linuxserver image, updated when its template rebuilds", latestUrl: `https://github.com/linuxserver/${repo}/releases` }
];

export const wakatimeCliVersion = () => (
  { name: "wakatime-cli", current: WAKATIME_CLI_VERSION, latestUrl: "https://github.com/wakatime/wakatime-cli/releases/latest" }
);

export const selkiesBaseVersion = () => (
  { name: "Desktop base", current: "baseimage-selkies:debiantrixie", latestUrl: "https://github.com/linuxserver/docker-baseimage-selkies/releases" }
);

export const selkiesDesktopEnv = () => ({
  DISABLE_OPEN_TOOLS: "true",
  SELKIES_COMMAND_ENABLED: "false",
  SELKIES_PRINTING_ENABLED: "false",
  HARDEN_OPENBOX: "true",
  RESTART_APP: "false",
  FILE_MANAGER_PATH: "/config",
  SELKIES_UI_SIDEBAR_SHOW_APPS: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_VIDEO_SETTINGS: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_SCREEN_SETTINGS: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_AUDIO_SETTINGS: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_STATS: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_SHORTCUTS: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_SHARING: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_GAMEPADS: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_SOFT_BUTTONS: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_GAMING_MODE: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_TRACKPAD: "false|locked",
  SELKIES_UI_SIDEBAR_SHOW_WEBCAM: "false|locked"
});

export const openboxResetFiles = () => [".config/openbox/autostart", ".config/openbox/menu.xml", ".config/openbox/menu.xml.bak"];
