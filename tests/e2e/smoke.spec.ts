import { test, expect, type Page } from '@playwright/test';
import { seedRandom } from './seed';

/** Empty Gomoku cells are enabled only when it is the player's turn and the AI is idle. */
const gomokuCells = (page: Page) => page.getByRole('button', { name: /^[A-O]([1-9]|1[0-5])$/ });

test.describe('로비', () => {
  test('8개 게임 카드와 전적 요약이 보인다', async ({ page }) => {
    await seedRandom(page, 1);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '게임 선택' })).toBeVisible();
    for (const name of ['오목', '체스', '장기', '바둑', '고스톱', '블랙잭', '원카드', '텍사스 홀덤']) {
      await expect(page.getByRole('button', { name: new RegExp(`^${name} (시작|이어하기)`) })).toBeVisible();
    }
    // 문구는 모바일/데스크톱 레이아웃에 각각 있으므로 하나라도 보이면 통과
    await expect(page.getByText('모든 대국은 이 브라우저에만 저장됩니다').first()).toBeAttached();
  });

  test('페이지 오류 없이 로드된다', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await seedRandom(page, 1);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '게임 선택' })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('카드 게임 진입 (지연 로딩)', () => {
  for (const [label, title] of [
    ['고스톱', '고스톱'],
    ['블랙잭', '블랙잭'],
  ] as const) {
    test(`${label}을 열면 게임 화면이 나온다`, async ({ page }) => {
      await seedRandom(page, 1);
      await page.goto('/');
      await page.getByRole('button', { name: new RegExp(`^${label} (시작|이어하기)`) }).click();
      await expect(page).toHaveTitle(new RegExp(`^${title} · Board Masters`));
    });
  }
});

test.describe('오목 대국', () => {
  test('착수하면 AI가 응수하고 차례가 돌아온다', async ({ page }) => {
    await seedRandom(page, 1);
    await page.goto('/');
    await page.getByRole('button', { name: '오목 시작' }).click();

    const h8 = page.getByRole('button', { name: 'H8' });
    await expect(h8).toBeEnabled();
    await h8.click();
    await expect(h8).toBeDisabled();

    // 225칸 중 흑(H8)과 AI 백 한 수가 놓이면 빈칸은 223개가 된다.
    await expect(gomokuCells(page).and(page.locator(':enabled'))).toHaveCount(223, { timeout: 30_000 });
  });

  test('대국 도중 로비로 나갔다가 같은 게임을 이어할 수 있다', async ({ page }) => {
    await seedRandom(page, 1);
    await page.goto('/');
    await page.getByRole('button', { name: '오목 시작' }).click();
    await page.getByRole('button', { name: 'H8' }).click();
    await expect(page.getByRole('button', { name: 'H8' })).toBeDisabled();

    // 게임 화면에서는 상단 메뉴가 숨겨져 있으므로 메뉴 버튼으로 다시 연다.
    await page.getByRole('button', { name: '메뉴' }).click();
    await page.getByRole('button', { name: '로비' }).first().click();
    await expect(page.getByRole('button', { name: '오목 이어하기' })).toBeVisible();

    await page.getByRole('button', { name: '오목 이어하기' }).click();
    await expect(page.getByRole('button', { name: 'H8' })).toBeDisabled();
  });
});

test.describe('고스톱 판 결과', () => {
  test('결과 창은 배경을 눌러도 닫히지 않는다', async ({ page }) => {
    test.setTimeout(240_000);
    await seedRandom(page, 1);
    await page.goto('/');
    await page.getByRole('button', { name: /고스톱 (시작|이어하기)/ }).click();

    const dialog = page.getByRole('dialog', { name: '판 결과' });
    // Play hand cards; when the 고·스톱 prompt appears, declare 스톱 to end the round quickly.
    // Time-bounded (not step-bounded): under parallel load a round simply takes longer.
    const deadline = Date.now() + 200_000;
    while (Date.now() < deadline && !(await dialog.isVisible().catch(() => false))) {
      // a 흔들기 offer may pop up on a random deal: decline it and keep playing
      if (await page.getByRole('button', { name: '그냥 내기' }).isVisible().catch(() => false)) {
        await page.getByRole('button', { name: '그냥 내기' }).click();
        continue;
      }
      // the 고/스톱 prompt (buttons 고 and 스톱): declare 스톱
      if (await page.getByRole('button', { name: /^스톱/ }).isVisible().catch(() => false)) {
        await page.keyboard.press('s');
        await page.waitForTimeout(400);
        continue;
      }
      const cards = page.getByRole('button', { name: /월/ });
      for (let j = 0; j < (await cards.count()); j++) {
        const card = cards.nth(j);
        if (await card.isEnabled().catch(() => false)) {
          await card.click({ timeout: 2000 }).catch(() => {});
          break;
        }
      }
      await page.waitForTimeout(350);
    }
    await expect(dialog).toBeVisible({ timeout: 10_000 });

    // Clicking the dimmed background must not dismiss the result.
    await page.mouse.click(5, 5);
    await page.waitForTimeout(600);
    await expect(dialog).toBeVisible();
  });
});
