import { IMAGES } from '../../../integrations/sandbox-tools.js';
import { linuxserverVersions, selkiesDesktopEnv, openboxResetFiles } from './shared.js';

export default {
  kind: 'gui',
  category: 'PCB design',
  image: IMAGES.kicad,
  versions: linuxserverVersions('KiCad', 'docker-kicad'),
  label: 'KiCad',
  title: 'KiCad',
  summary: 'PCB design software',
  about:
    'KiCad is a free and open-source electronics design suite for drawing schematics and laying out printed circuit boards, with 3D board previews and Gerber files for manufacturing.',
  description: 'KiCad PCB Design',
  env: { ...selkiesDesktopEnv(), RESTART_APP: 'true' },
  resetFiles: openboxResetFiles(),
};
