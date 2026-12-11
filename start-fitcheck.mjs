import http from 'node:http';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {handleRequest, readerInstalled, VERSION} from './server.mjs';

// After a download or an update the chart reader's packages may be missing: install them once.
if (!readerInstalled()) {
  console.log('Installing the chart reader (first start after an update, about 1 minute)…');
  const windows = process.platform === 'win32';
  spawnSync(windows ? 'npm.cmd' : 'npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], {cwd: fileURLToPath(new URL('.', import.meta.url)), stdio: 'inherit', shell: windows});
  if (!readerInstalled()) console.error('The chart reader could not be installed. Check the internet connection, then run npm.cmd install in this folder. Product links and pasted charts still work.');
}

const port = Number(process.env.PORT) || 3000;
const address = `http://127.0.0.1:${port}`;
function openApp() {
  if (process.argv.includes('--no-open')) return;
  if (process.platform === 'win32') {
    const child = spawn('cmd.exe', ['/d', '/c', 'start', '', address], {windowsHide:true, stdio:'ignore'});
    child.on('error', () => console.log(`Open ${address} in your browser.`));
  }
}
let running = false, runningVersion;
try {
  const response = await fetch(`${address}/api/health`, {signal:AbortSignal.timeout(1500)});
  const health = response.ok ? await response.json() : {};
  running = health.ok === true; runningVersion = health.version;
} catch {}
if (running && runningVersion !== VERSION) {
  // An older Fitcheck window left open would keep serving this page without the new reader.
  console.error(`An older Fitcheck (${runningVersion || 'before 1.1.0'}) is still running at ${address}.\nClose its window, or end "Node.js JavaScript Runtime" in Task Manager, then start Fitcheck again.`);
  process.exitCode = 1;
} else if (running) {
  console.log(`Fitcheck is already running at ${address}`);
  openApp();
} else {
  const server = http.createServer(handleRequest);
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE'
      ? `Port ${port} is used by another app. Close it or choose another PORT.`
      : error.message);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Fitcheck is ready at ${address}\nKeep this window open while using product links. Close it to stop Fitcheck.`);
    openApp();
  });
}
