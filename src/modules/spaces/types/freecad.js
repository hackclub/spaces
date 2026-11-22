import { linuxserverVersions } from "./shared.js";

export default {
  kind: "gui",
  category: "CAD design",
  image: "linuxserver/freecad",
  versions: linuxserverVersions("FreeCAD", "docker-freecad"),
  label: "FreeCAD",
  title: "FreeCAD",
  summary: "CAD software",
  about: "FreeCAD is a free and open-source parametric 3D CAD modeler for designing real-world objects and mechanical parts, with tools for architecture and finite element analysis.",
  description: "FreeCAD is a general-purpose parametric 3D computer-aided design (CAD) modeler and a building information modeling (BIM) software application with finite element method (FEM) support."
};
