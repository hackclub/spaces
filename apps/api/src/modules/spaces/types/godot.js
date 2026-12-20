import { renderImageFile } from '../images.js';
import {
  WAKATIME_CLI_VERSION,
  WAKATIME_CLI_SHA256,
  SELKIES_IMAGE,
  OPENBOX_MENU,
  wakatimeCliVersion,
  selkiesBaseVersion,
  selkiesDesktopEnv,
  openboxResetFiles,
  withDesktopImage,
} from './shared.js';

const GODOT_VERSION = '4.8';
const GODOT_SHA512 =
  '3b56f9fe8f0ea24c9af9ed820d6f7897664aef4aa0fba5fa8cfc2ed6022782bba1a7a1ca69b940e680b0e942b3e154c651db1609c9eb9c96f31f2fad8352193b';
const GODOT_WAKATIME_VERSION = '2.0.1';
const GODOT_WAKATIME_COMMIT = '87bfaba53afd6a3c05765a4d6ceb04e204e9be4d';

export default withDesktopImage(
  {
    kind: 'gui',
    category: 'Game engines',
    image: SELKIES_IMAGE,
    label: 'Godot',
    title: 'Godot',
    summary: 'Game engine, the full desktop editor',
    about:
      'Godot is a free and open-source engine for making 2D and 3D games, with the full desktop editor and GDScript, its Python-like scripting language.',
    description: 'Godot Engine',
    vcpus: 4,
    hackatime: true,
    github: true,
    repo: true,
    versions: [
      { name: 'Godot', current: GODOT_VERSION, latestUrl: 'https://github.com/godotengine/godot/releases/latest' },
      {
        name: 'Godot Super-Wakatime',
        current: GODOT_WAKATIME_VERSION,
        latestUrl: 'https://github.com/BudzioT/Godot_Super-Wakatime/releases/latest',
      },
      wakatimeCliVersion(),
      selkiesBaseVersion(),
    ],
    build: {
      tag: 'spaces-godot:4.8-1',
      dockerfile: renderImageFile(new URL('../../../../../space-runtime/images/godot/Dockerfile', import.meta.url), {
        values: {
          BASE_IMAGE: SELKIES_IMAGE,
          GODOT_VERSION,
          GODOT_SHA512,
          WAKATIME_CLI_VERSION,
          WAKATIME_CLI_SHA256,
          GODOT_WAKATIME_COMMIT,
        },
        files: {
          run: new URL('../../../../../space-runtime/images/godot/run.sh', import.meta.url),
          moveUploads: new URL('../../../../../space-runtime/images/godot/move-uploads.sh', import.meta.url),
          addPlugins: new URL('../../../../../space-runtime/images/godot/add-plugins.sh', import.meta.url),
          terminal: new URL('../../../../../space-runtime/images/godot/terminal.sh', import.meta.url),
          pluginCfg: new URL('../../../../../space-runtime/images/godot/spaces_uploads/plugin.cfg', import.meta.url),
          pluginGd: new URL('../../../../../space-runtime/images/godot/spaces_uploads/plugin.gd', import.meta.url),
          menu: OPENBOX_MENU,
        },
      }),
    },
    env: selkiesDesktopEnv(),
    resetFiles: openboxResetFiles(),
  },
  { repository: 'godot-desktop', distro: 'debian' },
);
