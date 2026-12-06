import { defineConfig, devices } from '@playwright/test';

const origin = 'http://localhost:4173';
const executablePath = process.env.INTRA_CHROMIUM;

export default defineConfig({
  testDir: './tests',
  workers: 1,
  use: {
    ...devices['Pixel 7'],
    baseURL: origin,
    launchOptions: executablePath ? { executablePath } : {}
  },
  webServer: {
    command: 'node tests/start-server.mjs',
    url: origin + '/login',
    timeout: 20000,
    env: { HOST: 'localhost', PORT: '4173', ORIGIN: origin }
  }
});
