/* Зошит — настільний застосунок: локальні файли через app://, без браузера */
const { app, BrowserWindow, Menu, protocol, net, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const SCHEME = 'app';
const HOST = 'zoshyt';
const WEB = path.join(__dirname, 'web');

protocol.registerSchemesAsPrivileged([{
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}]);

app.setAppUserModelId('dev.illia.zoshyt');

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 880,
    minWidth: 380,
    minHeight: 480,
    backgroundColor: '#efece5',
    title: 'Зошит',
    show: false,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true }
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', function () { win.show(); });
  win.loadURL(SCHEME + '://' + HOST + '/index.html');
  win.webContents.setWindowOpenHandler(function (info) {
    if (/^https?:/i.test(info.url)) shell.openExternal(info.url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', function (e, url) {
    if (url.indexOf(SCHEME + '://') !== 0) e.preventDefault();
  });
  win.on('closed', function () { win = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', function () {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(function () {
    Menu.setApplicationMenu(null);
    protocol.handle(SCHEME, function (req) {
      var u = new URL(req.url);
      var rel = decodeURIComponent(u.pathname || '/');
      if (rel === '/' || rel === '') rel = '/index.html';
      var file = path.join(WEB, path.normalize(rel).replace(/^[\\/]+/, ''));
      if (file.indexOf(WEB + path.sep) !== 0) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    });
    createWindow();
    app.on('activate', function () {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
  });
}
