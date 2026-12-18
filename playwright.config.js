import { defineConfig, devices } from '@playwright/test';

const pantallas = [
  [1440, 900],
  [1024, 768],
  [820, 1180],
  [768, 1024],
  [390, 844],
  [320, 640],
];

export default defineConfig({
  testDir: './tests',
  outputDir: './artifacts/panel-ux/resultados',
  forbidOnly: !!process.env.CI,
  workers: 1,
  reporter: 'list',
  projects: pantallas.map(([width, height]) => ({
    name: 'chromium-' + width,
    use: {
      ...devices['Desktop Chrome'],
      // Conserva las barras de desplazamiento de escritorio para detectar saltos de ancho.
      launchOptions: width >= 1000 ? { ignoreDefaultArgs: ['--hide-scrollbars'] } : {},
      viewport: { width, height },
      hasTouch: width < 1000,
      isMobile: width < 1000,
      reducedMotion: width === 320 ? 'reduce' : 'no-preference',
      locale: 'es-MX',
      screenshot: 'only-on-failure',
    },
  })),
});
