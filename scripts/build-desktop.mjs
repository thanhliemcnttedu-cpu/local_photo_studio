import fs from 'fs';
import path from 'path';
import { execFileSync, execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const stageDir = path.join(rootDir, '.desktop-stage');
const releaseDir = path.join(rootDir, 'release');
const unpackedDir = path.join(releaseDir, 'win-unpacked');

// Đọc thông tin phiên bản và cấu hình từ package.json gốc
const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8'));
const productName = rootPkg.productName || 'Local Photo Studio Pro';
const version = rootPkg.version || '1.0.0';
const mode = process.argv[2] || 'build'; // 'build' | 'dir'

// Bước 1: Build giao diện web tĩnh bằng Vite
console.log('1/5 • Đang build giao diện web tĩnh (Vite)...');
execSync('npm.cmd run build', { cwd: rootDir, stdio: 'inherit' });

// Bước 2: Chuẩn bị staging và thư mục resources/app (không dùng asar để tránh lỗi khóa file, DEP0180 và giảm cảnh báo nhầm)
console.log('2/5 • Đang chuẩn bị gói tài nguyên ứng dụng...');
fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });
fs.cpSync(path.join(rootDir, 'build'), path.join(stageDir, 'build'), { recursive: true });

// Bước 3: Lắp ráp release/win-unpacked từ Electron binary đã tải sẵn
console.log('3/5 • Đang lắp ráp ứng dụng Windows 64-bit (win-unpacked)...');
const electronDist = path.join(rootDir, 'node_modules', 'electron', 'dist');
if (!fs.existsSync(path.join(electronDist, 'electron.exe'))) {
  throw new Error(
    'Không tìm thấy node_modules/electron/dist/electron.exe. Hãy chạy: node node_modules/electron/install.js'
  );
}

fs.rmSync(unpackedDir, { recursive: true, force: true });
fs.mkdirSync(unpackedDir, { recursive: true });
fs.cpSync(electronDist, unpackedDir, { recursive: true });

// Xóa default_app.asar mặc định và copy thẳng ứng dụng vào resources/app
const resourcesDir = path.join(unpackedDir, 'resources');
const defaultAppAsar = path.join(resourcesDir, 'default_app.asar');
if (fs.existsSync(defaultAppAsar)) {
  fs.rmSync(defaultAppAsar, { force: true });
}

const appDir = path.join(resourcesDir, 'app');
fs.mkdirSync(appDir, { recursive: true });

const distSrc = path.join(rootDir, 'dist');
fs.cpSync(distSrc, path.join(appDir, 'dist'), {
  recursive: true,
  filter: (src) => {
    const normalized = src.replace(/\\/g, '/');
    return (
      !normalized.includes('/dist/assets/aistudio') &&
      !normalized.includes('/dist/src/assets/images')
    );
  },
});
fs.cpSync(path.join(rootDir, 'electron'), path.join(appDir, 'electron'), { recursive: true });

// Copy icon.ico vào resources/ và resources/app/build/ để cửa sổ Windows luôn có icon sắc nét
const iconIco = path.join(rootDir, 'build', 'icon.ico');
if (fs.existsSync(iconIco)) {
  fs.copyFileSync(iconIco, path.join(resourcesDir, 'icon.ico'));
  fs.mkdirSync(path.join(appDir, 'build'), { recursive: true });
  fs.copyFileSync(iconIco, path.join(appDir, 'build', 'icon.ico'));
}

// package.json runtime tối giản
const appRuntimePkg = {
  name: rootPkg.name || 'local-photo-studio-pro',
  productName,
  version,
  description: rootPkg.description || '',
  author: rootPkg.author || productName,
  main: 'electron/main.cjs',
};
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify(appRuntimePkg, null, 2), 'utf-8');

// Đổi tên electron.exe thành Local Photo Studio Pro.exe
const exeSrc = path.join(unpackedDir, 'electron.exe');
const exeDst = path.join(unpackedDir, `${productName}.exe`);
fs.renameSync(exeSrc, exeDst);

// Gắn icon và thông tin phiên bản Windows cho file .exe chính bằng rcedit.exe
const rceditExe = path.join(rootDir, 'node_modules', 'electron-winstaller', 'vendor', 'rcedit.exe');
if (fs.existsSync(rceditExe) && fs.existsSync(iconIco)) {
  execFileSync(
    rceditExe,
    [
      exeDst,
      '--set-icon',
      iconIco,
      '--set-version-string',
      'ProductName',
      productName,
      '--set-version-string',
      'FileDescription',
      productName,
      '--set-version-string',
      'CompanyName',
      rootPkg.author || productName,
      '--set-version-string',
      'LegalCopyright',
      rootPkg.build?.copyright || `Copyright © 2026 ${productName}`,
      '--set-file-version',
      version,
      '--set-product-version',
      version,
    ],
    { stdio: 'inherit' }
  );
  console.log('   Đã gắn biểu tượng và thông tin phiên bản vào file .exe chính.');
}

if (mode === 'dir') {
  fs.rmSync(stageDir, { recursive: true, force: true });
  console.log(`\nHoàn tất bản unpacked tại: ${unpackedDir}`);
  process.exit(0);
}

// Bước 4: Dùng electron-builder với --prepackaged để tạo Setup NSIS và Portable
console.log('4/5 • Đang đóng gói bộ cài đặt NSIS & Portable 64-bit...');
const pkgElectronInstalled = path.join(rootDir, 'node_modules', 'electron', 'package.json');
const resolvedElectronVersion = fs.existsSync(pkgElectronInstalled)
  ? JSON.parse(fs.readFileSync(pkgElectronInstalled, 'utf-8')).version
  : '35.7.5';

const stagePkg = {
  ...appRuntimePkg,
  dependencies: {},
  build: {
    ...(rootPkg.build || {}),
    electronVersion: resolvedElectronVersion,
    directories: {
      output: releaseDir,
      buildResources: 'build',
    },
    npmRebuild: false,
    buildDependenciesFromSource: false,
    asar: false,
  },
};
fs.writeFileSync(path.join(stageDir, 'package.json'), JSON.stringify(stagePkg, null, 2), 'utf-8');

const builderBin = path.join(rootDir, 'node_modules', '.bin', 'electron-builder.cmd');
const cmd = `"${builderBin}" --projectDir "${stageDir}" --prepackaged "${unpackedDir}" --win nsis portable --x64`;

try {
  execSync(cmd, { cwd: rootDir, stdio: 'inherit' });
} finally {
  console.log('5/5 • Đang dọn thư mục staging tạm...');
  fs.rmSync(stageDir, { recursive: true, force: true });
}

console.log('\nHoàn tất! Các file cài đặt 64-bit đã sẵn sàng trong thư mục release\\.');
