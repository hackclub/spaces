import { renderImageFile } from '../images.js';
import {
  SELKIES_IMAGE,
  OPENBOX_MENU,
  selkiesBaseVersion,
  selkiesDesktopEnv,
  openboxResetFiles,
  withDesktopImage,
} from './shared.js';

export default withDesktopImage(
  {
    kind: 'gui',
    category: 'CAD design',
    image: SELKIES_IMAGE,
    label: 'Onshape',
    title: 'Onshape',
    summary: 'CAD in the browser',
    versionLabel: 'Always up to date',
    about:
      "Onshape is a browser-based parametric 3D CAD tool for designing parts and assemblies, free for students and hobbyists. This space opens Onshape in a browser that only goes to Onshape and its sign-in pages. You'll need your own Onshape account.",
    description: 'Onshape CAD',
    vcpus: 4,
    versions: [
      {
        name: 'Chromium',
        note: "Debian's package, installed when its template builds",
        latestUrl: 'https://packages.debian.org/trixie/chromium',
      },
      selkiesBaseVersion(),
    ],
    build: {
      tag: 'spaces-onshape:2',
      dockerfile: renderImageFile(new URL('../../../../../space-runtime/images/onshape/Dockerfile', import.meta.url), {
        values: { BASE_IMAGE: SELKIES_IMAGE },
        files: {
          policies: new URL('../../../../../space-runtime/images/onshape/policies.json', import.meta.url),
          run: new URL('../../../../../space-runtime/images/onshape/run.sh', import.meta.url),
          menu: OPENBOX_MENU,
        },
      }),
    },
    env: selkiesDesktopEnv(),
    resetFiles: openboxResetFiles(),
  },
  { repository: 'onshape-desktop', distro: 'debian' },
);
