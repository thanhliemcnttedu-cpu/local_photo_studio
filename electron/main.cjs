const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, shell } = require('electron');
const fs = require('fs');
const path = require('path');

// Đăng ký giao thức app:// nội bộ như một origin bảo mật chuẩn
// giúp giữ nguyên IndexedDB, localStorage, Web Worker và đường dẫn /src/assets/...
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const APP_ORIGIN = 'app://studio';
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

// Bảng ánh xạ MIME type đầy đủ để Web Worker ES module và ảnh tải chuẩn xác
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

let mainWindow = null;

// Tìm file icon hợp lệ ở cả chế độ dev lẫn sau khi đóng gói
function resolveIconPath() {
  const candidates = [
    path.resolve(__dirname, '..', 'build', 'icon.ico'),
    path.resolve(process.resourcesPath || '', 'icon.ico'),
    path.resolve(process.resourcesPath || '', 'app', 'build', 'icon.ico'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

// Làm sạch tên thư mục/tệp tránh ký tự không hợp lệ trên Windows và path traversal
function sanitizeSegment(name) {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .trim();
  return cleaned || 'Export';
}

// Phục vụ tệp tĩnh từ dist/ qua giao thức app://studio/
function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url);
      let reqPath = decodeURIComponent(url.pathname || '/');
      if (reqPath === '/' || reqPath === '') {
        reqPath = '/index.html';
      }

      // Chuẩn hóa và chặn truy cập ra ngoài thư mục dist/
      const normalized = path.normalize(reqPath).replace(/^([/\\])+/, '');
      let filePath = path.resolve(DIST_DIR, normalized);

      if (!filePath.startsWith(DIST_DIR + path.sep) && filePath !== DIST_DIR) {
        return new Response('Forbidden', { status: 403 });
      }

      // Kiểm tra tệp tồn tại không dùng statSync trên asar
      let exists = false;
      try {
        const st = await fs.promises.stat(filePath);
        exists = st.isFile();
      } catch {
        exists = false;
      }

      if (!exists) {
        if (!path.extname(reqPath)) {
          filePath = path.join(DIST_DIR, 'index.html');
        } else {
          return new Response('Not Found', { status: 404 });
        }
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const data = await fs.promises.readFile(filePath);

      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
        },
      });
    } catch (err) {
      return new Response(`Internal Error: ${err && err.message ? err.message : 'unknown'}`, {
        status: 500,
      });
    }
  });
}

// Đăng ký cầu nối IPC cho hộp thoại chọn thư mục và ghi ảnh trực tiếp lên ổ cứng
function registerIpcHandlers() {
  ipcMain.handle('desktop:pick-directory', async () => {
    const res = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Chọn thư mục xuất ảnh',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { status: 'cancelled', path: null, name: null };
    }
    const dirPath = res.filePaths[0];
    return {
      status: 'ok',
      path: dirPath,
      name: path.basename(dirPath) || dirPath,
    };
  });

  ipcMain.handle('desktop:write-file', async (_event, payload) => {
    const { rootPath, subfolderSegments, filename, bytes } = payload || {};
    if (!rootPath || typeof rootPath !== 'string' || !path.isAbsolute(rootPath)) {
      throw new Error('Đường dẫn thư mục xuất không hợp lệ.');
    }

    const baseRoot = path.resolve(rootPath);
    let targetDir = baseRoot;
    if (Array.isArray(subfolderSegments)) {
      for (const seg of subfolderSegments) {
        const cleanSeg = String(seg || '').trim();
        if (!cleanSeg) continue;
        targetDir = path.join(targetDir, sanitizeSegment(cleanSeg));
      }
    }

    // Đảm bảo tệp đích luôn nằm bên trong thư mục người dùng đã chọn
    const resolvedDir = path.resolve(targetDir);
    if (resolvedDir !== baseRoot && !resolvedDir.startsWith(baseRoot + path.sep)) {
      throw new Error('Thư mục đích nằm ngoài phạm vi đã chọn.');
    }

    await fs.promises.mkdir(resolvedDir, { recursive: true });
    const safeName = sanitizeSegment(filename || 'export.jpg');
    const outPath = path.join(resolvedDir, safeName);
    const buffer = Buffer.isBuffer(bytes)
      ? bytes
      : bytes instanceof Uint8Array
        ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : Buffer.from(bytes);

    await fs.promises.writeFile(outPath, buffer);
    return { ok: true, filePath: outPath };
  });

  ipcMain.handle('desktop:open-path', async (_event, targetPath) => {
    if (targetPath && typeof targetPath === 'string' && fs.existsSync(targetPath)) {
      await shell.openPath(targetPath);
      return { ok: true };
    }
    return { ok: false };
  });
}

function showWindowOnce() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) {
    mainWindow.maximize();
    mainWindow.show();
    mainWindow.focus();
  }
}

function createMainWindow() {
  const iconPath = resolveIconPath();

  const windowOptions = {
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'Local Photo Studio Pro',
    backgroundColor: '#0f1012',
    autoHideMenuBar: true,
    // Thanh tiêu đề tối hiện đại hòa quyện với TopMenuBar trên Windows 10/11
    titleBarStyle: process.platform === 'win32' ? 'hidden' : 'default',
    titleBarOverlay:
      process.platform === 'win32'
        ? {
            color: '#17191c',
            symbolColor: '#b4bcc8',
            height: 44,
          }
        : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  };

  // Chỉ truyền thuộc tính icon khi tệp tồn tại thực tế để tránh cảnh báo NativeImage
  if (iconPath) {
    windowOptions.icon = iconPath;
  }

  mainWindow = new BrowserWindow(windowOptions);

  // Ẩn thanh menu mặc định của Electron để giữ giao diện studio tối giản
  Menu.setApplicationMenu(null);

  // Mở các liên kết ngoài (http/https) bằng trình duyệt mặc định thay vì trong app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(APP_ORIGIN)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url);
      }
    }
  });

  // Hiện cửa sổ khi sẵn sàng hoặc fallback sau 1.2s để không bao giờ bị ẩn dưới nền
  mainWindow.once('ready-to-show', showWindowOnce);
  mainWindow.webContents.once('did-finish-load', showWindowOnce);
  const fallbackTimer = setTimeout(showWindowOnce, 1200);

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    showWindowOnce();
    dialog.showErrorBox(
      'Lỗi tải giao diện',
      `Không thể tải Local Photo Studio Pro (${errorCode}): ${errorDescription}\nURL: ${validatedURL}\nDIST: ${DIST_DIR}`
    );
  });

  mainWindow.on('closed', () => {
    clearTimeout(fallbackTimer);
    mainWindow = null;
  });

  mainWindow.loadURL(`${APP_ORIGIN}/index.html`);
}

// Báo lỗi rõ ràng nếu xảy ra ngoại lệ ngoài ý muốn khi khởi động
process.on('uncaughtException', (err) => {
  try {
    dialog.showErrorBox('Lỗi khởi động Local Photo Studio Pro', err?.stack || String(err));
  } catch {
    // ignore
  }
});

// Khóa một phiên bản duy nhất (mở lại sẽ đưa cửa sổ hiện có lên trước)
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('vn.localphotostudio.pro');
    registerAppProtocol();
    registerIpcHandlers();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
