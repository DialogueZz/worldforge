import { app, BrowserWindow, dialog } from 'electron';

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  void import('./main').catch((error: unknown) => {
    console.error(error);
    dialog.showErrorBox('无法启动 WorldForge', '无法打开项目数据。请检查应用目录下的 cache 文件夹是否有读写权限和可用空间。\n\n' + String(error));
    app.exit(1);
  });
}
