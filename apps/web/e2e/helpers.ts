import AxeBuilder from '@axe-core/playwright';
import { type BrowserContext, expect, type Page } from '@playwright/test';

export const STAFF = 'http://staff.localhost:4300';

export async function expectAccessible(page: Page) {
  // An open menu is drawn outside the page's regions, and hides them until it closes.
  const menuOpen = (await page.getByRole('menu').count()) > 0;
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .disableRules(menuOpen ? ['region'] : [])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
    page.url(),
  ).toEqual([]);
}

/**
 * Opens a page that arrives already drawn, and waits until React has taken it over. A press before
 * that does nothing. On a busy computer the test would otherwise be faster than the page.
 */
export async function openReady(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => {
    const button = document.querySelector('button');
    return button !== null && Object.keys(button).some((key) => key.startsWith('__react'));
  });
}

/** The workspace scrolls inside its own frame, so the page alone would not show the problem. */
export async function expectNoSidewaysScroll(page: Page) {
  // Asked until it holds: just after a resize, the layout has not yet followed the new width.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const main = document.querySelector('main')!;
          return Math.max(
            document.documentElement.scrollWidth - window.innerWidth,
            main.scrollWidth - main.clientWidth,
          );
        }),
      { message: `${page.url()} at ${page.viewportSize()!.width}px` },
    )
    .toBeLessThanOrEqual(0);
}

/** Collects anything the browser complains about, including blocked scripts. */
export function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  return problems;
}

/** What the language menu saves. */
export const speakEnglish = (context: BrowserContext) =>
  context.addCookies([
    { name: '__Host-madar-lang', value: 'en', url: 'https://staff.localhost', secure: true },
  ]);
