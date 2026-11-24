import { IMAGES } from '../../../integrations/sandbox-tools.js';
import { linuxserverVersions, selkiesDesktopEnv, openboxResetFiles } from './shared.js';

export default {
  kind: 'gui',
  category: 'CAD design',
  image: IMAGES.freecad,
  versions: linuxserverVersions('FreeCAD', 'docker-freecad'),
  label: 'FreeCAD',
  title: 'FreeCAD',
  summary: 'CAD software',
  about:
    'FreeCAD is a free and open-source parametric 3D CAD modeler for designing real-world objects and mechanical parts, with tools for architecture and finite element analysis.',
  description:
    'FreeCAD is a general-purpose parametric 3D computer-aided design (CAD) modeler and a building information modeling (BIM) software application with finite element method (FEM) support.',
  env: { ...selkiesDesktopEnv(), RESTART_APP: 'true' },
  resetFiles: openboxResetFiles(),
};
