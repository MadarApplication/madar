import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { totp } from '../../../supabase/tests/harness.ts';

const STAFF = 'http://staff.localhost:4300';

/** The development message channel prints texts to the API's log instead of sending them. */
async function sentCode(phone: string): Promise<string> {
  let code: string | undefined;
  await expect
    .poll(() => {
      const log = readFileSync(new URL('../test-results/server.log', import.meta.url), 'utf8');
      code = [...log.matchAll(new RegExp(`\\${phone}\\] .*?(\\d{6})`, 'g'))].at(-1)?.[1];
      return code;
    })
    .toBeTruthy();
  return code!;
}

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([]);
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Collects anything the browser complains about, including blocked scripts. */
function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  return problems;
}

async function staffPassesCode(page: Page, phone: string) {
  await page.goto(`${STAFF}/login`);
  await page.getByLabel('رقم الموبايل').fill(phone.replace('+20', '0'));
  await page.getByRole('button', { name: 'ابعت الكود' }).click();
  await page.getByLabel('الكود', { exact: true }).fill(await sentCode(phone));
  await page.getByRole('button', { name: 'دخول' }).click();
}

async function staffSetsUpApp(page: Page) {
  await page.getByRole('button', { name: 'التطبيق عندي، نكمّل' }).click();
  const secret = (await page.locator('bdi.break-all').innerText()).trim();
  await page.getByLabel('الكود اللي ظهر في التطبيق').fill(totp(secret));
  await page.getByRole('button', { name: 'تأكيد ودخول' }).click();
  return secret;
}

test('public pages render on the server, in Arabic, with a strict policy @layout', async ({
  page,
  request,
}) => {
  const problems = watchConsole(page);
  const response = await request.get('/');
  const html = await response.text();
  expect(html).toContain('<html lang="ar" dir="rtl"');
  expect(html).toContain('من المصنع للمحل،');
  const policy = response.headers()['content-security-policy']!;
  const nonce = /'nonce-([^']+)'/.exec(policy)![1]!;
  expect(policy).not.toContain('unsafe-eval');
  // Data blocks never run, so they need no nonce.
  const scripts = [...html.matchAll(/<script(?=[\s>])[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => !tag.includes('application/ld+json'));
  expect(scripts.length).toBeGreaterThan(0);
  for (const script of scripts) expect(script).toContain(`nonce="${nonce}"`);
  const again = (await request.get('/')).headers()['content-security-policy'];
  expect(again).not.toBe(policy);

  for (const path of ['/', '/login', '/legal/privacy']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
  }
  await expect(page.getByText('نص تجريبي لسياسة الخصوصية')).toBeVisible();
  expect(problems).toEqual([]);
});

test('search engines get a sitemap and a record of the business', async ({ page, request }) => {
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.headers()['content-type']).toContain('xml');
  expect(await sitemap.text()).toContain('<loc>http://localhost:4300/legal/privacy</loc>');
  expect(await (await request.get('/robots.txt')).text()).toContain('Disallow: /');
  const html = await (await request.get('/')).text();
  const data = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)![1]!;
  expect(JSON.parse(data)).toMatchObject({ name: 'مدار', url: 'http://localhost:4300' });
  expect((await page.goto(`${STAFF}/sitemap.xml`))!.status()).toBe(404);
});

test('pages arrive with their data and metadata already rendered', async ({ request }) => {
  const html = await (await request.get('/legal/privacy')).text();
  expect(html).toMatch(/<div[^>]*>نص تجريبي لسياسة الخصوصية/);
  expect(html).toMatch(/<meta name="description" content="نص تجريبي/);
});

test('the staff site is not reachable from the public hostname', async ({ request }) => {
  for (const path of [
    '/staff',
    '/staff/login',
    '/staff/design',
    '/design',
    '/design/home',
    '/%73taff/login',
  ]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test('a customer logs in with a phone and a code', async ({ page, context }) => {
  await page.goto('/login');
  const phone = page.getByLabel('رقم الموبايل');
  await phone.fill('123');
  await page.getByRole('button', { name: 'ابعت الكود' }).click();
  await expect(page.getByText('اكتب رقم موبايل مصري صحيح، زي 01012345678')).toBeVisible();
  await expect(page.getByText('لازم توافق عشان نقدر نحفظ رقمك')).toBeVisible();

  await phone.fill('٠١١٢٣٤٥٦٧٨٩');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'ابعت الكود' }).click();
  const code = page.getByLabel('الكود', { exact: true });
  await code.fill('000000');
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page.getByText('الكود مش صحيح')).toBeVisible();
  await code.fill(await sentCode('+201123456789'));
  await page.getByRole('button', { name: 'دخول' }).click();
  await page.waitForURL('/');

  const cookies = await context.cookies();
  const session = cookies.filter((c) => /access|refresh/.test(c.name));
  expect(session).toHaveLength(2);
  expect(session.every((c) => c.httpOnly && c.secure && c.name.startsWith('__Host-'))).toBe(true);
  expect(await page.evaluate(() => document.cookie + JSON.stringify({ ...localStorage }))).toBe(
    '{}',
  );
});

test('staff need the second factor, and see navigation for their role only', async ({
  page,
  browser,
}) => {
  await page.goto(STAFF);
  await page.waitForURL(`${STAFF}/login`);

  await staffPassesCode(page, '+201000000001');
  await expect(page.getByRole('heading', { name: 'ضيف تطبيق المصادقة' })).toBeVisible();
  // The phone code alone opens nothing.
  const half = await page.context().newPage();
  await half.goto(STAFF);
  await half.waitForURL(`${STAFF}/login`);
  await half.close();

  await staffSetsUpApp(page);
  await page.waitForURL(`${STAFF}/`);
  const nav = page.getByRole('navigation', { name: 'القائمة الرئيسية' });
  await expect(nav.getByText('سجل التدقيق')).toBeVisible();
  await expect(nav.getByText('الموظفين')).toBeVisible();
  await expect(nav.getByText('إدخال ميداني')).toHaveCount(0);
  await expectAccessible(page);

  const collector = await (await browser.newContext()).newPage();
  await staffPassesCode(collector, '+201000000002');
  await staffSetsUpApp(collector);
  await collector.waitForURL(`${STAFF}/`);
  const own = collector.getByRole('navigation', { name: 'القائمة الرئيسية' });
  await expect(own.getByText('إدخال ميداني')).toBeVisible();
  for (const hidden of [
    'صندوق الوارد',
    'الصفقات',
    'العمولات والتحصيل',
    'الموظفين',
    'سجل التدقيق',
  ]) {
    await expect(own.getByText(hidden, { exact: true })).toHaveCount(0);
  }

  await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
  await page.waitForURL(`${STAFF}/login`);
  await page.goto(STAFF);
  await page.waitForURL(`${STAFF}/login`);
});

test('the home page design is accessible and fits the screen @layout', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto(`${STAFF}/design/home`);
  await page.waitForLoadState('networkidle');
  await expectNoSidewaysScroll(page);
  for (const sector of ['صناعي', 'تجاري']) {
    await page.getByText(sector, { exact: true }).click();
    await expect(page.getByRole('radio', { name: sector })).toBeChecked();
    await expectAccessible(page);
  }
  await expect(page.getByRole('heading', { name: 'محل بواجهة 6 متر' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('the design page is accessible and fits the screen @layout', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto(`${STAFF}/design`);
  await page.waitForLoadState('networkidle');
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);

  const open = page.getByRole('button', { name: 'افتح التأكيد' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'اعتماد عمولة المشتري' });
  await expect(dialog).toBeVisible();
  // BR-40: the two confirmations never start ticked.
  for (const box of await dialog.getByRole('checkbox').all()) await expect(box).not.toBeChecked();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  expect(problems).toEqual([]);
});
