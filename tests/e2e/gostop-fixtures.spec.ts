import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { seedRandom } from './seed';

/*
 * Go-Stop situations that are hard to reach by playing: they start from saved rounds
 * (tests/e2e/fixtures), so the test is quick and always the same.
 */

const fixture = (name: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'));

/** Put a saved Go-Stop round into the app's storage and resume it from the lobby. */
async function resumeGostop(page: Page, name: string) {
  await seedRandom(page, 1);
  await page.goto('/');
  await page.evaluate((session) => {
    const key = 'board_masters_v1';
    const raw = JSON.parse(localStorage.getItem(key) || '{}');
    raw.version = raw.version ?? 1;
    raw.activeSessions = { ...(raw.activeSessions || {}), gostop: session };
    localStorage.setItem(key, JSON.stringify(raw));
  }, fixture(name));
  await page.reload({ waitUntil: 'load' });
  await page.getByRole('button', { name: /고스톱 (이어하기|시작)/ }).click();
}

test.describe('고/스톱 선택창', () => {
  test('끌어서 옮기고, 더블클릭하면 원래 자리로 돌아온다', async ({ page }) => {
    await resumeGostop(page, 'gostop-decide.json');
    const stop = page.getByRole('button', { name: /^스톱/ });
    await expect(stop).toBeVisible({ timeout: 10_000 });

    const box = page.getByRole('dialog', { name: '선택' });
    await page.waitForTimeout(500); // let the entrance animation finish before measuring
    const before = await box.boundingBox();
    const grip = await page.getByText('끌어서 옮기기').boundingBox();
    expect(before && grip).toBeTruthy();

    await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip!.x + grip!.width / 2 - 260, grip!.y + grip!.height / 2 - 220, { steps: 10 });
    await page.mouse.up();
    const moved = await box.boundingBox();
    expect(Math.abs(moved!.x - before!.x) + Math.abs(moved!.y - before!.y)).toBeGreaterThan(100);
    // the buttons still work after moving
    await expect(stop).toBeVisible();

    await page.getByText('끌어서 옮기기').dblclick();
    const reset = await box.boundingBox();
    expect(Math.abs(reset!.x - before!.x)).toBeLessThan(2);
    expect(Math.abs(reset!.y - before!.y)).toBeLessThan(2);
  });
});

test.describe('9월 국진', () => {
  test('내 차례에 국진을 피로 고르면 선택이 표시되고, 상대가 뺏을 수 있게 된다', async ({ page }) => {
    await resumeGostop(page, 'gostop-gukjin.json');
    const pi = page.getByRole('button', { name: /국진 · 피/ });
    await expect(pi).toBeVisible({ timeout: 10_000 });
    await pi.click();
    await expect(page.getByRole('button', { name: /국진 · 피 ✓/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /국진 · 멍$/ })).toBeVisible();
  });
});
