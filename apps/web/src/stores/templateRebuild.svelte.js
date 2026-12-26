import { rebuildTemplates } from '../lib/api/admin.js';

export const templateRebuild = $state({
  running: '',
  message: '',
  types: null,
});

export async function rebuildTemplate(type = null, title = type) {
  if (templateRebuild.running) return;
  templateRebuild.running = type ?? 'all';
  templateRebuild.message = '';
  try {
    let data;
    let ok = true;
    try {
      data = await rebuildTemplates(type);
    } catch (err) {
      if (err.network) throw err;
      data = err.data;
      ok = false;
    }
    if (data.data?.types) templateRebuild.types = data.data.types;
    const failed = (data.data?.results || []).filter((result) => !result.ok);
    templateRebuild.message =
      ok && !failed.length
        ? type
          ? `${title} templates rebuilt in every region.`
          : 'All templates rebuilt.'
        : failed.length
          ? `Couldn't rebuild ${failed.map((result) => (result.region ? `${result.type} (${result.region})` : result.type)).join(', ')}: ${failed[0].error}`
          : data.message || 'Failed to rebuild';
  } catch {
    templateRebuild.message = 'Failed to rebuild';
  } finally {
    templateRebuild.running = '';
  }
}
