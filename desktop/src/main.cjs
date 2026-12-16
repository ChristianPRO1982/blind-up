const { app, BrowserWindow, dialog, ipcMain, protocol, session } = require('electron');
const { mkdirSync } = require('node:fs');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { readFolder, selectAndSaveFolder } = require('./folder-state.cjs');
const { handleSquirrelEvent } = require('./squirrel.cjs');

const pageUrl = 'app://blindup/index.html';
const icon = join(__dirname, '../assets/blind-up.png');
const resources = new Map([
  ['/index.html', [join(__dirname, 'index.html'), 'text/html; charset=utf-8']],
  ['/styles.css', [join(__dirname, 'styles.css'), 'text/css; charset=utf-8']],
  ['/renderer.js', [join(__dirname, 'renderer.js'), 'text/javascript; charset=utf-8']],
  ['/blind-up.png', [icon, 'image/png']],
]);

let window;
let folderSelection;

function registerProtocol() {
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    const resource = resources.get(url.pathname);
    if (request.method !== 'GET' || url.host !== 'blindup' || !resource) {
      return new Response(null, { status: 404 });
    }

    const [file, contentType] = resource;
    return new Response(await readFile(file), {
      headers: {
        'Content-Type': contentType,
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}

function registerHandler(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (event.sender !== window?.webContents || !event.senderFrame ||
        event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== pageUrl ||
        args.length !== 0) {
      return { ok: false, error: 'Cette opération est indisponible.' };
    }
    return handler();
  });
}

function registerIpc() {
  const stateFile = join(app.getPath('userData'), 'prototype-state.json');

  registerHandler('prototype:read-state', async () => {
    try {
      return { ok: true, value: { version: app.getVersion(), folder: await readFolder(stateFile) } };
    } catch {
      return {
        ok: false,
        version: app.getVersion(),
        error: 'Le dossier sauvegardé ne peut pas être relu. Vous pouvez en choisir un autre.',
      };
    }
  });

  registerHandler('prototype:choose-folder', async () => {
    if (!folderSelection) {
      folderSelection = selectAndSaveFolder(
        () => dialog.showOpenDialog(window, { title: 'Choisir un dossier', properties: ['openDirectory'] }),
        stateFile,
      ).finally(() => { folderSelection = null; });
    }
    try {
      return { ok: true, value: await folderSelection };
    } catch {
      return { ok: false, error: 'Le dossier n’a pas pu être enregistré.' };
    }
  });
}

function showWindow() {
  if (window) {
    if (window.isMinimized()) window.restore();
    window.focus();
    return;
  }

  window = new BrowserWindow({
    title: 'BLIND UP',
    width: 680,
    height: 420,
    minWidth: 360,
    minHeight: 360,
    icon,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.on('closed', () => { window = null; });

  window.loadURL(pageUrl).catch(() => {
    dialog.showErrorBox('BLIND UP', 'Impossible d’ouvrir la fenêtre du prototype.');
    app.quit();
  });
}

function start() {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.squirrel.blind_up_desktop.blind-up-desktop');
  } else if (process.platform === 'linux') {
    app.setDesktopName('blind-up-desktop.desktop');
  }
  const userData = join(app.getPath('appData'), 'blind-up-desktop');
  mkdirSync(userData, { recursive: true, mode: 0o700 });
  app.setPath('userData', userData);
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true } },
  ]);

  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  app.on('second-instance', () => { if (app.isReady()) showWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    registerProtocol();
    registerIpc();
    app.on('activate', showWindow);
    showWindow();
  }).catch(() => {
    dialog.showErrorBox('BLIND UP', 'Impossible de démarrer le prototype.');
    app.quit();
  });
}

if (!handleSquirrelEvent(app)) {
  try {
    start();
  } catch {
    app.whenReady().then(() => {
      dialog.showErrorBox('BLIND UP', 'Impossible de préparer le dossier des réglages.');
      app.quit();
    });
  }
}
