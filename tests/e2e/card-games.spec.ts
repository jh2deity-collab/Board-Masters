import { test, expect, type Page } from '@playwright/test';
import { seedRandom } from './seed';

/*
 * Card games: each table starts, the AI plays in the background, and the card that moved
 * last carries the "방금" marker.
 */

const recent = (page: Page) => page.getByText('방금', { exact: true });

test.describe('원카드', () => {
  test('게임이 시작되고 버림 패의 마지막 카드에 "방금" 표시가 붙는다', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await seedRandom(page, 1);
    await page.goto('/');
    await page.getByRole('button', { name: /원카드 (시작|이어하기)/ }).click();
    await expect(recent(page)).toBeVisible({ timeout: 10_000 });
    // let the AI take a few turns in the background
    await page.waitForTimeout(8_000);
    expect(errors).toEqual([]);
  });
});

test.describe('텍사스 홀덤', () => {
  test('플롭이 공개되면 새 보드 카드에 "방금" 표시가 붙는다', async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await seedRandom(page, 1);
    await page.goto('/');
    await page.getByRole('button', { name: /텍사스 홀덤 (시작|이어하기)/ }).click();

    // check or call along until the flop is out; the marker shows on the newest board card
    const deadline = Date.now() + 200_000;
    while (Date.now() < deadline && !(await recent(page).isVisible().catch(() => false))) {
      const next = page.getByRole('button', { name: /^(체크|콜|올인 콜)/ }).first();
      if (await next.isVisible().catch(() => false)) {
        await next.click().catch(() => {});
      } else {
        const again = page.getByRole('button', { name: /다음 핸드/ });
        if (await again.isVisible().catch(() => false)) await again.click().catch(() => {});
      }
      await page.waitForTimeout(700);
    }
    await expect(recent(page)).toBeVisible({ timeout: 5_000 });
    expect(errors).toEqual([]);
  });
});

test.describe('블랙잭', () => {
  test('베팅 후 딜하면 가장 최근에 받은 카드에 "방금" 표시가 붙는다', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await seedRandom(page, 1);
    await page.goto('/');
    await page.getByRole('button', { name: /블랙잭 (시작|이어하기)/ }).click();
    await page.getByRole('button', { name: /칩 추가/ }).first().click();
    await page.getByRole('button', { name: /^딜/ }).click();
    await expect(recent(page)).toBeVisible({ timeout: 15_000 });
    expect(errors).toEqual([]);
  });
});
