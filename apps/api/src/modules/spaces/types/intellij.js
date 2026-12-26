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

const IDEA_VERSION = '2026.3.2';
const IDEA_SHA256 = 'e30fbeb02124debc3018b68ab1b272943e8ccbd48e5ac466d0bfefca190717b5';
const WAKATIME_PLUGIN_VERSION = '16.1.2';
const WAKATIME_PLUGIN_URL = 'https://plugins.jetbrains.com/files/7425/1037063/WakaTime.jar';
const WAKATIME_PLUGIN_SHA256 = '2a71d1bc552db07e2f24317e6214a83fb629579d89aa87b60223303910e23ce4';

const image = (name) => new URL(`../../../../../space-runtime/images/intellij/${name}`, import.meta.url);

export default withDesktopImage(
  {
    kind: 'gui',
    beta: true,
    category: 'Code',
    image: SELKIES_IMAGE,
    label: 'IntelliJ IDEA',
    title: 'IntelliJ IDEA',
    summary: 'Java and Kotlin editor',
    about:
      "IntelliJ IDEA is JetBrains' code editor for Java and Kotlin. This space has its open-source build, with a JDK and Maven ready to use and no account needed.",
    description: 'IntelliJ IDEA for Java and Kotlin',
    vcpus: 4,
    hackatime: true,
    github: true,
    versions: [
      {
        name: 'IntelliJ IDEA',
        current: IDEA_VERSION,
        latestUrl: 'https://github.com/JetBrains/intellij-community/releases',
      },
      {
        name: 'OpenJDK and Maven',
        current: 'OpenJDK 25',
        note: "Debian's packages, installed when the image builds",
        latestUrl: 'https://packages.debian.org/trixie/openjdk-25-jdk',
      },
      {
        name: 'WakaTime plugin',
        current: WAKATIME_PLUGIN_VERSION,
        latestUrl: 'https://plugins.jetbrains.com/plugin/7425-wakatime/versions',
      },
      wakatimeCliVersion(),
      selkiesBaseVersion(),
    ],
    build: {
      tag: `spaces-intellij:${IDEA_VERSION}-2`,
      dockerfile: renderImageFile(image('Dockerfile'), {
        values: {
          BASE_IMAGE: SELKIES_IMAGE,
          IDEA_VERSION,
          IDEA_SHA256,
          WAKATIME_PLUGIN_URL,
          WAKATIME_PLUGIN_SHA256,
          WAKATIME_CLI_VERSION,
          WAKATIME_CLI_SHA256,
        },
        files: { run: image('run.sh'), wakatimeCli: image('wakatime-cli.sh'), menu: OPENBOX_MENU },
      }),
    },
    env: selkiesDesktopEnv(),
    resetFiles: openboxResetFiles(),
  },
  { repository: 'intellij-desktop', distro: 'debian', imageOnly: true },
);
