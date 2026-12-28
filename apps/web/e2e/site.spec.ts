import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { totp } from '../../../supabase/tests/harness.ts';

const STAFF = 'http://staff.localhost:4300';

/** The development message channel prints texts to the API's log instead of sending them. */
function codesSentTo(phone: string): string[] {
  const log = readFileSync(new URL('../test-results/server.log', import.meta.url), 'utf8');
  return [...log.matchAll(new RegExp(`\\${phone}\\] .*?(\\d{6})`, 'g'))].map((m) => m[1]!);
}

/** Asks for a code and waits for that one, not for an older code to the same person. */
async function askForCode(page: Page, phone: string): Promise<string> {
  const before = codesSentTo(phone).length;
  await page.getByRole('button', { name: 'ابعت الكود' }).click();
  await expect.poll(() => codesSentTo(phone).length).toBeGreaterThan(before);
  return codesSentTo(phone).at(-1)!;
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
  const code = await askForCode(page, phone);
  await page.getByLabel('الكود', { exact: true }).fill(code);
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
    '/design/staff',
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
  const sent = await askForCode(page, '+201123456789');
  const code = page.getByLabel('الكود', { exact: true });
  await code.fill('000000');
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page.getByText('الكود مش صحيح')).toBeVisible();
  await code.fill(sent);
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
  await expect(own.getByText('إدخال ميداني', { exact: true })).toBeVisible();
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

test('top management adds, changes, resets and deactivates staff', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const problems = watchConsole(page);
  await staffPassesCode(page, '+201000000004');
  await staffSetsUpApp(page);
  await page.waitForURL(`${STAFF}/`);
  const nav = page.getByRole('navigation', { name: 'القائمة الرئيسية' });
  await expect(nav.getByRole('link', { name: 'الرئيسية' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'الموظفين' }).click();
  await expect(nav.getByRole('link', { name: 'الموظفين' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'الرئيسية' })).not.toHaveAttribute('aria-current');
  const team = page.getByRole('table', { name: 'الموظفين الشغالين' });
  await expect(team.getByRole('row')).toHaveCount(5);
  await expectAccessible(page);

  // Add: the form explains what is missing before anything is sent, and the badge fills in.
  await page.getByRole('button', { name: 'ضيف موظف' }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByLabel('الاسم').fill('منى تجربة');
  await drawer.getByLabel('رقم الشغل').fill('01000000077');
  await drawer.getByRole('checkbox', { name: /^مبيعات/ }).check();
  await drawer.getByRole('button', { name: 'ضيف الموظف' }).click();
  await expect(drawer.getByText('لازم يبقى ليهم منطقة واحدة على الأقل')).toBeVisible();
  await expectAccessible(page);
  await drawer.getByRole('checkbox', { name: 'مدينة نصر' }).check();
  await expect(drawer.getByText('منى تجربة')).toBeVisible();
  await expect(drawer.getByText('مدينة نصر')).toHaveCount(2);
  await drawer.getByRole('button', { name: 'ضيف الموظف' }).click();
  await expect(page.getByText('منى تجربة اتضاف')).toBeVisible();
  const row = team.getByRole('row', { name: /منى تجربة/ });
  await expect(row).toContainText('مدينة نصر');
  await expect(row).toContainText('مستني يدخل');

  // The street is a filter: her area shows her alone, and an area nobody covers says so.
  const street = page.getByRole('list', { name: 'المناطق ومين ماسكها' });
  await street.getByRole('button', { name: /مدينة نصر/ }).click();
  await expect(team.getByRole('row')).toHaveCount(2);
  await expectAccessible(page);
  await street.getByRole('button', { name: /التجمع الخامس/ }).click();
  await expect(page.getByText('لسه محدش ماسك المنطقة دي')).toBeVisible();
  await page.getByRole('button', { name: 'كل الموظفين' }).click();
  await expect(team.getByRole('row')).toHaveCount(6);

  const person = await (await browser.newContext()).newPage();
  await staffPassesCode(person, '+201000000077');
  await staffSetsUpApp(person);
  await person.waitForURL(`${STAFF}/`);
  const theirs = person.getByRole('navigation', { name: 'القائمة الرئيسية' });
  await expect(theirs.getByText('سجل التدقيق')).toHaveCount(0);
  await person.goto(`${STAFF}/staff`);
  await expect(person.getByText('الصفحة دي مش ضمن صلاحياتك')).toBeVisible();

  // Change: works on the other person's very next page.
  const openRecord = () => page.getByRole('button', { name: 'افتح ملف منى تجربة' }).click();
  await openRecord();
  await expectAccessible(page);
  await drawer.getByRole('button', { name: /عدّل الاسم والدور والمناطق/ }).click();
  await expect(drawer.getByRole('heading', { name: 'عدّل الاسم والدور والمناطق' })).toBeFocused();
  await drawer.getByRole('checkbox', { name: /^مالية/ }).check();
  await drawer.getByRole('button', { name: 'احفظ' }).click();
  await expect(row).toContainText('مالية');
  await person.goto(STAFF);
  await expect(theirs.getByText('العمولات والتحصيل')).toBeVisible();

  // Reset: out of every device, then a new authenticator.
  await openRecord();
  await drawer.getByRole('button', { name: /موبايله أو تطبيق المصادقة ضاع/ }).click();
  const question = page.getByRole('dialog', { name: /نلغي تطبيق المصادقة/ });
  await expectAccessible(page);
  await question.getByRole('button', { name: 'رجّع له الدخول' }).click();
  await expect(page.getByText('مستني يسجّل تطبيق جديد')).toBeVisible();
  await person.goto(STAFF);
  await person.waitForURL(`${STAFF}/login`);
  await staffPassesCode(person, '+201000000077');
  await staffSetsUpApp(person);
  await person.waitForURL(`${STAFF}/`);

  // D-27, new number: it is shown back before anything happens, and the old one stops working.
  await openRecord();
  await drawer.getByRole('button', { name: /غيّر رقم الشغل/ }).click();
  await drawer.getByLabel('الرقم الجديد').fill('01000000078');
  await drawer.getByRole('button', { name: 'راجع الرقم' }).click();
  await expect(drawer.getByText('01000000078')).toBeVisible();
  await expect(row).toContainText('01000000077');
  await expectAccessible(page);
  await drawer.getByRole('button', { name: 'انقل الدخول للرقم ده' }).click();
  await expect(row).toContainText('01000000078');
  await person.goto(STAFF);
  await person.waitForURL(`${STAFF}/login`);
  await staffPassesCode(person, '+201000000078');
  await staffSetsUpApp(person);
  await person.waitForURL(`${STAFF}/`);

  // Deactivate: the open session ends and the history stays.
  await openRecord();
  await drawer.getByRole('button', { name: /ساب الشغل/ }).click();
  await page
    .getByRole('dialog', { name: /نوقف حساب/ })
    .getByRole('button', { name: 'أوقف الحساب' })
    .click();
  const former = page.getByRole('table', { name: 'الموظفين الموقوفين' });
  await expect(former).toContainText('منى تجربة');
  await person.goto(STAFF);
  await person.waitForURL(`${STAFF}/login`);

  // D-27, return: nothing from before is ticked, and the person starts again.
  await openRecord();
  await drawer.getByRole('button', { name: /رجّعه للشغل/ }).click();
  await expect(drawer.getByLabel('رقم الشغل')).toHaveValue('');
  for (const box of await drawer.getByRole('checkbox').all()) await expect(box).not.toBeChecked();
  await expectAccessible(page);
  await drawer.getByLabel('رقم الشغل').fill('01000000077');
  await drawer.getByRole('checkbox', { name: /^منسق/ }).check();
  await drawer.getByRole('button', { name: 'رجّعه للشغل' }).click();
  await expect(row).toContainText('منسق');
  await expect(former).toHaveCount(0);
  await staffPassesCode(person, '+201000000077');
  await staffSetsUpApp(person);
  await person.waitForURL(`${STAFF}/`);
  await expect(theirs.getByText('صندوق الوارد')).toBeVisible();
  await expect(theirs.getByText('العمولات والتحصيل')).toHaveCount(0);
  // The browser itself logs the refusal of the first unauthenticated request.
  expect(problems.filter((p) => !/40[13]/.test(p))).toEqual([]);

  // The home page names who has not come in yet, and leads to their record. With motion on, and
  // without loading the page again.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(STAFF);
  await page.evaluate(() => document.body.setAttribute('data-same-page', ''));
  await page.getByRole('link', { name: /هدى تجربة لسه مادخلش/ }).click();
  const record = page.getByRole('dialog', { name: 'ملف هدى تجربة' });
  await expect(record).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(record).toBeHidden();
  await expect(nav.getByRole('link', { name: 'الموظفين' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'الرئيسية' }).click();
  await expect(page.getByRole('heading', { name: /أهلًا يا/ })).toBeVisible();
  await expect(page).toHaveURL(`${STAFF}/`);
  await expect(page.locator('body[data-same-page]')).toHaveCount(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/', '/staff']) {
    await page.goto(STAFF + path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
  }
});

test('the staff page holds a full team and fits the screen @layout', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto(`${STAFF}/design/staff`);
  const team = page.getByRole('table', { name: 'الموظفين الشغالين' });
  await expect(team.getByRole('row')).toHaveCount(16);
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);
  await page.getByLabel('دوّر بالاسم أو الرقم').fill('ليلى');
  await expect(team.getByRole('row')).toHaveCount(2);

  const open = page.getByRole('button', { name: 'افتح ملف ليلى تجربة' });
  // The whole row is the control, not only the name.
  await team
    .getByRole('row')
    .last()
    .click({ position: { x: 12, y: 30 } });
  const record = page.getByRole('dialog', { name: 'ملف ليلى تجربة' });
  await expect(record).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();

  // Nobody changes their own account (D-26).
  await page.getByLabel('دوّر بالاسم أو الرقم').fill('سلمى');
  await page.getByRole('button', { name: 'افتح ملف سلمى تجربة' }).click();
  await expect(page.getByText('حد تاني من الإدارة العليا هو اللي يعدّله')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: /عدّل/ })).toHaveCount(0);
  expect(problems).toEqual([]);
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
