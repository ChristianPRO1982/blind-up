const assert = require('node:assert/strict');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { readFolder, saveFolder, selectAndSaveFolder } = require('../src/folder-state.cjs');

async function testDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'blind-up-state-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('reads an empty state and keeps a chosen path through a fresh read', async (t) => {
  const directory = await testDirectory(t);
  const state = join(directory, 'profile', 'prototype-state.json');
  const folder = join(directory, 'Bibliothèque échantillon');

  assert.equal(await readFolder(state), null);
  const selection = await selectAndSaveFolder(
    async () => ({ canceled: false, filePaths: [folder] }), state,
  );

  assert.deepEqual(selection, { canceled: false, folder });
  assert.equal(await readFolder(state), folder);
  const nextFolder = join(directory, 'Autre dossier');
  await saveFolder(state, nextFolder);
  assert.equal(await readFolder(state), nextFolder);
});

test('canceling or submitting an invalid path keeps the previous selection', async (t) => {
  const directory = await testDirectory(t);
  const state = join(directory, 'prototype-state.json');
  const previous = join(directory, 'Musique');
  await saveFolder(state, previous);
  assert.deepEqual(await selectAndSaveFolder(async () => ({ canceled: true, filePaths: [] }), state),
    { canceled: true });
  await assert.rejects(saveFolder(state, '../autre-dossier'), TypeError);
  assert.equal(await readFolder(state), previous);
});

test('a new folder can replace a corrupt state file', async (t) => {
  const directory = await testDirectory(t);
  const state = join(directory, 'prototype-state.json');
  await writeFile(state, 'incomplete');
  await assert.rejects(readFolder(state), SyntaxError);
  await saveFolder(state, directory);
  assert.equal(await readFolder(state), directory);
});
