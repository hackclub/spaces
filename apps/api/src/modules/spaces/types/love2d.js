import { wakatimeCliVersion } from './shared.js';

const CUPID_COMMIT = '95aa4597984c8dd3b0f25277b9ef2f451c00d27d';

export default {
  kind: 'web',
  category: 'Game engines',
  label: 'LÖVE',
  title: 'LÖVE',
  summary: '2D games in Lua',
  about:
    'LÖVE is a free and open-source framework for making 2D games in Lua. This space has Cupid, an editor made for LÖVE: write your game and run it right next to your code, with the LÖVE docs and examples built in. Your projects are saved in the space.',
  description: 'LÖVE 2D',
  hackatime: true,
  versions: [
    {
      name: 'LÖVE',
      current: '12.0 dev',
      note: 'in development, runs in the browser, built into Cupid',
      latestUrl: 'https://github.com/love2d/love/releases',
    },
    {
      name: 'Cupid',
      current: CUPID_COMMIT.slice(0, 7),
      note: 'the editor, updated by copying its build into apps/web/public/love',
      latestUrl: 'https://github.com/mostlime12195/cupid/commits',
    },
    wakatimeCliVersion(),
  ],
};
