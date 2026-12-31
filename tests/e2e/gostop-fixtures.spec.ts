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

test.describe('9월 구 멍(국진)', () => {
  test('내 차례에 세련된 선택창에서 피(쌍피) 또는 멍(열끗)을 확정하면 배지가 표시되고 다시 변경할 수 없다', async ({ page }) => {
    await resumeGostop(page, 'gostop-gukjin.json');
    const piBtn = page.getByRole('button', { name: '구 멍 피(쌍피)로 선택' });
    const meongBtn = page.getByRole('button', { name: '구 멍 멍(열끗)으로 선택' });
    await expect(piBtn).toBeVisible({ timeout: 10_000 });
    await expect(meongBtn).toBeVisible();

    // 보류를 누르면 창이 닫히고, 트레이의 '구 멍 선택' 버튼으로 다시 열 수 있다
    await page.getByRole('button', { name: '보류' }).click();
    await expect(piBtn).toBeHidden();
    const reopen = page.getByRole('button', { name: '구 멍 선택' });
    await expect(reopen).toBeVisible();
    await reopen.click();
    await expect(piBtn).toBeVisible();

    // 피(쌍피)로 확정하면 해당 판에서는 선택창이 사라지고 다시 변경할 수 없다
    await piBtn.click();
    await expect(piBtn).toBeHidden();
    await expect(meongBtn).toBeHidden();
    await expect(reopen).toBeHidden();
    // the badge is a span; the card art also contains the word, so match the badge only
    await expect(page.getByLabel('내가 딴 패').locator('span').filter({ hasText: '쌍피' }).first()).toBeVisible();
  });
});
