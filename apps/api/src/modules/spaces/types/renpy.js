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

const RENPY_VERSION = '8.6.1';
const RENPY_SHA256 = '4d76d88f690ff7d600218dad3941dfddb88e2104e107367a0600a17364335509';
const VSCODIUM_VERSION = '1.143.17232';
const VSCODIUM_SHA256 = '988330df203f4d2dbfb9ee0052a0356a27af7c0a2a7ff606424c531ae4a7b538';

export default withDesktopImage(
  {
    kind: 'gui',
    beta: true,
    category: 'Game engines',
    image: SELKIES_IMAGE,
    label: "Ren'Py",
    title: "Ren'Py",
    summary: 'Visual novel engine',
    about:
      "Ren'Py is a free and open-source engine for making visual novels and story-driven games in its own Python-based scripting language. This space has the Ren'Py launcher and VSCodium with the Ren'Py language extension.",
    description: "Ren'Py Visual Novel Engine",
    vcpus: 4,
    hackatime: true,
    github: true,
    versions: [
      { name: "Ren'Py", current: RENPY_VERSION, latestUrl: 'https://www.renpy.org/latest.html' },
      {
        name: 'VSCodium',
        current: VSCODIUM_VERSION,
        latestUrl: 'https://github.com/VSCodium/vscodium/releases/latest',
      },
      {
        name: 'Hackatime extension',
        current: 'latest from Open VSX',
        note: 'installed when the space starts',
        latestUrl: 'https://open-vsx.org/extension/hackatime/hackatime-time-tracker',
      },
      wakatimeCliVersion(),
      selkiesBaseVersion(),
    ],
    build: {
      tag: `spaces-renpy:${RENPY_VERSION}-8`,
      dockerfile: renderImageFile(new URL('../../../../../space-runtime/images/renpy/Dockerfile', import.meta.url), {
        values: {
          BASE_IMAGE: SELKIES_IMAGE,
          RENPY_VERSION,
          RENPY_SHA256,
          VSCODIUM_VERSION,
          VSCODIUM_SHA256,
          WAKATIME_CLI_VERSION,
          WAKATIME_CLI_SHA256,
        },
        files: {
          run: new URL('../../../../../space-runtime/images/renpy/run.sh', import.meta.url),
          moveUploads: new URL('../../../../../space-runtime/images/renpy/move-uploads.sh', import.meta.url),
          editor: new URL('../../../../../space-runtime/images/renpy/codium.edit.py', import.meta.url),
          launcher: new URL('../../../../../space-runtime/images/renpy/spaces.rpy', import.meta.url),
          menu: OPENBOX_MENU,
        },
      }),
    },
    env: { ...selkiesDesktopEnv(), SDL_VIDEO_X11_XINPUT2: '0' },
    resetFiles: openboxResetFiles(),
  },
  { repository: 'renpy-desktop', distro: 'debian' },
);
