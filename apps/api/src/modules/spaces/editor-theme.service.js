import { findSandbox, setUpEditor } from '../../integrations/vercel-sandbox.js';
import { editorThemeFor } from '../users/editor-themes.js';
import { configFor } from './catalog.js';
import { listRunningSpacesOf } from './spaces.repo.js';
import { logger } from '../../lib/logger.js';

export const applyThemeToRunningSpaces = async (userId, themeKey) => {
  const theme = editorThemeFor(themeKey);
  if (!theme) return;
  const spaces = (await listRunningSpacesOf(userId)).filter(
    (space) => configFor(space.type)?.kind === 'editor' && !space.locked_at,
  );
  await Promise.all(
    spaces.map(async (space) => {
      try {
        const sandbox = await findSandbox(space.sandbox_name);
        if (sandbox?.status === 'running') await setUpEditor(sandbox, { theme });
      } catch (err) {
        logger.error(`Failed to update the editor theme in space ${space.id}`, { err });
      }
    }),
  );
};
