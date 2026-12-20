import { renderImageFile } from '../images.js';
import { IMAGES } from '../../../integrations/sandbox-tools.js';
import {
  WAKATIME_CLI_VERSION,
  WAKATIME_CLI_SHA256,
  linuxserverVersions,
  wakatimeCliVersion,
  selkiesDesktopEnv,
  openboxResetFiles,
  withDesktopImage,
  labwcResetFiles,
} from './shared.js';

const BLENDER_HACKATIME_VERSION = '0.1.0';
const BLENDER_HACKATIME_SHA256 = '4eb975a9c83e6a141c8e81f5b4a449c3153b525fe37b0a40f117a3219a64afeb';

export default withDesktopImage(
  {
    kind: 'gui',
    category: 'CAD design',
    image: IMAGES.blender,
    label: 'Blender',
    title: 'Blender',
    summary: '3D modeling and animation',
    about:
      'Blender is a free and open-source 3D creation suite for modeling, sculpting, animation, rendering and video editing.',
    description: 'Blender 3D',
    vcpus: 4,
    hackatime: true,
    versions: [
      ...linuxserverVersions('Blender', 'docker-blender'),
      {
        name: 'Blender Hackatime',
        current: BLENDER_HACKATIME_VERSION,
        latestUrl: 'https://github.com/wally-hc/blender-hackatime/releases/latest',
      },
      wakatimeCliVersion(),
    ],
    build: {
      tag: `spaces-blender-hackatime:${BLENDER_HACKATIME_VERSION}-6`,
      dockerfile: renderImageFile(new URL('../../../../../space-runtime/images/blender/Dockerfile', import.meta.url), {
        values: {
          BASE_IMAGE: IMAGES.blender,
          WAKATIME_CLI_VERSION,
          WAKATIME_CLI_SHA256,
          BLENDER_HACKATIME_VERSION,
          BLENDER_HACKATIME_SHA256,
        },
        files: {
          install: new URL('../../../../../space-runtime/images/blender/hackatime-install.sh', import.meta.url),
        },
      }),
    },
    env: { ...selkiesDesktopEnv(), RESTART_APP: 'true' },
    resetFiles: [...openboxResetFiles(), ...labwcResetFiles()],
  },
  { repository: 'blender-desktop', distro: 'debian' },
);
