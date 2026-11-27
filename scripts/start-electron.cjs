const { spawn } = require('node:child_process');

// An inherited ELECTRON_RUN_AS_NODE makes Electron skip its desktop runtime.
delete process.env.ELECTRON_RUN_AS_NODE;
const electron = spawn(require('electron'), ['.', ...process.argv.slice(2)], { stdio: 'inherit' });

electron.on('error', (error) => console.error(error.message));
electron.on('close', (code) => { process.exitCode = code ?? 1; });
process.on('SIGINT', () => electron.kill('SIGINT'));
process.on('SIGTERM', () => electron.kill('SIGTERM'));
