const { randomUUID } = require('node:crypto');
const { mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const { dirname, isAbsolute } = require('node:path');

async function readFolder(stateFile) {
  let payload;
  try {
    payload = await readFile(stateFile, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }

  const state = JSON.parse(payload);
  if (!state || typeof state.folder !== 'string' || !isAbsolute(state.folder)) {
    throw new Error('Invalid folder state');
  }
  return state.folder;
}

async function saveFolder(stateFile, folder) {
  if (typeof folder !== 'string' || !isAbsolute(folder)) {
    throw new TypeError('An absolute folder path is required');
  }

  await mkdir(dirname(stateFile), { recursive: true });
  const temporary = `${stateFile}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify({ folder })}\n`, {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    });
    await rename(temporary, stateFile);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function selectAndSaveFolder(openFolder, stateFile) {
  const { canceled, filePaths } = await openFolder();
  if (canceled) return { canceled: true };

  const [folder] = filePaths;
  await saveFolder(stateFile, folder);
  return { canceled: false, folder };
}

module.exports = { readFolder, saveFolder, selectAndSaveFolder };
