import { renderImageFile } from '../images.js';
import { IMAGES } from '../../../integrations/sandbox-tools.js';
import {
  WAKATIME_CLI_VERSION,
  WAKATIME_CLI_SHA256,
  linuxserverVersions,
  wakatimeCliVersion,
  selkiesDesktopEnv,
  openboxResetFiles,
} from './shared.js';

const KICAD_HACKATIME_VERSION = '0.1.0';
const image = (name) => new URL(`../../../../../space-runtime/images/kicad/${name}`, import.meta.url);

const DOCKERFILE = renderImageFile(image('Dockerfile'), {
  values: {
    BASE_IMAGE: IMAGES.kicad,
    WAKATIME_CLI_VERSION,
    WAKATIME_CLI_SHA256,
  },
  files: {
    tracker: image('kicad_hackatime.py'),
    service: image('hackatime-service.sh'),
    locks: image('clear-locks.sh'),
  },
});

export default {
  kind: 'gui',
  category: 'PCB design',
  image: IMAGES.kicad,
  vcpus: 4,
  versions: [
    ...linuxserverVersions('KiCad', 'docker-kicad'),
    {
      name: 'KiCad Hackatime',
      current: KICAD_HACKATIME_VERSION,
      note: 'built into the image',
      latestUrl: 'https://github.com/hackclub/spaces/blob/main/apps/space-runtime/images/kicad/kicad_hackatime.py',
    },
    wakatimeCliVersion(),
  ],
  label: 'KiCad',
  title: 'KiCad',
  summary: 'PCB design software',
  about:
    'KiCad is a free and open-source electronics design suite for drawing schematics and laying out printed circuit boards, with 3D board previews and Gerber files for manufacturing.',
  description: 'KiCad PCB Design',
  hackatime: true,
  build: {
    tag: `spaces-kicad-hackatime:${KICAD_HACKATIME_VERSION}-3`,
    dockerfile: DOCKERFILE,
  },
  prebuiltImage: `kicad-desktop:${KICAD_HACKATIME_VERSION}-3`,
  desktopImage: {
    repository: 'kicad-desktop',
    dockerfile: `${DOCKERFILE}\nRUN apk add --no-cache nodejs && printf 'Defaults always_set_home\\nDefaults !env_reset\\nDefaults !fqdn\\n' > /etc/sudoers.d/vercel-sandbox && chmod 440 /etc/sudoers.d/vercel-sandbox\n`,
  },
  env: { ...selkiesDesktopEnv(), RESTART_APP: 'true' },
  resetFiles: openboxResetFiles(),
};
