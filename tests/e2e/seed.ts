import type { Page } from '@playwright/test';

/**
 * Makes the app's random choices (deals, AI tie-breaks, shuffles) repeatable in a test.
 * Replaces Math.random in the page before any app code runs, so a given seed always plays the same
 * game. Tests that depend on a particular deal should seed; tests that only check the UI can too.
 */
export async function seedRandom(page: Page, seed: number): Promise<void> {
  await page.addInitScript((s: number) => {
    let a = s >>> 0;
    Math.random = () => {
      // mulberry32
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }, seed);
}
