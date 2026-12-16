const { execFile } = require('node:child_process');
const { basename, resolve } = require('node:path');

function handleSquirrelEvent(app) {
  if (process.platform !== 'win32') return false;

  switch (process.argv[1]) {
    case '--squirrel-install':
    case '--squirrel-updated':
      updateShortcut(app, '--createShortcut');
      return true;
    case '--squirrel-uninstall':
      updateShortcut(app, '--removeShortcut');
      return true;
    case '--squirrel-obsolete':
      app.quit();
      return true;
    default:
      return false;
  }
}

function updateShortcut(app, operation) {
  const update = resolve(process.execPath, '..', '..', 'Update.exe');
  execFile(update, [operation, basename(process.execPath)], { windowsHide: true }, (error) => {
    if (error) console.error('Échec de la mise à jour des raccourcis BLIND UP.');
    app.exit(error ? 1 : 0);
  });
}

module.exports = { handleSquirrelEvent };
