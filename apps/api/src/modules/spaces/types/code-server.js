import { CODE_SERVER } from '../../../integrations/sandbox-tools.js';

export default {
  kind: 'editor',
  prebuiltImage: `code-server:${CODE_SERVER.version}`,
  category: 'Code',
  versions: [
    {
      name: 'code-server',
      current: CODE_SERVER.version,
      note: 'installed when a space is created',
      latestUrl: 'https://github.com/coder/code-server/releases/latest',
    },
    {
      name: 'Sandbox image',
      current: 'vercel/sandbox/universal',
      note: "Vercel's default image",
      latestUrl: 'https://vercel.com/docs/vercel-sandbox',
    },
  ],
  title: 'VS Code',
  summary: 'Web-based code editor',
  about:
    'VS Code in your browser, on its own Linux machine with a terminal, so you can install the languages and tools your project needs. Your files stay there between sessions.',
  description: 'VS Code',
};
