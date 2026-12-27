export const SPACE_TYPE_LOGOS = {
  'code-server': { label: 'VS Code', src: '/space-logos/code-server.svg' },
  blender: { label: 'Blender', src: '/space-logos/blender.svg' },
  kicad: { label: 'KiCad', src: '/space-logos/kicad.svg' },
  freecad: { label: 'FreeCAD', src: '/space-logos/freecad.svg' },
  onshape: { label: 'Onshape', src: '/space-logos/onshape.png' },
  godot: { label: 'Godot', src: '/space-logos/godot.svg' },
  love2d: { label: 'LÖVE', src: '/space-logos/love2d.png' },
  renpy: { label: "Ren'Py", src: '/space-logos/renpy.png' },
  intellij: { label: 'IntelliJ IDEA', src: '/space-logos/intellij.svg' },
  slick: { label: 'Slick', src: '/space-logos/slick.svg' },
};

export const logoFor = (type) => SPACE_TYPE_LOGOS[type] || null;
