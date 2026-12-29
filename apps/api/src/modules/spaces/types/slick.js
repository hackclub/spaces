import { renderImageFile } from '../images.js';
import {
  SELKIES_IMAGE,
  OPENBOX_MENU,
  selkiesBaseVersion,
  selkiesDesktopEnv,
  openboxResetFiles,
  withDesktopImage,
} from './shared.js';

const image = (name) => new URL(`../../../../../space-runtime/images/slick/${name}`, import.meta.url);

export default withDesktopImage(
  {
    kind: 'gui',
    category: 'Chat',
    image: SELKIES_IMAGE,
    label: 'Slick',
    title: 'Slick',
    summary: 'Slack with themes and plugins',
    versionLabel: 'Always up to date',
    about:
      "Slick is an open-source mod that adds themes and plugins to Slack. This space opens Slack with Slick in a browser that only goes to Slack and its sign-in pages. You'll sign in with your own Slack account. One running Slick space doesn't count towards how many spaces you can run at once.",
    description: 'Slack with Slick',
    vcpus: 4,
    browserLogin: true,
    oneRunsFree: true,
    versions: [
      {
        name: 'Slick',
        note: 'Installed from the Chrome Web Store, updates itself',
        latestUrl: 'https://github.com/3kh0/slick/releases/latest',
      },
      {
        name: 'Chromium',
        note: "Debian's package, installed when the image builds",
        latestUrl: 'https://packages.debian.org/trixie/chromium',
      },
      selkiesBaseVersion(),
    ],
    build: {
      tag: 'spaces-slick:1',
      dockerfile: renderImageFile(image('Dockerfile'), {
        values: { BASE_IMAGE: SELKIES_IMAGE },
        files: { policies: image('policies.json'), run: image('run.sh'), menu: OPENBOX_MENU },
      }),
    },
    env: {
      ...selkiesDesktopEnv(),
      SELKIES_MICROPHONE_ON_START: 'demand',
      NO_WEBCAM: 'true',
    },
    resetFiles: openboxResetFiles(),
  },
  { repository: 'slick-desktop', distro: 'debian', imageOnly: true },
);
