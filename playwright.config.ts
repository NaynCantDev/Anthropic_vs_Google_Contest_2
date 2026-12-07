import fs from 'node:fs';
import { chromium, defineConfig } from '@playwright/test';

function resolveBrowserUse(): {
  browserName: 'chromium';
  channel?: 'chrome' | 'msedge';
} {
  try {
    const bundledPath = chromium.executablePath();
    if (bundledPath && fs.existsSync(bundledPath)) {
      return { browserName: 'chromium' };
    }
  } catch {
    // Fall back to system browser check on platforms without bundled Chromium.
  }

  if (process.platform === 'win32') {
    const chromeCandidates = [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ];
    if (chromeCandidates.some((p) => fs.existsSync(p))) {
      return { browserName: 'chromium', channel: 'chrome' };
    }
    const edgeCandidates = [
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ];
    if (edgeCandidates.some((p) => fs.existsSync(p))) {
      return { browserName: 'chromium', channel: 'msedge' };
    }
  }

  return { browserName: 'chromium' };
}

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    ...resolveBrowserUse(),
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command:
      'node ./node_modules/vite/bin/vite.js --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
