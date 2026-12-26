import { renderImageFile } from '../images.js';
import { SELKIES_IMAGE, selkiesBaseVersion } from './shared.js';

export default {
  kind: 'gui',
  beta: true,
  category: 'Desktop',
  image: SELKIES_IMAGE,
  label: 'Linux desktop',
  title: 'Linux desktop',
  summary: 'A Debian desktop with sudo',
  versionLabel: 'Debian 13',
  about:
    'A Debian Linux desktop with an app launcher, a terminal, a file manager and a text editor. You have sudo, so you can install anything else with sudo apt.',
  description: 'Linux Desktop',
  versions: [selkiesBaseVersion()],
  build: {
    tag: 'spaces-linux-desktop:1',
    dockerfile: renderImageFile(
      new URL('../../../../../space-runtime/images/linux-desktop/Dockerfile', import.meta.url),
      {
        values: { BASE_IMAGE: SELKIES_IMAGE },
        files: {
          autostart: new URL('../../../../../space-runtime/images/linux-desktop/autostart', import.meta.url),
        },
      },
    ),
  },
  env: {
    PIXELFLUX_WAYLAND: 'true',
    SELKIES_DESKTOP: 'true',
    FILE_MANAGER_PATH: '/config',
    NO_STEAM: 'true',
    NO_GAMEPAD: 'true',
    NO_WEBCAM: 'true',
  },
  resetFiles: ['.config/labwc/autostart'],
};
