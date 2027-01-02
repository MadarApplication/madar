import { readFileSync } from 'node:fs';
import { expect, type Browser, type Locator, type Page, test } from '@playwright/test';
import { DEMO_PROPERTY, DEMO_VERIFIED, PRIVATE_FACTS } from './local-backend.ts';
import { totp } from '../../../supabase/tests/harness.ts';
import { infectedPdf, lockedPdf, officeFile, pdf, png } from '../../api/test/files.ts';
import {
  expectAccessible,
  expectNoSidewaysScroll,
  speakEnglish,
  STAFF,
  watchConsole,
} from './helpers.ts';

/** The development message channel prints texts to the API's log instead of sending them. */
function codesSentTo(phone: string): string[] {
  const log = readFileSync(new URL('../test-results/server.log', import.meta.url), 'utf8');
  return [...log.matchAll(new RegExp(`\\${phone}\\] .*?(\\d{6})`, 'g'))].map((m) => m[1]!);
}

/** The button can send only once the page's code is running. */
const sendButton = (page: Page) =>
  page.getByRole('button', { name: 'ابعت الكود' }).and(page.locator('[type=submit]'));

/** Asks for a code and waits for that one, not for an older code to the same person. */
async function askForCode(page: Page, phone: string): Promise<string> {
  const before = codesSentTo(phone).length;
  await sendButton(page).click();
  await expect.poll(() => codesSentTo(phone).length).toBeGreaterThan(before);
  return codesSentTo(phone).at(-1)!;
}

async function staffPassesCode(page: Page, phone: string) {
  await page.goto(`${STAFF}/login`);
  await page.getByLabel('رقم الموبايل').fill(phone.replace('+20', '0'));
  const code = await askForCode(page, phone);
  await page.getByLabel('الكود', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'دخول' }).click();
}

async function logOut(page: Page) {
  await page.getByRole('button', { name: /^حسابي/ }).click();
  await page.getByRole('menuitem', { name: 'تسجيل الخروج' }).click();
  await page.waitForURL(`${STAFF}/login`);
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
  expect(html).toContain('عقارات الشغل الموثقة:');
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

  for (const path of ['/', '/listings', '/request', '/login', '/legal/privacy']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
  }
  await expect(page.getByText('نص تجريبي لسياسة الخصوصية')).toBeVisible();
  expect(problems).toEqual([]);

  // D-31: the public site is in Arabic, whatever a browser sends.
  const asked = { cookie: '__Host-madar-lang=en', 'x-madar-lang': 'en' };
  expect(await (await request.get('/', { headers: asked })).text()).toContain('<html lang="ar"');
});

test('search engines get a sitemap and a record of the business', async ({ page, request }) => {
  const pages = await request.get('/');
  expect(pages.headers()['strict-transport-security']).toBe('max-age=31536000');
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
    '/design/today',
    '/design/deals/DEMO-DEAL-2026-000018',
    '/%73taff/login',
  ]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test('a customer logs in with a phone and a code', async ({ page, context }) => {
  await page.goto('/login');
  const phone = page.getByLabel('رقم الموبايل');
  await phone.fill('123');
  await sendButton(page).click();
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

test('a phone number typed before the page is ready is kept, and never reaches the address', async ({
  page,
}) => {
  let release = () => {};
  const loading = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/*.js', async (route) => {
    await loading;
    await route.continue();
  });
  await page.goto(`${STAFF}/login`, { waitUntil: 'commit' });
  const field = page.getByLabel('رقم الموبايل');
  await field.fill('01000000003');
  await page.getByRole('button', { name: 'ابعت الكود' }).click();
  await field.press('Enter');
  await expect(page).toHaveURL(`${STAFF}/login`);
  await expect(field).toHaveValue('01000000003');

  release();
  await askForCode(page, '+201000000003');
  await expect(page).toHaveURL(`${STAFF}/login`);
  await expect(page.getByRole('heading', { name: 'اكتب الكود' })).toBeVisible();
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

  await logOut(page);
  await page.goto(STAFF);
  await page.waitForURL(`${STAFF}/login`);
});

test('top management adds, changes, resets and deactivates staff', async ({ page, browser }) => {
  test.setTimeout(90_000);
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
  await expect(team.getByRole('row')).toHaveCount(13);
  await expectAccessible(page);

  // Add: the form explains what is missing before anything is sent.
  const add = page.getByRole('button', { name: 'ضيف موظف' });
  await add.click();
  const adding = page.getByRole('dialog', { name: 'ضيف موظف' });
  await adding.getByLabel('الاسم').fill('منى تجربة');
  await adding.getByLabel('رقم الشغل').fill('01000000077');
  await adding.getByRole('checkbox', { name: /^مبيعات/ }).check();
  await adding.getByRole('button', { name: 'ضيف الموظف' }).click();
  await expect(adding.getByText('لازم يبقى ليهم منطقة واحدة على الأقل')).toBeVisible();
  await expectAccessible(page);
  await adding.getByRole('checkbox', { name: 'مدينة نصر' }).check();
  await adding.getByRole('button', { name: 'ضيف الموظف' }).click();
  await expect(page.getByText('منى تجربة اتضاف')).toBeVisible();
  await expect(add).toBeFocused();
  const row = team.getByRole('row', { name: /منى تجربة/ });
  await expect(row).toContainText('مدينة نصر');
  await expect(row).toContainText('مستني يدخل');

  // The coverage table follows, and names an area that nobody covers.
  const coverage = page.getByRole('table', { name: 'تغطية المناطق' });
  await expect(coverage.getByRole('row', { name: /مدينة نصر/ })).toContainText('منى تجربة');
  await expect(coverage.getByRole('row', { name: /التجمع الخامس/ })).toContainText('مفيش حد');

  // A filter is part of the address: "back" brings it again, without loading the page.
  await page.evaluate(() => document.body.setAttribute('data-same-page', ''));
  await page.getByRole('button', { name: 'المنطقة' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'مدينة نصر' }).click();
  await page.keyboard.press('Escape');
  await expect(team.getByRole('row')).toHaveCount(2);
  await expect(page).toHaveURL(`${STAFF}/staff?area=nasr-city`);
  await expectAccessible(page);
  await nav.getByRole('link', { name: 'الرئيسية' }).click();
  await expect(page.getByRole('heading', { name: /أهلًا يا/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'المنطقة: مدينة نصر' })).toBeVisible();
  await expect(team.getByRole('row')).toHaveCount(2);
  await expect(page.locator('body[data-same-page]')).toHaveCount(1);
  await page.getByRole('button', { name: 'شيل الفلاتر' }).click();
  // A page holds twelve, so the thirteenth person is on the next one.
  await expect(team.getByRole('row')).toHaveCount(13);

  const person = await (await browser.newContext()).newPage();
  await staffPassesCode(person, '+201000000077');
  await staffSetsUpApp(person);
  await person.waitForURL(`${STAFF}/`);
  const theirs = person.getByRole('navigation', { name: 'القائمة الرئيسية' });
  await expect(theirs.getByText('سجل التدقيق')).toHaveCount(0);
  await person.goto(`${STAFF}/staff`);
  await expect(person.getByText('الصفحة دي مش ضمن صلاحياتك')).toBeVisible();

  // Change: works on the other person's very next page. The record stays open with the new data.
  await page.getByRole('button', { name: 'افتح ملف منى تجربة' }).click();
  const record = page.getByRole('dialog', { name: 'ملف منى تجربة' });
  await expect(record.getByRole('heading', { name: 'ملف منى تجربة' })).toBeFocused();
  await expectAccessible(page);
  const edit = record.getByRole('button', { name: /عدّل الاسم والدور والمناطق/ });
  await edit.click();
  const editing = page.getByRole('dialog', { name: 'عدّل الاسم والدور والمناطق' });
  await editing.getByRole('checkbox', { name: /^مالية/ }).check();
  await editing.getByRole('button', { name: 'احفظ' }).click();
  await expect(editing).toBeHidden();
  await expect(edit).toBeFocused();
  await expect(record).toContainText('مالية');
  await expect(row).toContainText('مالية');
  await person.goto(STAFF);
  await expect(theirs.getByText('العمولات والتحصيل')).toBeVisible();

  // Two people in one record: the second is told, and sees the new data before saving again.
  await edit.click();
  await editing.getByLabel('الاسم').fill('منى القديمة');
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.getByRole('button', { name: /عدّل الاسم والدور والمناطق/ }).click();
  await other.getByRole('dialog').getByLabel('الاسم').fill('منى تجربة الجديدة');
  await other.getByRole('button', { name: 'احفظ' }).click();
  await expect(other.getByText('بيانات منى تجربة الجديدة اتحفظت')).toBeVisible();
  await other.close();
  await editing.getByRole('button', { name: 'احفظ' }).click();
  await expect(editing.getByRole('alert')).toBeVisible();
  await editing.getByRole('button', { name: 'هات البيانات الجديدة' }).click();
  await expect(editing.getByLabel('الاسم')).toHaveValue('منى تجربة الجديدة');
  await editing.getByLabel('الاسم').fill('منى تجربة');
  await editing.getByRole('button', { name: 'احفظ' }).click();
  await expect(editing).toBeHidden();
  await expect(record).toBeVisible();

  // Reset: out of every device, then a new authenticator.
  await record.getByRole('button', { name: /موبايله أو تطبيق المصادقة ضاع/ }).click();
  const question = page.getByRole('dialog', { name: /نلغي تطبيق المصادقة/ });
  await expectAccessible(page);
  await question.getByRole('button', { name: 'رجّع له الدخول' }).click();
  await expect(page.getByText('مستني يسجّل تطبيق جديد')).toBeVisible();
  await expect(record).toContainText('مستني يدخل');
  await person.goto(STAFF);
  await person.waitForURL(`${STAFF}/login`);
  await staffPassesCode(person, '+201000000077');
  await staffSetsUpApp(person);
  await person.waitForURL(`${STAFF}/`);

  // D-27, new number: it is shown back before anything happens, and the old one stops working.
  await record.getByRole('button', { name: /غيّر رقم الشغل/ }).click();
  const moving = page.getByRole('dialog', { name: 'غيّر رقم الشغل' });
  await moving.getByLabel('الرقم الجديد').fill('01000000078');
  await moving.getByRole('button', { name: 'راجع الرقم' }).click();
  await expect(moving.getByText('01000000078')).toBeVisible();
  await expectAccessible(page);
  await moving.getByRole('button', { name: 'انقل الدخول للرقم ده' }).click();
  await expect(moving).toBeHidden();
  await expect(record).toContainText('01000000078');
  await expect(row).toContainText('01000000078');
  await person.goto(STAFF);
  await person.waitForURL(`${STAFF}/login`);
  await staffPassesCode(person, '+201000000078');
  await staffSetsUpApp(person);
  await person.waitForURL(`${STAFF}/`);

  // Deactivate: the open session ends and the history stays. The button that did it is gone, so
  // the focus goes to the record it was in.
  await record.getByRole('button', { name: /ساب الشغل/ }).click();
  await page
    .getByRole('dialog', { name: /نوقف حساب/ })
    .getByRole('button', { name: 'أوقف الحساب' })
    .click();
  await expect(record).toContainText('موقوف من');
  await expect(record.getByRole('heading', { name: 'ملف منى تجربة' })).toBeFocused();
  await expect(row).toHaveCount(0);
  await page.getByRole('radio', { name: /موقوفين/ }).check({ force: true });
  const former = page.getByRole('table', { name: 'الموظفين الموقوفين' });
  await expect(former).toContainText('منى تجربة');
  await expectAccessible(page);
  await person.goto(STAFF);
  await person.waitForURL(`${STAFF}/login`);

  // D-27, return: nothing from before is ticked, and the person starts again.
  await record.getByRole('button', { name: /رجّعه للشغل/ }).click();
  const returning = page.getByRole('dialog', { name: 'رجّع منى تجربة للشغل' });
  await expect(returning.getByLabel('رقم الشغل')).toHaveValue('');
  for (const box of await returning.getByRole('checkbox').all()) {
    await expect(box).not.toBeChecked();
  }
  await expectAccessible(page);
  await returning.getByLabel('رقم الشغل').fill('01000000077');
  await returning.getByRole('checkbox', { name: /^منسق/ }).check();
  await returning.getByRole('button', { name: 'رجّعه للشغل' }).click();
  await expect(record).toContainText('منسق');
  await staffPassesCode(person, '+201000000077');
  await staffSetsUpApp(person);
  await person.waitForURL(`${STAFF}/`);
  await expect(theirs.getByText('صندوق الوارد')).toBeVisible();
  await expect(theirs.getByText('العمولات والتحصيل')).toHaveCount(0);
  // The browser itself logs refusals: the first request before login, and the outdated save.
  expect(problems.filter((p) => !/40[139]/.test(p))).toEqual([]);

  // The home page names who has not come in yet, and leads to their record. With motion on, and
  // without loading the page again.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(STAFF);
  await page.evaluate(() => document.body.setAttribute('data-same-page', ''));
  await page.getByRole('link', { name: /هدى تجربة لسه مادخلش/ }).click();
  const hers = page.getByRole('dialog', { name: 'ملف هدى تجربة' });
  await expect(hers).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(hers).toBeHidden();
  await expect(page.getByRole('button', { name: 'افتح ملف هدى تجربة' })).toBeFocused();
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
  // On a phone the record rises from the bottom, and closing it goes back to its row.
  const onPhone = page.getByRole('button', { name: 'افتح ملف هدى تجربة' });
  await onPhone.click();
  await expect(hers).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(hers).toBeHidden();
  await expect(onPhone).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 860 });

  // English: the choice is saved, and what the server refuses is said in English too.
  await page.getByRole('button', { name: /^حسابي/ }).click();
  await page.getByRole('menuitemradio', { name: 'English' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Staff' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page).toHaveTitle('Staff | Madar');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Add a person' }).click();
  const english = page.getByRole('dialog', { name: 'Add a person' });
  await english.getByRole('button', { name: 'Add the person' }).click();
  await expect(english.getByText('Enter the name', { exact: true })).toBeVisible();
  await expect(english.getByText('Choose at least one role')).toBeVisible();
  await english.getByLabel('Name').fill('Demo');
  await english.getByLabel('Work number').fill('01000000077');
  await english.getByRole('checkbox', { name: /^Coordinator/ }).check();
  await english.getByRole('button', { name: 'Add the person' }).click();
  await expect(english.getByText('This number is already registered')).toBeVisible();
  await expectAccessible(page);
  const body = await page.locator('body').innerText();
  // The names of people are data, and so are the letters in their circles. All else is translated.
  const people = /^.$|تجربة/u;
  const left = body.split('\n').filter((l) => /\p{Script=Arabic}/u.test(l) && !people.test(l));
  expect(left).toEqual([]);
});

test('a paper opens only after its scan, and the audit log tells who did what', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  // Nobody else can read the log, on its page or around it. The attempt itself is recorded.
  const stranger = await (await browser.newContext()).newPage();
  await staffPassesCode(stranger, '+201000000003');
  await staffSetsUpApp(stranger);
  await stranger.waitForURL(`${STAFF}/`);
  await stranger.goto(`${STAFF}/audit`);
  await expect(stranger.getByText('الصفحة دي مش ضمن صلاحياتك')).toBeVisible();
  const headers = { 'x-madar-client': 'web' };
  expect(
    await stranger.evaluate(
      async (sent) => (await fetch('/api/v1/audit', { headers: sent })).status,
      headers,
    ),
  ).toBe(403);

  const problems = watchConsole(page);
  // She manages the team and the sales as well, so she sees both the property and the log.
  await staffPassesCode(page, '+201000000007');
  await staffSetsUpApp(page);
  await page.waitForURL(`${STAFF}/`);

  await page.goto(`${STAFF}/properties/${DEMO_PROPERTY}`);
  const papers = page.locator('section', {
    has: page.getByRole('heading', { name: 'المستندات', exact: true }),
  });
  const send = (label: string, name: string, buffer: Buffer, mimeType = 'application/pdf') =>
    papers.getByLabel(label).setInputFiles({ name, mimeType, buffer });

  // What is wrong with a file is said beside it, and it can be corrected in the same place.
  const word = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  await send('ارفع مستند الملكية', 'ownership.docx', officeFile(), word);
  await expect(papers.getByRole('alert')).toContainText('الملف لازم يكون PDF');
  // Named as a PDF, so only the API can tell.
  await send('ارفع مستند الملكية', 'ownership.pdf', officeFile());
  await expect(papers.getByRole('alert')).toContainText('الملف لازم يكون PDF');
  const paper = pdf('DEMO ownership');
  await send('ارفع مستند الملكية', 'ownership.pdf', paper);
  await expect(papers.getByText('سليم')).toBeVisible();
  await expect(papers.getByRole('alert')).toHaveCount(0);
  await expect(papers).toContainText('ليلى تجربة');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    papers.getByRole('button', { name: 'نزّل الملف' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^DOC-.*\.pdf$/);
  expect(readFileSync(await download.path())).toEqual(paper);
  const reference = download.suggestedFilename().replace('.pdf', '');

  // A virus and a password: closed for good, with the way forward beside them.
  await send('ارفع الترخيص', 'licence.pdf', infectedPdf());
  await expect(papers.getByText('فيه فيروس')).toBeVisible();
  await expect(papers.getByRole('button', { name: 'نزّل الملف' })).toHaveCount(1);
  await send('ارفع نسخة سليمة', 'licence.pdf', pdf('DEMO licence'));
  await expect(papers.getByText('فيه فيروس')).toHaveCount(0);
  await expect(papers.getByText('سليم')).toHaveCount(2);
  await send('ارفع توكيل أو تفويض', 'licence.pdf', lockedPdf());
  await expect(papers.getByText('عليه باسورد')).toBeVisible();
  await expectAccessible(page);

  // The log, newest first.
  const nav = page.getByRole('navigation', { name: 'القائمة الرئيسية' });
  await page.goto(STAFF);
  await nav.getByRole('link', { name: 'سجل التدقيق' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'سجل التدقيق' })).toBeVisible();
  const log = page.getByRole('table', { name: 'أحداث السجل' });
  await expect(log.getByRole('row').nth(1)).toContainText('فحص مستند');
  await expect(log.getByRole('row').nth(1)).toContainText('السيستم');
  await expect(log.getByRole('row').nth(1)).toContainText('عليه باسورد');
  await expect(log.getByRole('row').nth(2)).toContainText('رفع مستند');
  await expect(log.getByRole('row').nth(2)).toContainText('ليلى تجربة');
  await expectAccessible(page);

  await page.getByRole('button', { name: 'نوع السجل' }).click();
  await page.getByRole('menuitemradio', { name: 'مستند' }).click();
  await expect(page).toHaveURL(`${STAFF}/audit?type=document`);
  const opened = log.getByRole('row', { name: /فتح مستند/ });
  await expect(opened).toHaveCount(1);
  await expect(opened).toContainText(reference);
  await opened.getByRole('button').click();
  const entry = page.getByRole('dialog', { name: 'فتح مستند' });
  await expect(entry).toContainText('الإدارة العليا');
  await expectAccessible(page);
  await entry.getByRole('button', { name: 'كل أحداث السجل ده' }).click();
  // Uploaded, scanned and opened: the whole life of one paper.
  await expect(log.getByRole('row')).toHaveCount(4);
  await page.getByRole('button', { name: 'شيل الفلاتر' }).click();

  // Refusals, with their reason. The address alone brings the same view back.
  await page.getByRole('button', { name: 'النتيجة' }).click();
  await page.getByRole('menuitemradio', { name: 'اترفض' }).click();
  const refused = log.getByRole('row').nth(1);
  await expect(refused).toContainText('فتح سجل التدقيق');
  await expect(refused).toContainText('هدى تجربة');
  await refused.getByRole('button').click();
  await expect(page.getByRole('dialog')).toContainText('خارج الصلاحيات');
  await page.reload();
  await expect(page.getByRole('dialog')).toContainText('خارج الصلاحيات');
  await expect(page.getByRole('button', { name: 'النتيجة: اترفض' })).toBeVisible();

  // A page that fails to arrive must not look like the end of the log. The pages are made small
  // here, because fifty entries would take long to produce.
  let broken = true;
  await page.route('**/api/v1/audit?*', async (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set('limit', '3');
    if (broken && url.searchParams.has('before')) {
      const error = { code: 'UNAVAILABLE', message: '-', fields: {}, requestId: 'demo' };
      return route.fulfill({ status: 503, json: { ok: false, error } });
    }
    return route.continue({ url: url.href });
  });
  await page.goto(`${STAFF}/audit`);
  await expect(log.getByRole('row')).toHaveCount(4);
  await page.getByRole('button', { name: 'عرض الأقدم' }).click();
  await expect(page.locator('main').getByRole('alert')).toBeVisible({ timeout: 15_000 });
  await expect(log.getByRole('row')).toHaveCount(4);
  broken = false;
  await page.getByRole('button', { name: 'جرّب تاني' }).click();
  await expect(log.getByRole('row')).toHaveCount(7);
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
  // The same for one entry named by the address, further down than the first page.
  broken = true;
  await page.goto(`${STAFF}/audit?entry=1`);
  await expect(page.locator('main').getByRole('alert')).toBeVisible({ timeout: 15_000 });
  broken = false;
  await page.getByRole('button', { name: 'جرّب تاني' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.unroute('**/api/v1/audit?*');

  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/audit', '/properties']) {
    await page.goto(STAFF + path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
  }
  // The browser itself logs the refusal of the false PDF, and the failures made above.
  expect(problems.filter((p) => !/415|503/.test(p))).toEqual([]);
});

test('a property goes from the field to verified through three people', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  // The collector works on a phone, at the property.
  await page.setViewportSize({ width: 390, height: 844 });
  await staffPassesCode(page, '+201000000008');
  await staffSetsUpApp(page);
  await page.waitForURL(`${STAFF}/`);
  await page.goto(`${STAFF}/collect`);
  await expect(page.getByRole('heading', { level: 1, name: 'إدخال ميداني' })).toBeVisible();
  const save = page.getByRole('button', { name: 'احفظ المسودة' });
  await expect(save).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectAccessible(page);
  await save.click();
  await expect(page.getByText('اكتب اسم يعرّف الفريق بالعقار')).toBeVisible();
  await expect(page.getByText('اكتب رقم صحيح أكبر من صفر')).toHaveCount(1);
  await expectAccessible(page);
  // One area, so nothing to choose. A commercial type is not offered in an industrial one.
  await expect(page.getByLabel('المنطقة')).toHaveValue(/.{36}/);
  await expect(page.getByLabel('النوع').getByRole('option', { name: 'محل' })).toHaveCount(0);
  await page.getByLabel('النوع').selectOption({ label: 'مخزن' });
  await page.getByLabel('الاسم', { exact: true }).fill('مخزن تجربة');
  await page.getByLabel('منظومة حريق').selectOption('yes');
  await page.getByLabel('المساحة (م²)', { exact: true }).fill('١٬٢٠٠٫٥');
  await page.getByLabel('الارتفاع (م)').fill('8.5');
  await page.getByText('للإيجار', { exact: true }).click();
  await page.getByLabel('الإيجار في الشهر (جنيه)').fill('٩٥,٠٠٠');
  await page.getByLabel('موبايل المالك').fill('01100000001');
  await page.getByLabel('اسم المالك').fill('مالك تجربة');
  await save.click();
  await expect(page.getByText('لازم المالك يكون عارف إن رقمه معانا وليه')).toBeVisible();
  await page.getByLabel(/قلت للمالك/).check();
  await page.context().grantPermissions(['geolocation'], { origin: STAFF });
  await page.context().setGeolocation({ latitude: 30.3, longitude: 31.7 });
  await page.getByRole('button', { name: 'سجّل مكاني دلوقتي' }).click();
  await expect(page.getByText('المكان اتسجّل')).toBeVisible();
  await save.click();
  await page.waitForURL(/\/properties\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'مخزن تجربة' })).toBeVisible();
  await expect(page.getByText('95,000', { exact: true })).toBeVisible();
  await expect(page.getByText('1,200.5 م²').first()).toBeVisible();
  await expect(page.getByText('لسه ناقص قبل المراجعة:')).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectAccessible(page);
  const address = page.url();

  // What is missing is filled in beside the record.
  await page.getByRole('button', { name: 'عدّل', exact: true }).first().click();
  const facts = page.getByRole('dialog', { name: 'عدّل بيانات العقار' });
  await expectAccessible(page);
  await facts.getByLabel('العنوان بالتفصيل').fill('عنوان تجربة');
  await facts.getByLabel('رقم القطعة').fill('99');
  await facts.getByRole('button', { name: 'احفظ' }).click();
  await expect(facts).toBeHidden();
  const paper = { name: 'o.pdf', mimeType: 'application/pdf', buffer: pdf('DEMO property') };
  await page.getByLabel('ارفع مستند الملكية').setInputFiles(paper);
  await expect(page.getByRole('button', { name: 'نزّل الملف' })).toHaveCount(1);
  const photo = { name: 'front.png', mimeType: 'image/png', buffer: png() };
  await page.getByLabel('ارفع صورة').setInputFiles(photo);
  await expect(page.getByRole('heading', { name: 'صورة 1' })).toBeVisible();
  await page.getByRole('button', { name: 'ابعته للمراجعة' }).click();
  await expect(page.getByText('مستني المراجعة الأولى من مسؤول السيستم.')).toBeVisible();

  // The first review: from the home page to the record, and back with notes.
  const dina = await (await browser.newContext()).newPage();
  await staffPassesCode(dina, '+201000000006');
  await staffSetsUpApp(dina);
  await dina.waitForURL(`${STAFF}/`);
  await expect(dina.getByRole('link', { name: /الإشعارات: 1/ })).toBeVisible();
  await expectAccessible(dina);
  await dina.getByRole('link', { name: /راجع مخزن تجربة/ }).click();
  await dina.waitForURL(address);
  await dina.getByRole('button', { name: 'رجّعه بملاحظات' }).click();
  const back = dina.getByRole('dialog', { name: 'رجّعه بملاحظات' });
  await back.getByRole('button', { name: 'رجّعه', exact: true }).click();
  await expect(back.getByText('اكتب السبب')).toBeVisible();
  await back.getByLabel('إيه اللي محتاج يتصلّح؟').fill('اكتب ارتفاع الباب');
  await back.getByRole('button', { name: 'رجّعه', exact: true }).click();
  await expect(back).toBeHidden();
  await expect(dina.getByText('راجع بملاحظات').first()).toBeVisible();

  // The collector hears about it, reads the notes and sends it again.
  await page.goto(`${STAFF}/notifications`);
  await expect(page.getByRole('heading', { level: 1, name: 'الإشعارات' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: /عقار رجعلك بملاحظات/ }).click();
  await expect(page.getByText('اكتب ارتفاع الباب').first()).toBeVisible();
  await page.getByRole('button', { name: 'ابعته للمراجعة' }).click();
  await expect(page.getByText('مستني المراجعة الأولى من مسؤول السيستم.')).toBeVisible();
  await page.goto(`${STAFF}/notifications`);
  await page.getByRole('button', { name: 'علّمهم كلهم مقروءين' }).click();
  await expect(page.getByRole('link', { name: 'الإشعارات: مفيش جديد' })).toBeVisible();

  // A paper replaced while the window is open: nothing ticked for the old one counts for the new.
  await dina.goto(address);
  await dina.getByRole('button', { name: 'اعتمد المراجعة' }).click();
  const early = dina.getByRole('dialog', { name: 'اعتماد المراجعة الأولى' });
  const firstBox = early.getByRole('checkbox').first();
  await firstBox.check();
  await page.goto(address);
  const newer = { name: 'n.pdf', mimeType: 'application/pdf', buffer: pdf('DEMO newer') };
  await page.getByLabel('ارفع نسخة أحدث').first().setInputFiles(newer);
  await expect(page.getByText('DOC-2026-000001')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'نزّل الملف' })).toHaveCount(2);
  // What the browser does when the person comes back to the tab.
  await dina.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(firstBox).not.toBeChecked();

  const approve = async (reviewer: Page, title: string) => {
    await reviewer.goto(address);
    await reviewer.getByRole('button', { name: 'اعتمد المراجعة' }).click();
    const window = reviewer.getByRole('dialog', { name: title });
    await window.getByRole('button', { name: 'اعتمد' }).click();
    await expect(window.getByText('أكّد إنك راجعت النقطة دي بنفسك')).toHaveCount(2);
    await expectAccessible(reviewer);
    for (const box of await window.getByRole('checkbox').all()) await box.check();
    await window.getByLabel('الترخيص').selectOption('not_needed');
    await window.getByRole('button', { name: 'اعتمد' }).click();
    await expect(window).toBeHidden();
  };
  await approve(dina, 'اعتماد المراجعة الأولى');
  await expect(dina.getByText('مستني المراجعة التانية من مدير مبيعات تاني.')).toBeVisible();

  const noha = await (await browser.newContext()).newPage();
  const hers = watchConsole(noha);
  await staffPassesCode(noha, '+201000000005');
  await staffSetsUpApp(noha);
  await noha.waitForURL(`${STAFF}/`);
  await noha.goto(`${STAFF}/reviews`);
  await expect(noha.getByRole('table', { name: 'المراجعات' }).getByRole('row')).toHaveCount(2);
  await expectAccessible(noha);
  await approve(noha, 'اعتماد المراجعة التانية');
  await expect(noha.getByText('موثق', { exact: true }).first()).toBeVisible();
  await expectAccessible(noha);

  // BR-72: today's price changes, and the verification stays.
  await noha.getByRole('button', { name: /غيّر سعر إيجار/ }).click();
  const price = noha.getByRole('dialog', { name: 'غيّر السعر' });
  await price.getByRole('button', { name: 'احفظ' }).click();
  await expect(price.getByText('اكتب السعر بالجنيه، أرقام بس')).toBeVisible();
  await price.getByLabel('الإيجار في الشهر (جنيه)').fill('100000');
  await price.getByRole('button', { name: 'احفظ' }).click();
  await expect(noha.getByText('100,000')).toBeVisible();
  await expect(noha.getByText('موثق', { exact: true }).first()).toBeVisible();

  // Reopening needs a reason and starts both reviews again. Then the property is divided.
  await noha.getByRole('button', { name: 'افتحه للتعديل' }).click();
  const reopen = noha.getByRole('dialog', { name: 'افتحه للتعديل' });
  await reopen.getByLabel('السبب').fill('هيتقسم');
  await reopen.getByRole('button', { name: 'افتحه للتعديل' }).click();
  await noha.getByRole('button', { name: 'عدّل الأجزاء والمرافق' }).click();
  const parts = noha.getByRole('dialog', { name: 'عدّل الأجزاء والمرافق' });
  await parts.getByLabel('اسم الجزء').fill('أ');
  await parts.getByLabel('نوعه').selectOption('building');
  await parts.getByRole('button', { name: 'ضيف جزء' }).click();
  const second = parts.getByRole('group', { name: 'جزء 2' });
  await second.getByLabel('اسم الجزء').fill('أ');
  await second.getByLabel('المساحة (م²)').fill('300');
  await parts.getByRole('button', { name: 'احفظ' }).click();
  await expect(parts.getByText('فيه جزء تاني بنفس الاسم')).toBeVisible();
  await second.getByLabel('اسم الجزء').fill('ب');
  await parts.getByRole('button', { name: 'ضيف مرفق' }).click();
  await parts.getByLabel('المرفق').fill('محطة كهربا');
  await expectAccessible(noha);
  await parts.getByRole('button', { name: 'احفظ' }).click();
  await expect(parts).toBeHidden();
  await noha.getByRole('button', { name: 'ضيف عرض' }).click();
  const offer = noha.getByRole('dialog', { name: 'ضيف عرض' });
  await offer.getByLabel('هيتعرض إيه؟').selectOption('parts');
  await offer.getByRole('checkbox', { name: 'ب' }).check();
  await offer.getByLabel('اسم العرض').fill('المبنى ب');
  await expectAccessible(noha);
  // BR-27: a sale has no parts to choose.
  await offer.getByLabel('العملية').selectOption('sale');
  await expect(offer.getByLabel('اسم العرض')).toHaveCount(0);
  await offer.getByLabel('العملية').selectOption('rent');
  await offer.getByRole('button', { name: 'ضيف العرض' }).click();
  await expect(noha.getByText('إيجار: المبنى ب')).toBeVisible();

  // Only the price is missing, so the button leads to the price.
  await noha.getByRole('button', { name: 'اكتب السعر' }).click();
  await noha.getByLabel('الإيجار في الشهر (جنيه)').fill('40000');
  await noha.getByRole('button', { name: 'احفظ' }).click();
  await expect(noha.getByText('40,000')).toBeVisible();
  await expect(noha.getByRole('button', { name: 'ابعته للمراجعة' })).toBeVisible();
  await expect(noha.getByText('محطة كهربا')).toBeVisible();
  await noha.getByRole('button', { name: 'شيل عرض إيجار: المبنى ب' }).click();
  await noha.getByRole('dialog').getByRole('button', { name: 'شيل العرض' }).click();
  await expect(noha.getByText('إيجار: المبنى ب')).toHaveCount(0);

  // BR-74: one person asks for another source, and someone else decides.
  await noha.getByRole('button', { name: 'اطلب تغيير المصدر' }).click();
  const change = noha.getByRole('dialog', { name: 'اطلب تغيير المصدر' });
  await change.getByLabel('المصدر الجديد').selectOption('marketing');
  await change.getByLabel('السبب').fill('جه من إعلان');
  await change.getByRole('button', { name: 'ابعت الطلب' }).click();
  await expect(change).toBeHidden();
  await expect(noha.getByRole('button', { name: 'وافق على التغيير' })).toHaveCount(0);
  const maged = await (await browser.newContext()).newPage();
  const his = watchConsole(maged);
  await staffPassesCode(maged, '+201000000010');
  await staffSetsUpApp(maged);
  await maged.waitForURL(`${STAFF}/`);
  await maged.goto(address);
  await maged.getByRole('button', { name: 'وافق على التغيير' }).click();
  await expect(maged.getByText('المصدر اتغيّر، والقديم متسجّل.')).toBeVisible();

  // The log tells what happened to the property in words and amounts.
  await maged.goto(`${STAFF}/audit?type=property`);
  const events = maged.getByRole('table', { name: 'أحداث السجل' });
  const entry = async (action: string, holds: string) => {
    await events
      .getByRole('row', { name: new RegExp(action) })
      .first()
      .getByRole('button')
      .click();
    const window = maged.getByRole('dialog', { name: action });
    await expect(window).toContainText(holds);
    await expectAccessible(maged);
    await maged.keyboard.press('Escape');
    await expect(window).toBeHidden();
  };
  await entry('تغيير سعر', '40,000');
  await entry('تعديل بيانات عقار', 'العنوان');
  await entry('قرار في تغيير مصدر', 'موافقة');

  // The list, by a filter in the address and in English.
  await noha.goto(`${STAFF}/properties?state=draft&type=warehouse`);
  const list = noha.getByRole('table', { name: 'العقارات' });
  await expect(list.getByRole('row')).toHaveCount(3);
  await noha.getByRole('searchbox').fill('مخزن تجربة');
  await expect(list.getByRole('row')).toHaveCount(2);
  await expect(noha).toHaveURL(/q=/);
  await expectAccessible(noha);
  await speakEnglish(noha.context());
  for (const path of ['/', '/properties', '/reviews', '/collect', '/notifications', address]) {
    for (const width of [390, 768, 1440]) {
      await noha.setViewportSize({ width, height: 900 });
      await noha.goto(path.startsWith('http') ? path : STAFF + path);
      await expect(noha.getByRole('heading', { level: 1 })).toBeVisible();
      await noha.waitForLoadState('networkidle');
      await expectNoSidewaysScroll(noha);
    }
    await expectAccessible(noha);
  }
  // Someone from another area gets the same answer as for an address that does not exist.
  await page.goto(`${STAFF}/properties/${DEMO_PROPERTY}`);
  await expect(page.getByText('العقار ده مش متاح ليك')).toBeVisible();
  expect([...problems, ...hers, ...his].filter((p) => !/40[134]/.test(p))).toEqual([]);

  await aRoleIsVerified(browser, dina, maged);
  await anOwnerAddsAProperty(browser, dina);
  await aBrokerRepresentsAnOwner(browser, dina);
});

/** R2, module 4.3: an owner adds a property and its papers, divides it, and staff see it. */
async function anOwnerAddsAProperty(browser: Browser, dina: Page) {
  const owner = await (await browser.newContext()).newPage();
  const theirs = watchConsole(owner);
  await owner.goto('/owner/add');
  await owner.getByLabel('رقم الموبايل').fill('01266660000');
  await owner.getByRole('checkbox').check();
  const code = await askForCode(owner, '+201266660000');
  await owner.getByLabel('الكود', { exact: true }).fill(code);
  await owner.getByRole('button', { name: 'دخول' }).click();

  await expect(owner.getByText('هتعرض العقار إزاي؟')).toBeVisible();
  await expectAccessible(owner);
  await shot(owner, 'owner-add-choice');
  await owner.getByRole('button', { name: 'العقار كله' }).click();
  await owner.getByRole('button', { name: 'ابعت لفريق مدار' }).click();
  await expect(owner.getByText('فيه خانات محتاجة تتراجع')).toBeVisible();

  await owner.getByLabel('اسمك').fill('مالك تجربة الجديد');
  await owner.getByLabel('اسم العقار').fill('مخزن المالك تجربة');
  await owner.getByLabel('النوع').selectOption({ label: 'مخزن' });
  await owner.getByLabel('المنطقة').selectOption({ label: 'العاشر من رمضان' });
  await owner.getByLabel('المساحة (م²)', { exact: true }).fill('900');
  await owner.getByText('للإيجار', { exact: true }).click();
  await owner.getByLabel('الإيجار في الشهر (جنيه)').fill('50,000');
  await expectAccessible(owner);
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-add-form');
  await owner.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-add-form-phone');
  await owner.getByRole('button', { name: 'ابعت لفريق مدار' }).click();
  await expect(owner.getByText(/اتبعت لفريق مدار/)).toBeVisible();

  await owner
    .getByLabel('عقد الملكية أو السجل')
    .setInputFiles({ name: 'deed.pdf', mimeType: 'application/pdf', buffer: pdf('owner-deed') });
  await expect(owner.getByText('الصور: 0 · المستندات: 1')).toBeVisible();
  await owner
    .getByLabel('ارفع صورة للعقار')
    .setInputFiles({ name: 'front.png', mimeType: 'image/png', buffer: png() });
  await expect(owner.getByText('الصور: 1 · المستندات: 1')).toBeVisible();
  await expectAccessible(owner);
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-add-sent-phone');

  await owner.goto('/owner/properties');
  await owner.getByRole('button', { name: 'إضافة تفاصيل أو تقسيم العقار' }).click();
  const first = owner.getByRole('group', { name: 'المبنى أو الدور 1' });
  await first.getByLabel('الاسم').fill('عنبر تجربة');
  await first.getByLabel('المساحة (م²)').fill('600');
  await owner.getByRole('button', { name: 'إضافة مبنى أو دور' }).click();
  const second = owner.getByRole('group', { name: 'المبنى أو الدور 2' });
  await second.getByLabel('الاسم').fill('مكتب تجربة');
  await second.getByLabel('المساحة (م²)').fill('300');
  await owner.getByRole('button', { name: 'إضافة جزء' }).click();
  const part = owner.getByRole('group', { name: 'الجزء 1' });
  await part.getByLabel('اسم الجزء').fill('العنبر لوحده');
  await part.getByLabel('إيجاره في الشهر (جنيه)').fill('30,000');
  await part.getByLabel('عنبر تجربة').check();
  await expectAccessible(owner);
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-add-split-phone');
  await owner.getByRole('button', { name: 'ابعت التقسيم' }).click();
  await expect(owner.getByRole('button', { name: 'إضافة تفاصيل أو تقسيم العقار' })).toHaveCount(0);
  await owner.setViewportSize({ width: 1280, height: 860 });
  await owner.reload();
  await expect(owner.getByText('وصلنا، وفريق مدار بيكمّله')).toBeVisible();
  await shot(owner, 'owner-add-submissions');

  // The other way in, step by step, as far as its last step.
  await owner.goto('/owner/add');
  await owner.getByRole('button', { name: 'أجزاء منه' }).click();
  await expect(owner.getByText('1 من 5 · البيانات')).toBeVisible();
  await owner.getByRole('button', { name: 'التالي' }).click();
  await expect(owner.getByText('2 من 5 · المباني والأدوار')).toBeVisible();
  await expectAccessible(owner);
  await shot(owner, 'owner-add-steps');
  // Parts only: nothing of the whole is offered.
  await owner.getByRole('button', { name: 'السابق' }).click();
  await owner.getByLabel('اسمك').fill('مالك تجربة الجديد');
  await owner.getByLabel('اسم العقار').fill('مخزن أجزاء تجربة');
  await owner.getByLabel('النوع').selectOption({ label: 'مخزن' });
  await owner.getByLabel('المنطقة').selectOption({ label: 'العاشر من رمضان' });
  await owner.getByRole('button', { name: 'التالي' }).click();
  await first.getByLabel('الاسم').fill('عنبر تجربة ١');
  await first.getByLabel('المساحة (م²)').fill('400');
  await owner.getByRole('button', { name: 'التالي' }).click();
  await owner.getByRole('button', { name: 'التالي' }).click();
  await owner.getByRole('button', { name: 'إضافة جزء' }).click();
  await part.getByLabel('اسم الجزء').fill('العنبر');
  await part.getByLabel('إيجاره في الشهر (جنيه)').fill('20,000');
  await part.getByLabel('عنبر تجربة ١').check();
  await owner.getByRole('button', { name: 'التالي' }).click();
  await owner.getByRole('button', { name: 'ابعت لفريق مدار' }).click();
  await expect(owner.getByText(/اتبعت لفريق مدار/)).toBeVisible();
  // Logging in starts with an answer that there is no session yet.
  expect(theirs.filter((p) => !/401/.test(p))).toEqual([]);
  await owner.context().close();

  // Staff see who it came from: the owner, and nobody on the team.
  await dina.setViewportSize({ width: 1280, height: 860 });
  await dina.goto(`${STAFF}/properties?state=draft`);
  await dina.getByRole('link', { name: /مخزن المالك تجربة/ }).click();
  await expect(dina.getByText('المالك ضافه.')).toBeVisible();
  await expect(dina.getByRole('heading', { level: 1, name: 'مخزن المالك تجربة' })).toBeVisible();
  await expect(dina.getByText('عنبر تجربة').first()).toBeVisible();
  await shot(dina, 'staff-owner-property');
}

/** R2, module 4.6: a registered broker adds an owner's property, and the owner agrees with a code. */
async function aBrokerRepresentsAnOwner(browser: Browser, dina: Page) {
  const signIn = async (path: string, phone: string) => {
    const page = await (await browser.newContext()).newPage();
    const problems = watchConsole(page);
    await page.goto(path);
    await page.getByLabel('رقم الموبايل').fill(phone.replace('+20', '0'));
    await page.getByRole('checkbox').check();
    const code = await askForCode(page, phone);
    await page.getByLabel('الكود', { exact: true }).fill(code);
    await page.getByRole('button', { name: 'دخول' }).click();
    return { page, problems };
  };
  const { page: broker, problems } = await signIn('/broker', '+201155556666');

  // BR-32: not yet a registered broker, so only their referrals.
  await expect(broker.getByText('متاح للسمسار المقيّد')).toBeVisible();
  await expect(broker.getByText('لسه مارشّحتش عقار.')).toBeVisible();
  await broker.goto('/broker/add');
  await expect(broker.getByText('متاح للسمسار المقيّد')).toBeVisible();
  await expect(broker.getByLabel('موبايل المالك')).toHaveCount(0);

  await broker.goto('/account');
  await broker.getByLabel('اسمك زي ما هو في الورق').fill('سمير تجربة');
  await broker.getByLabel('رقم القيد في سجل السماسرة').fill('DEMO-441');
  await broker.getByRole('button', { name: 'ابعت طلب الصفة' }).click();
  await expect(broker.getByText('مستني المراجعة')).toBeVisible();

  await dina.goto(`${STAFF}/verifications`);
  await dina.getByRole('link', { name: /سمير تجربة/ }).click();
  await dina
    .getByLabel('ارفع القيد في سجل السماسرة')
    .setInputFiles({ name: 'reg.pdf', mimeType: 'application/pdf', buffer: pdf('DEMO register') });
  await expect(dina.getByRole('button', { name: 'نزّل الملف' })).toBeVisible();
  await dina.getByLabel('القيد ساري لحد').fill('2030-01-01');
  await dina.getByRole('button', { name: 'اعتمد' }).click();
  await expect(dina.getByText('مين قرّر')).toBeVisible();

  await broker.setViewportSize({ width: 390, height: 844 });
  await broker.goto('/broker/add');
  await broker.getByRole('button', { name: 'العقار كله' }).click();
  await broker.getByLabel('اسم المالك اللي بتمثّله').fill('مالك ممثَّل تجربة');
  await broker.getByLabel('موبايل المالك').fill('01155557777');
  await broker.getByLabel('المالك عارف إن مدار هتبعتله رسالة').check();
  await broker.getByLabel('اسم العقار').fill('مخزن الوسيط تجربة');
  await broker.getByLabel('النوع').selectOption({ label: 'مخزن' });
  await broker.getByLabel('المنطقة').selectOption({ label: 'العاشر من رمضان' });
  await broker.getByLabel('المساحة (م²)', { exact: true }).fill('650');
  await broker.getByLabel('للإيجار').check();
  await broker.getByLabel('الإيجار في الشهر (جنيه)').fill('45,000');
  await expectAccessible(broker);
  await expectNoSidewaysScroll(broker);
  await broker
    .getByLabel('اسم المالك اللي بتمثّله')
    .evaluate((field) => field.scrollIntoView({ block: 'start' }));
  await broker.evaluate(() => window.scrollBy(0, -80));
  await shot(broker, 'broker-add-form-phone');
  await broker.getByRole('button', { name: 'ابعت لفريق مدار' }).click();
  await expect(broker.getByText('اتبعت طلب الموافقة للمالك')).toBeVisible();
  await expect(broker.getByText('بانتظار كود المالك')).toBeVisible();
  await broker
    .getByLabel('ارفع صورة للعقار')
    .setInputFiles({ name: 'front.png', mimeType: 'image/png', buffer: png() });
  await expect(broker.getByText('الصور: 1 · المستندات: 0')).toBeVisible();
  await expectAccessible(broker);
  await shot(broker, 'broker-add-sent-phone');

  // The owner, from their own number.
  const { page: owner, problems: theirs } = await signIn('/owner', '+201155557777');
  await owner.setViewportSize({ width: 390, height: 844 });
  await expect(owner.getByText('طلب تمثيل من وسيط')).toBeVisible();
  await expect(owner.locator('main')).not.toContainText('مخزن الوسيط تجربة');
  const before = codesSentTo('+201155557777').length;
  await owner.getByRole('button', { name: 'موافق، ابعتلي كود' }).click();
  await expect.poll(() => codesSentTo('+201155557777').length).toBeGreaterThan(before);
  await owner.getByLabel('الكود اللي وصلك على واتساب').fill(codesSentTo('+201155557777').at(-1)!);
  await expectAccessible(owner);
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-broker-request-phone');
  await owner.getByRole('button', { name: 'أكّد الموافقة' }).click();
  await expect(owner.getByText('سجّلنا موافقتك')).toBeVisible();
  await expect(owner.getByText('طلب تمثيل من وسيط')).toHaveCount(0);

  await broker.goto('/broker/properties');
  await expect(broker.getByText('المالك أكّد')).toBeVisible();
  await expect(broker.locator('main')).not.toContainText('مالك ممثَّل تجربة');
  await expectAccessible(broker);
  await expectNoSidewaysScroll(broker);
  await shot(broker, 'broker-properties-phone');
  await broker.setViewportSize({ width: 1280, height: 860 });
  await broker.goto('/broker');
  await expect(broker.getByText('صفقاتي').first()).toBeVisible();
  await expectAccessible(broker);
  await shot(broker, 'broker-home');
  await broker.goto('/broker/deals');
  await expect(broker.getByText('لسه مفيش صفقات على عقاراتك.')).toBeVisible();
  await expectAccessible(broker);

  // Staff see that a broker sent it, and not the owner.
  await dina.goto(`${STAFF}/properties?state=draft`);
  await dina.getByRole('link', { name: /مخزن الوسيط تجربة/ }).click();
  await expect(dina.getByText('وسيط ضافه.')).toBeVisible();

  expect([...problems, ...theirs].filter((p) => !/40[134]/.test(p))).toEqual([]);
  await broker.context().close();
  await owner.context().close();
}

/** BR-01, BR-04: a customer asks, a reviewer reads the paper and decides, the customer sees it. */
async function aRoleIsVerified(browser: Browser, dina: Page, maged: Page) {
  const customer = await (await browser.newContext()).newPage();
  const problems = watchConsole(customer);
  await customer.goto('/account');
  await customer.getByLabel('رقم الموبايل').fill('01155555555');
  await customer.getByRole('checkbox').check();
  const code = await askForCode(customer, '+201155555555');
  await customer.getByLabel('الكود', { exact: true }).fill(code);
  await customer.getByRole('button', { name: 'دخول' }).click();
  await expect(customer.getByRole('heading', { name: 'اطلب صفة' })).toBeVisible();

  await customer.getByRole('button', { name: 'ابعت طلب الصفة' }).click();
  await expect(customer.getByText('اكتب رقم القيد في سجل السماسرة')).toBeVisible();
  await customer.getByLabel('الصفة', { exact: true }).selectOption('referrer');
  await customer.getByLabel('اسمك زي ما هو في الورق').fill('سامي تجربة');
  await customer.getByRole('button', { name: 'ابعت طلب الصفة' }).click();
  await expect(customer.getByText('مستني المراجعة')).toBeVisible();

  await customer.getByLabel('اسم الشركة').fill('شركة الحديد التجريبية');
  await customer.getByLabel('رقم السجل التجاري').fill('٥٥٠١');
  await customer.getByLabel('رقم البطاقة الضريبية').fill('123-456-789');
  await customer.getByRole('button', { name: 'ابعت بيانات الشركة' }).click();
  await expect(customer.getByText('مستني المراجعة')).toHaveCount(2);
  await expectAccessible(customer);
  await customer.evaluate(() => window.scrollTo(0, 0));
  await shot(customer, 'account');

  await dina.goto(`${STAFF}/verifications`);
  const list = dina.getByRole('table', { name: 'طلبات التوثيق' });
  await expect(list.getByRole('row')).toHaveCount(3);
  await expectAccessible(dina);
  await shot(dina, 'verifications');
  await dina.getByRole('link', { name: /سامي تجربة/ }).click();
  await dina.getByRole('button', { name: 'اعتمد' }).click();
  await expect(dina.getByText('ناقص ورق سليم عشان الطلب يتقبل')).toBeVisible();
  const paper = { name: 'id.pdf', mimeType: 'application/pdf', buffer: pdf('DEMO national id') };
  await dina.getByLabel('ارفع البطاقة القومية').setInputFiles(paper);
  await expect(dina.getByRole('button', { name: 'نزّل الملف' })).toBeVisible();
  // The refusal was about the missing paper, and it is gone with it.
  await expect(dina.getByText('ناقص ورق سليم عشان الطلب يتقبل')).toHaveCount(0);
  await expectAccessible(dina);
  await shot(dina, 'verification');
  await dina.getByRole('button', { name: 'اعتمد' }).click();
  await expect(dina.getByText('مين قرّر')).toBeVisible();

  await customer.reload();
  await expect(customer.getByText('متأكد', { exact: true })).toBeVisible();
  await customer.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(customer);
  await shot(customer, 'account-phone');
  await customer.setViewportSize({ width: 1280, height: 860 });
  await theyAskToBeForgotten(customer, dina, maged);
  // The refused calls before signing in are expected.
  expect(problems.filter((p) => !/40[134]/.test(p))).toEqual([]);
  await customer.context().close();
}

/** The same customer takes a copy, asks to be anonymised, and top management decides. */
async function theyAskToBeForgotten(customer: Page, dina: Page, maged: Page) {
  const download = customer.waitForEvent('download');
  await customer.getByRole('button', { name: 'نزّل بياناتي' }).click();
  expect((await download).suggestedFilename()).toBe('madar-my-data.json');
  await customer.getByRole('button', { name: 'اطلب مسح بياناتي' }).click();
  const asking = customer.getByRole('dialog', { name: 'تطلب مسح بياناتك؟' });
  await expectAccessible(customer);
  await asking.getByRole('button', { name: 'ابعت الطلب' }).click();
  await expect(customer.getByText('طلب المسح مستني المراجعة')).toBeVisible();
  await customer.getByRole('heading', { name: 'بياناتي' }).scrollIntoViewIfNeeded();
  await shot(customer, 'my-data');

  await maged.goto(`${STAFF}/data-requests`);
  const requests = maged.getByRole('table', { name: 'طلبات مسح البيانات' });
  await expect(requests.getByRole('row')).toHaveCount(2);
  await expectAccessible(maged);
  await requests.getByRole('link').first().click();
  await expect(maged.getByText('فيه طلب توثيق مستني')).toBeVisible();
  await expect(maged.getByRole('button', { name: 'امسح البيانات' })).toHaveCount(0);
  await shot(maged, 'data-request-blocked');

  // The reviewer closes what was open.
  await dina.goto(`${STAFF}/verifications`);
  await dina.getByRole('link', { name: /شركة الحديد/ }).click();
  await dina.getByLabel('سبب الرفض').fill('طلب تجريبي');
  await dina.getByRole('button', { name: 'ارفض' }).click();
  await expect(dina.getByText('مين قرّر')).toBeVisible();

  await maged.reload();
  await expect(maged.getByRole('heading', { name: 'هيفضل زي ما هو' })).toBeVisible();
  await expectAccessible(maged);
  await shot(maged, 'data-request');
  await maged.getByRole('button', { name: 'امسح البيانات' }).click();
  await maged.getByRole('button', { name: 'أيوه، امسح' }).click();
  await expect(maged.getByText('مين قرّر')).toBeVisible();
  await expect(maged.getByRole('heading', { name: 'بيانات ممسوحة' })).toBeVisible();

  await customer.reload();
  await expect(customer.getByLabel('رقم الموبايل')).toBeVisible();
}

/** Saved only when the report needs its pictures: SHOTS is the folder for them. */
const shot = async (page: Page, name: string, panel?: string) => {
  if (!process.env.SHOTS) return;
  const path = `${process.env.SHOTS}/${name}.png`;
  if (!panel) return void (await page.screenshot({ path }));
  const heading = page.getByRole('heading', { name: panel });
  await page.locator('section').filter({ has: heading }).last().screenshot({ path });
};
const loaded = (page: Page) =>
  page
    .locator('main img')
    .evaluateAll((all: HTMLImageElement[]) => all.every((i) => i.complete && i.naturalWidth > 0));

/** A visitor asks about a listing and about something else, and the coordinator takes it from there. */
async function askAndAnswer(browser: Browser, page: Page, href: string) {
  const visitor = watchConsole(page);
  await page.goto(href);
  const form = page.locator('#viewing');
  // BR-47: the commission is on the screen before the button, with nothing to unfold.
  await expect(form.getByText('العمولة 1.25% من قيمة العقد النهائية')).toBeVisible();
  const send = form.getByRole('button', { name: 'ابعت طلب المعاينة' });
  await expect(send).toBeDisabled();
  await form.getByLabel('الاسم').fill('عميل تجربة');
  await form.getByLabel('رقم الموبايل (عليه واتساب)').fill('٠١٠١٢٣٤٥٦٧٨');
  await form.getByRole('checkbox', { name: /موافق على/ }).check();
  // The tax is said apart from the commission, and the total is what is paid.
  await expect(form.getByText(/مثال:/)).toContainText(/95,000,000.*1,187,500.*166,250.*1,353,750/);
  await form.getByRole('checkbox', { name: 'أنا أعرف العقار ده من قبل' }).check();
  await form.getByLabel('عرفته إزاي وإمتى؟').fill('شفته قبل كده في إعلان تجربة');
  await expectAccessible(page);
  await shot(page, 'viewing-form', 'اطلب معاينة');
  await send.click();
  await expect(form.getByText('طلبك وصل')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(page);
  await shot(page, 'listing-request-phone');

  await page.goto('/request?segment=industrial&operation=rent&type=warehouse');
  await expect(page.getByLabel('النوع', { exact: true })).toHaveValue('warehouse');
  await page.getByLabel('أقل مساحة (م²)').fill('٥٠٠');
  await page.getByLabel('الميزانية (جنيه)').fill('60,000');
  await page.getByLabel('الاسم').fill('شركة تجربة');
  await page.getByLabel('رقم الموبايل (عليه واتساب)').fill('01112345678');
  await page.getByRole('checkbox', { name: /موافق على/ }).check();
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);
  await shot(page, 'request-phone');
  await page.getByRole('button', { name: 'سيب طلبك' }).click();
  await expect(page.getByText('طلبك وصل')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/');
  await expect(page.locator('#cost').getByText('1.25%')).toBeVisible();
  await shot(page, 'home-cost', 'هتدفع إيه، ومتى');
  expect(visitor).toEqual([]);

  const mona = await (await browser.newContext()).newPage();
  const hers = watchConsole(mona);
  await staffPassesCode(mona, '+201000000013');
  await staffSetsUpApp(mona);
  await mona.waitForURL((url) => !url.pathname.startsWith('/login'));
  await mona.goto(`${STAFF}/inbox`);
  const list = mona.getByRole('table', { name: 'صندوق الوارد' });
  await expect(list.getByText('عميل تجربة')).toBeVisible();
  await expect(list.getByText('شركة تجربة')).toBeVisible();
  await expectAccessible(mona);
  await shot(mona, 'staff-inbox');
  await mona.goto(`${STAFF}/`);
  await expect(mona.getByRole('heading', { name: 'إقرارات مستنية' })).toBeVisible();
  await expectAccessible(mona);
  await shot(mona, 'home-coordinator');
  await mona.goto(`${STAFF}/inbox`);

  await list
    .getByRole('row', { name: /عميل تجربة/ })
    .getByRole('link')
    .click();
  await expect(mona.getByText('مستني موافقة العميل')).toBeVisible();
  await expect(mona.getByText('حماية مؤقتة')).toBeVisible();
  await mona.getByLabel('طريقة الإقرار').selectOption('coordinator_phone');
  await mona.getByLabel('الإثبات').fill('مكالمة تجربة');
  await mona.getByRole('button', { name: 'سجّل الإقرار' }).click();
  await expect(mona.getByText('الإقرار اتم')).toBeVisible();
  await expect(mona.getByText('محمي', { exact: true })).toBeVisible();
  await mona.getByLabel('حصل إيه').selectOption('call');
  await mona.getByRole('button', { name: 'سجّل', exact: true }).click();
  await mona.getByRole('button', { name: 'العميل مؤهل' }).click();
  await expect(mona.getByText('مؤهل', { exact: true }).first()).toBeVisible();
  await expectAccessible(mona);
  await shot(mona, 'staff-request');
  await mona.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(mona);
  await shot(mona, 'staff-request-phone');

  await mona.setViewportSize({ width: 1280, height: 860 });
  await mona.goto(`${STAFF}/inbox`);
  await mona.getByRole('button', { name: 'طلب جديد' }).click();
  const drawer = mona.getByRole('dialog', { name: 'طلب جديد' });
  await drawer.getByLabel('العميل').fill('زائر تجربة');
  await drawer.getByLabel('الموبايل').fill('01212345678');
  await drawer.getByLabel('صناعي ولا تجاري').selectOption('commercial');
  await drawer.getByRole('checkbox').check();
  await expectAccessible(mona);
  await drawer.getByRole('button', { name: 'سجّل الطلب' }).click();
  await expect(mona.getByRole('heading', { level: 1 })).toHaveText('زائر تجربة');

  // Close one with a reason. A notice about a request leads to it.
  await mona.getByLabel('سبب القفل').selectOption('price');
  await mona.getByRole('button', { name: 'اقفل الطلب' }).click();
  await expect(mona.getByText('مقفول، السعر')).toBeVisible();
  await mona.goto(`${STAFF}/notifications`);
  await expect(mona.getByRole('list', { name: 'الإشعارات' })).toBeVisible();
  await expectAccessible(mona);
  await mona
    .getByRole('link', { name: /طلب من غير مسؤول/ })
    .first()
    .click();
  await mona.waitForURL('**/inbox/*');

  // Hand the other two to someone.
  for (const client of ['شركة تجربة', 'عميل تجربة']) {
    await mona.goto(`${STAFF}/inbox`);
    await list
      .getByRole('row', { name: new RegExp(client) })
      .getByRole('link')
      .click();
    await mona.getByLabel('المسؤول الجديد').selectOption({ label: 'نهى تجربة' });
    await mona.getByRole('button', { name: 'سلّم الطلب' }).click();
    await expect(mona.getByText('اتسجل').first()).toBeVisible();
  }

  // BR-51: top management decides the claim, on the request left open last.
  await mona.getByLabel('السبب', { exact: true }).fill('مفيش دليل تجربة');
  await mona.getByRole('button', { name: 'سجّل القرار' }).click();
  await expect(mona.getByText('اترفض')).toBeVisible();

  await viewings(mona, list, href);

  // BR-62: an account with open requests is stopped only after they are handed over.
  await mona.goto(`${STAFF}/staff`);
  await mona.getByRole('button', { name: 'افتح ملف نهى تجربة' }).click();
  const record = mona.getByRole('dialog', { name: 'ملف نهى تجربة' });
  await record.getByRole('button', { name: /ساب الشغل/ }).click();
  const leaving = mona.getByRole('dialog', { name: /نوقف حساب/ });
  await leaving.getByRole('button', { name: 'أوقف الحساب' }).click();
  await expect(leaving.getByText('حوّل طلباته وصفقاته المفتوحة لحد تاني الأول')).toBeVisible();
  await leaving.getByLabel('سلّم طلباته لـ').selectOption({ label: 'رنا تجربة' });
  await expectAccessible(mona);
  await leaving.getByRole('button', { name: 'سلّم الطلبات' }).click();
  await expect(mona.getByText(/اتسلم 2 طلب/)).toBeVisible();
  await leaving.getByRole('button', { name: 'أوقف الحساب' }).click();
  await expect(record).toContainText('موقوف من');
  // The refused attempt is the only request that may fail.
  expect(hers.filter((p) => !/4(0[1349]|22)/.test(p))).toEqual([]);

  // The same screens in English, on every width.
  await speakEnglish(mona.context());
  await mona.goto(`${STAFF}/inbox`);
  const first = mona.getByRole('table', { name: 'Inbox' }).getByRole('link').first();
  const address = await first.getAttribute('href');
  for (const path of ['/inbox', address!, '/viewings']) {
    for (const width of [390, 768, 1440]) {
      await mona.setViewportSize({ width, height: 900 });
      await mona.goto(STAFF + path);
      await expect(mona.getByRole('heading', { level: 1 })).toBeVisible();
      await mona.waitForLoadState('networkidle');
      await expectNoSidewaysScroll(mona);
    }
    await expectAccessible(mona);
  }
  // The 409 is the refused stop above.
  expect(hers.filter((p) => !/4(0[1349]|22)/.test(p))).toEqual([]);
}

/** Setting a viewing, cancelling it, and recording attendance with the code (BR-17, BR-18). */
async function viewings(staff: Page, inbox: Locator, href: string) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  const set = async () => {
    // Late in the same day: still to come, and already the day on which attendance opens.
    await staff.getByLabel('اليوم', { exact: true }).fill(day);
    await staff.getByLabel('الساعة (بتوقيت القاهرة)').fill('23:59');
    await staff.getByLabel('نقطة اللقاء').fill('ميدان تجربة');
    await staff.getByRole('button', { name: 'حدد المعاينة' }).click();
    await expect(staff.getByRole('button', { name: 'الغي المعاينة' })).toBeVisible();
  };
  await clientChoosesATime(staff);
  const owner = await ownerSendsTimes(staff);
  await set();
  // No reason is chosen for them, and nothing is cancelled without one.
  await expect(staff.getByLabel('سبب الإلغاء')).toHaveValue('');
  await staff.getByRole('button', { name: 'الغي المعاينة' }).click();
  await expect(staff.getByText(/اتلغت/)).toHaveCount(1);
  await staff.getByLabel('سبب الإلغاء').selectOption('client_cancelled');
  await staff.getByRole('button', { name: 'الغي المعاينة' }).click();
  // The client cancelled one before, from the portal.
  await expect(staff.getByText('اتلغت — العميل لغى')).toHaveCount(2);
  await set();
  await expectAccessible(staff);
  await shot(staff, 'staff-viewing', 'المعاينة');

  await staff.getByRole('button', { name: 'غيّر الميعاد' }).click();
  await staff.getByLabel('نقطة اللقاء').fill('بوابة تجربة');
  await staff.getByRole('button', { name: 'احفظ وابعت كود جديد' }).click();
  await expect(staff.getByText('بوابة تجربة')).toBeVisible();
  await expect(staff.getByRole('button', { name: 'غيّر الميعاد' })).toBeVisible();
  await ownerSetsSiteAccess(owner);
  await staff.reload();
  // The viewing is set for the end of the day, outside the hours the owner just gave.
  await expect(staff.getByText('المعاينة برا أيام أو ساعات الصلاحية')).toBeVisible();
  await staff.getByLabel('الإذن الخاص').fill('المالك وافق بالتليفون (تجربة)');
  await expectAccessible(staff);
  await staff.setViewportSize({ width: 1280, height: 1600 });
  await shot(staff, 'staff-site-access', 'المعاينة');
  await staff.setViewportSize({ width: 1280, height: 860 });

  const { code } = (await (
    await fetch('http://127.0.0.1:54321/__test/attendance-code')
  ).json()) as { code: string };
  const typed = staff.getByLabel('كود الحضور من العميل');
  await typed.fill(code === '000000' ? '000001' : '000000');
  await staff.getByRole('button', { name: 'سجّل الحضور' }).click();
  await expect(staff.getByText('كود الحضور غلط')).toBeVisible();
  await expect(staff.getByText('باقي 2 محاولات')).toBeVisible();
  await typed.fill(code);
  await staff.getByRole('button', { name: 'سجّل الحضور' }).click();
  await expect(staff.getByText('العميل حضر', { exact: true })).toBeVisible();
  await expect(staff.getByText('اتعاين', { exact: true })).toBeVisible();
  await ownerSeesTheLog(owner);
  await ownerSeesTheResult(owner);

  // D-41 and BR-17: a general request is tied to a listing, and waits for the acknowledgment.
  const listing = /[A-Z]+-\d{4}-\d+/.exec(await (await staff.request.get(href)).text())![0];
  await staff.goto(`${STAFF}/inbox`);
  await inbox
    .getByRole('row', { name: /شركة تجربة/ })
    .getByRole('link')
    .click();
  await staff.getByLabel('حصل إيه').selectOption('call');
  await staff.getByRole('button', { name: 'سجّل', exact: true }).click();
  await staff.getByRole('button', { name: 'العميل مؤهل' }).click();
  await staff.getByLabel('رقم العرض اللي هيتعاين').fill(listing);
  await set();
  await expect(staff.getByText('الحضور مقفول لحد ما الإقرار يكتمل')).toBeVisible();

  await staff.goto(`${STAFF}/viewings`);
  await expect(staff.getByRole('list', { name: 'مستنية حد' })).toContainText('شركة تجربة');
  await expect(staff.getByRole('list', { name: 'معاينات اليوم' })).toContainText('عميل تجربة');
  await expectAccessible(staff);
  await expectNoSidewaysScroll(staff);
  await shot(staff, 'staff-viewings');
  await staff.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(staff);
  await shot(staff, 'staff-viewings-phone');
  await staff.setViewportSize({ width: 1280, height: 860 });
}

/** R2, module 4.1: staff offer times, and the client chooses, reads the code and cancels. */
async function clientChoosesATime(staff: Page) {
  const after = (days: number) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(
      new Date(Date.now() + days * 86_400_000),
    );
  await staff.getByRole('button', { name: 'اعرض مواعيد على العميل' }).click();
  const offer = staff
    .locator('form')
    .filter({ has: staff.getByRole('button', { name: 'اعرض المواعيد' }) });
  await offer.getByLabel('اليوم', { exact: true }).fill(after(2));
  await offer.getByLabel('الساعة (بتوقيت القاهرة)').first().fill('11:00');
  await offer.getByLabel('موعد كمان (اختياري)').first().fill(after(3));
  await offer.getByLabel('الساعة (بتوقيت القاهرة)').nth(1).fill('13:30');
  await offer.getByLabel('نقطة اللقاء').fill('ميدان تجربة');
  await shot(staff, 'staff-offer-times', 'المعاينة');
  await offer.getByRole('button', { name: 'اعرض المواعيد' }).click();
  await expect(staff.getByText('مستني العميل يختار')).toBeVisible();

  const client = await (await staff.context().browser()!.newContext()).newPage();
  const theirs = watchConsole(client);
  await client.goto('/client');
  await client.getByLabel('رقم الموبايل').fill('01012345678');
  await client.getByRole('checkbox').check();
  const code = await askForCode(client, '+201012345678');
  await client.getByLabel('الكود', { exact: true }).fill(code);
  await client.getByRole('button', { name: 'دخول' }).click();

  const times = client.getByRole('group', { name: 'اختار موعد المعاينة' }).getByRole('button');
  await expect(times).toHaveCount(2);
  await expectAccessible(client);
  await expectNoSidewaysScroll(client);
  await shot(client, 'client-requests');
  await client.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(client);
  await shot(client, 'client-requests-phone');
  await times.first().click();
  await expect(client.getByText('فيه معاينة متحددة')).toBeVisible();

  await client.goto('/client/viewings');
  await expect(client.getByText('رمز الحضور')).toBeVisible();
  await expectAccessible(client);
  await expectNoSidewaysScroll(client);
  await shot(client, 'client-viewings-phone');
  await client.setViewportSize({ width: 1280, height: 860 });
  await shot(client, 'client-viewings');
  await client.getByRole('button', { name: 'إلغاء المعاينة' }).click();
  await client.getByRole('button', { name: 'أيوه، الغيها' }).click();
  await expect(client.getByText('اتلغت', { exact: true })).toBeVisible();
  await expect(client.getByText('رمز الحضور')).toHaveCount(0);
  // Logging in starts with an answer that there is no session yet.
  expect(theirs.filter((p) => !/401/.test(p))).toEqual([]);
  await client.context().close();
  await staff.reload();
}

/** R2, module 4.2: the owner sees the request without the client, and sends the times they can do. */
async function ownerSendsTimes(staff: Page) {
  const after = (days: number) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(
      new Date(Date.now() + days * 86_400_000),
    );
  // The owner sees a request only after staff write what may be told about it.
  await staff.getByRole('button', { name: 'اكتب للمالك' }).click();
  await staff.getByLabel('نوع العميل').selectOption('company');
  await staff.getByLabel('نشاطه').fill('تعبئة وتغليف تجربة');
  await staff.setViewportSize({ width: 1280, height: 1600 });
  await shot(staff, 'staff-owner-release', 'المعاينة');
  await staff.setViewportSize({ width: 1280, height: 860 });
  await staff.getByRole('button', { name: 'احفظ للمالك' }).click();
  await expect(staff.getByText('شركة، تعبئة وتغليف تجربة')).toBeVisible();

  const owner = await (await staff.context().browser()!.newContext()).newPage();
  const theirs = watchConsole(owner);
  await owner.goto('/owner/requests');
  // The number on the property that is published here.
  await owner.getByLabel('رقم الموبايل').fill('01155550000');
  await owner.getByRole('checkbox').check();
  const code = await askForCode(owner, '+201155550000');
  await owner.getByLabel('الكود', { exact: true }).fill(code);
  await owner.getByRole('button', { name: 'دخول' }).click();

  await expect(owner.getByRole('heading', { name: 'شركة · تعبئة وتغليف تجربة' })).toBeVisible();
  // BR-21: nothing that says who the client is.
  await expect(owner.locator('main')).not.toContainText('عميل تجربة');
  await expect(owner.locator('main')).not.toContainText('1012345678');
  await owner.getByLabel('اليوم', { exact: true }).fill(after(4));
  await owner.getByLabel('الساعة (بتوقيت القاهرة)').fill('12:00');
  await expectAccessible(owner);
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-requests');
  await owner.getByRole('button', { name: 'ابعت المواعيد لمدار' }).click();
  await expect(owner.getByText('مواعيدك وصلت لمدار')).toBeVisible();

  await staff.reload();
  await expect(staff.getByText('المالك متاح في المواعيد دي')).toBeVisible();
  const offer = staff
    .locator('form')
    .filter({ has: staff.getByRole('button', { name: 'اعرض المواعيد' }) });
  await expect(offer.getByLabel('اليوم', { exact: true })).toHaveValue(after(4));
  await offer.getByLabel('نقطة اللقاء').fill('ميدان تجربة');
  await staff.setViewportSize({ width: 1280, height: 1600 });
  await shot(staff, 'staff-owner-times', 'المعاينة');
  await staff.setViewportSize({ width: 1280, height: 860 });
  await offer.getByRole('button', { name: 'اعرض المواعيد' }).click();
  await expect(staff.getByText('مستني العميل يختار')).toBeVisible();
  // Logging in starts with an answer that there is no session yet.
  expect(theirs.filter((p) => !/401/.test(p))).toEqual([]);
  return owner;
}

/** R2, module 4.5: who opens the property, and when. Stopped at once, and resumed. */
async function ownerSetsSiteAccess(owner: Page) {
  await owner.setViewportSize({ width: 390, height: 844 });
  await owner.goto('/owner/access');
  await owner.getByRole('button', { name: 'تحديد مسؤول الدخول' }).click();
  await owner.getByLabel('اسم المسؤول').fill('مدير الموقع (تجربة)');
  await owner.getByLabel('رقم موبايله').fill('01155551111');
  for (const day of await owner.getByRole('checkbox').all()) await day.check();
  await owner.getByLabel('من الساعة').fill('09:00');
  await owner.getByLabel('لحد الساعة').fill('16:00');
  const until = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
  await owner.getByLabel('تنتهي يوم').fill(until);
  await expectAccessible(owner);
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-access-form-phone');
  await owner.getByRole('button', { name: 'احفظ' }).click();
  await expect(owner.getByText('سارية')).toBeVisible();
  await owner.getByRole('button', { name: 'إيقاف فوري' }).click();
  await expect(owner.getByText('موقوفة')).toBeVisible();
  await owner.getByRole('button', { name: 'إعادة التفعيل' }).click();
  await expect(owner.getByText('سارية')).toBeVisible();
}

async function ownerSeesTheLog(owner: Page) {
  await owner.goto('/owner/access');
  await expect(owner.getByText('بإذن خاص سجّله الفريق')).toBeVisible();
  await expectAccessible(owner);
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-access-log-phone');
  await fetch('http://127.0.0.1:54321/__test/site-access/remove');
  await owner.setViewportSize({ width: 1280, height: 860 });
}

/** After the viewing: the owner's answer, and the other four screens. */
async function ownerSeesTheResult(owner: Page) {
  await fetch('http://127.0.0.1:54321/__test/agreement');
  await owner.goto('/owner');
  await expect(owner.getByRole('link', { name: /قول لنا إيه اللي حصل/ })).toBeVisible();
  await expectAccessible(owner);
  await shot(owner, 'owner-home');
  await owner.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-home-phone');
  for (const [path, name] of [
    ['/owner/properties', 'properties'],
    ['/owner/protections', 'protections'],
    ['/owner/agreement', 'agreement'],
    ['/owner/requests', 'answer'],
  ] as const) {
    await owner.goto(path);
    await expect(owner.getByRole('heading', { level: 2 }).first()).toBeVisible();
    await expectAccessible(owner);
    await expectNoSidewaysScroll(owner);
    await shot(owner, `owner-${name}-phone`);
  }
  await owner.getByRole('button', { name: 'التفاوض مستمر' }).click();
  await expect(owner.getByText('إفادتك: التفاوض مستمر')).toBeVisible();
  await owner.setViewportSize({ width: 1280, height: 860 });
  for (const [path, name] of [
    ['/owner/properties', 'properties'],
    ['/owner/protections', 'protections'],
    ['/owner/requests', 'answered'],
    ['/owner/agreement', 'agreement'],
  ] as const) {
    await owner.goto(path);
    await expect(owner.getByRole('heading', { level: 2 }).first()).toBeVisible();
    await shot(owner, `owner-${name}`);
  }
  await ownerAndStaffDispute(owner);
  await fetch('http://127.0.0.1:54321/__test/agreement/remove');
  await owner.context().close();
}

/** R2, module 4.4: an objection, a report, a claim, and the reveal where the agreement allows it. */
async function ownerAndStaffDispute(owner: Page) {
  await owner.setViewportSize({ width: 390, height: 844 });
  await owner.goto('/owner/protections');
  await owner.getByRole('button', { name: 'اعتراض على الحماية' }).click();
  await owner.getByLabel('سبب الاعتراض').fill('العميل ده أعرفه من قبل كده (تجربة)');
  await expectAccessible(owner);
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-objection-phone');
  await owner.getByRole('button', { name: 'ابعت لمدار' }).click();
  await expect(owner.getByText('اعتراضك تحت المراجعة.')).toBeVisible();

  await owner.goto('/owner/properties');
  await owner.getByRole('button', { name: 'الإبلاغ عن إتمام خارج مدار' }).first().click();
  await owner.getByLabel(/العقار اتباع أو اتأجر براها/).fill('اتأجر لشركة من غير مدار (تجربة)');
  await expectAccessible(owner);
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-report-phone');
  await owner.getByRole('button', { name: 'ابعت لمدار' }).click();
  await expect(owner.getByText('وصل لمدار وتحت المراجعة.')).toBeVisible();

  const staff = await (
    await owner
      .context()
      .browser()!
      .newContext({ viewport: { width: 1280, height: 860 } })
  ).newPage();
  const theirs = watchConsole(staff);
  await staffPassesCode(staff, '+201000000016');
  await staffSetsUpApp(staff);
  await staff.waitForURL((url) => !url.pathname.startsWith('/login'));
  await staff.goto(`${STAFF}/claims`);
  await expect(staff.getByRole('heading', { name: 'المطالبات والاعتراضات' })).toBeVisible();
  await staff.setViewportSize({ width: 1280, height: 1400 });
  await expectAccessible(staff);
  await shot(staff, 'staff-disputes-waiting');

  const objections = staff.locator('section').filter({ hasText: 'اعتراضات على الحماية' }).last();
  await objections.getByLabel('السبب').fill('الإقرار سابق للمعرفة المذكورة (تجربة)');
  await objections.getByRole('button', { name: 'الحماية تفضل' }).click();
  await expect(objections.getByText('الحماية مستمرة')).toBeVisible();

  const reports = staff.locator('section').filter({ hasText: 'بلاغات إتمام خارج مدار' }).last();
  const request = reports.getByLabel('الطلب المحمي');
  await request.selectOption({ index: 1 });
  await reports.getByLabel('السبب').fill('بلاغ المالك عن إتمام (تجربة)');
  await reports.getByRole('button', { name: 'افتح مطالبة' }).click();
  await expect(staff.getByText('مفيش بلاغات مستنية')).toBeVisible();
  // The agreement of the seeded texts has no clause, so there is nothing to press.
  await expect(staff.getByText(/كشف الهوية مقفول/)).toBeVisible();
  await expect(staff.getByRole('button', { name: 'اكشف هوية العميل للمالك' })).toHaveCount(0);
  await shot(staff, 'staff-claim-locked');

  await fetch('http://127.0.0.1:54321/__test/reveal-clause');
  await staff.reload();
  await staff.getByRole('button', { name: 'اكشف هوية العميل للمالك' }).click();
  await shot(staff, 'staff-claim-reveal');
  await staff.getByRole('button', { name: 'أيوه، اكشفها' }).click();
  await expect(staff.getByText('هوية العميل اتكشفت للمالك')).toBeVisible();

  await owner.goto('/owner/protections');
  await expect(owner.getByRole('heading', { name: /بيانات العميل/ })).toBeVisible();
  await expect(owner.getByText('مدار راجعت اعتراضك، والحماية مستمرة.')).toBeVisible();
  await expectAccessible(owner);
  await expectNoSidewaysScroll(owner);
  await shot(owner, 'owner-reveal-phone');

  // D-139: the one who opened it cannot withdraw it, and another can.
  const withdraw = { name: 'اسحب المطالبة' };
  await expect(staff.getByRole('button', withdraw)).toHaveCount(0);
  const other = await (await owner.context().browser()!.newContext()).newPage();
  await staffPassesCode(other, '+201000000017');
  await staffSetsUpApp(other);
  await other.waitForURL((url) => !url.pathname.startsWith('/login'));
  await other.goto(`${STAFF}/claims`);
  await other.getByRole('button', withdraw).click();
  await other.getByLabel('سبب السحب').fill('اتفتحت بالغلط (تجربة)');
  await other.getByRole('button', withdraw).click();
  await expect(other.getByText('اتسحبت', { exact: true })).toBeVisible();
  await expect(other.getByLabel('سبب السحب')).toHaveCount(0);

  // By hand, by the request number, and withdrawn by the first: nothing is left open.
  const byHand = other.locator('section').filter({ hasText: 'فتح مطالبة من غير بلاغ' }).last();
  const requestNo = /LD-\d{4}-\d+/.exec((await other.locator('main').textContent())!)![0];
  await byHand.getByLabel('رقم الطلب').fill(requestNo);
  await byHand.getByLabel('السبب').fill('فتح من غير بلاغ (تجربة)');
  await byHand.getByRole('button', { name: 'افتح مطالبة' }).click();
  await expect(other.getByText('مفتوحة', { exact: true })).toBeVisible();
  await expect(byHand.getByLabel('رقم الطلب')).toHaveValue('');
  await staff.reload();
  await staff.getByRole('button', withdraw).click();
  await staff.getByLabel('سبب السحب').fill('اتفتحت للتجربة');
  await staff.getByRole('button', withdraw).click();
  await expect(staff.getByText('اتسحبت', { exact: true })).toHaveCount(2);

  expect(theirs.filter((p) => !/401/.test(p))).toEqual([]);
  await other.context().close();
  await staff.context().close();
  await owner.setViewportSize({ width: 1280, height: 860 });
}

/** An owner is named, or found in an advert, and becomes a property only after agreeing. */
async function referralsAndAdverts(page: Page, staff: Page) {
  const owner = '01223334444';
  const refer = async (referrer: string, phone: string) => {
    await page.goto('/refer');
    await page.getByLabel('النوع', { exact: true }).selectOption('warehouse');
    await page.getByLabel('المنطقة', { exact: true }).selectOption('10th-of-ramadan');
    await expect(page.getByLabel('للإيجار ولا للبيع')).toHaveValue('');
    await page.getByLabel('للإيجار ولا للبيع').selectOption('rent');
    await page.getByLabel('اسم المالك').fill('مالك مرشّح تجربة');
    await page.getByLabel('موبايل المالك').fill(owner);
    await page.getByLabel('الاسم', { exact: true }).fill(referrer);
    await page.getByLabel('رقم الموبايل (عليه واتساب)').fill(phone);
    await page.getByRole('checkbox', { name: /موافق على/ }).check();
    const send = page.getByRole('button', { name: 'ابعت الترشيح' });
    // Not before the referrer says that the owner knows.
    await expect(send).toBeDisabled();
    await page.getByRole('checkbox', { name: 'المالك يعلم إني بديكم رقمه' }).check();
    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
    await send.click();
    await expect(page.getByText('طلبك وصل')).toBeVisible();
  };
  await refer('مرشّح تجربة', '01098765432');
  await page.setViewportSize({ width: 390, height: 844 });
  // A phone visitor finds the form from the home page.
  await page.goto('/');
  await page.getByRole('link', { name: 'رشّح عقار' }).click();
  await page.waitForURL(/\/refer$/);
  await expectNoSidewaysScroll(page);
  await shot(page, 'refer-phone');
  // The same owner again: the visitor is told the same thing.
  await refer('مرشّح تاني تجربة', '01098765433');
  await page.setViewportSize({ width: 1280, height: 860 });

  await staff.goto(`${STAFF}/inbox`);
  const referrals = staff.getByRole('list', { name: 'الترشيحات' });
  await expect(referrals.getByRole('listitem')).toHaveCount(1);
  const said = referrals.getByLabel('المالك قال إيه');
  await expect(said).toHaveValue('');
  await referrals.getByRole('button', { name: 'سجّل' }).click();
  await expect(referrals.getByText('جديد', { exact: true })).toBeVisible();
  await said.selectOption('agreed');
  await referrals.getByRole('button', { name: 'سجّل' }).click();
  await expect(referrals.getByText('المالك وافق')).toBeVisible();
  await expectAccessible(staff);
  await shot(staff, 'staff-referral', 'الترشيحات');

  // D-61, D-65: while the referral waits, its owner is not added by hand, and neither of the two
  // sources that only a record gives can be picked.
  await staff.goto(`${STAFF}/collect`);
  await expect(
    staff.getByLabel('جه منين').getByRole('option', { name: /ترشيح|خارجي/ }),
  ).toHaveCount(0);
  await staff.getByLabel('النوع').selectOption({ label: 'مخزن' });
  await staff.getByLabel('المنطقة').selectOption({ label: 'العاشر من رمضان' });
  await staff.getByLabel('الاسم', { exact: true }).fill('مخزن بالإيد تجربة');
  await staff.getByLabel('المساحة (م²)', { exact: true }).fill('700');
  await staff.getByLabel('اسم المالك').fill('مالك تجربة');
  await staff.getByLabel('موبايل المالك').fill(owner);
  await staff.getByLabel(/قلت للمالك/).check();
  await staff.getByRole('button', { name: 'احفظ المسودة' }).click();
  await expect(staff.getByText('مدير المبيعات يقدر يشوفه ويكمّله')).toBeVisible();
  // Leaving a filled form asks first.
  staff.once('dialog', (dialog) => void dialog.accept());
  await staff.goto(`${STAFF}/inbox`);

  await referrals.getByRole('link', { name: 'ضيفه عقار' }).click();
  await staff.waitForURL(/\/collect\?/);
  const form = staff.url();
  await expect(staff.getByLabel('اسم المالك')).toHaveValue('مالك مرشّح تجربة');
  await staff.getByLabel('الاسم', { exact: true }).fill('مخزن من ترشيح تجربة');
  await staff.getByLabel('المساحة (م²)', { exact: true }).fill('700');
  await staff.getByLabel(/قلت للمالك/).check();
  await staff.getByRole('button', { name: 'احفظ المسودة' }).click();
  await staff.waitForURL(/\/properties\/[0-9a-f-]{36}$/);
  await expect(staff.getByRole('heading', { level: 1 })).toHaveText('مخزن من ترشيح تجربة');
  // The source is not one to be chosen again, and a change needs a choice.
  await staff.getByRole('button', { name: 'اطلب تغيير المصدر' }).click();
  const change = staff.getByRole('dialog');
  await expect(change.getByLabel('المصدر الجديد')).toHaveValue('');
  await change.getByLabel('السبب').fill('سبب تجربة');
  await change.getByRole('button', { name: 'ابعت الطلب' }).click();
  await expect(change.getByLabel('المصدر الجديد')).toHaveAttribute('aria-invalid', 'true');
  // Going back to the form adds nothing a second time.
  await staff.goto(form);
  await expect(staff.getByText('أو اتضاف قبل كده')).toBeVisible();
  await expect(staff.getByRole('button', { name: 'احفظ المسودة' })).toHaveCount(0);

  await staff.goto(`${STAFF}/collect`);
  await staff.getByRole('button', { name: 'ضيف إعلان' }).click();
  await staff.getByLabel('النوع').last().selectOption('warehouse');
  await staff.getByLabel('المنطقة').last().selectOption({ label: 'العاشر من رمضان' });
  await staff.getByLabel('شفته فين').fill('جروب تجربة');
  await staff.getByLabel('لينك الإعلان (لو فيه)').fill('https://example.com/advert');
  await staff.getByLabel('رقم المالك (لو معروف)').fill('01555556666');
  await staff.getByRole('button', { name: 'ضيف إعلان' }).click();
  const adverts = staff.getByRole('list', { name: 'إعلانات من برّه' });
  await expect(adverts.getByRole('listitem')).toHaveCount(1);
  await expectAccessible(staff);
  await expectNoSidewaysScroll(staff);
  await shot(staff, 'staff-adverts', 'إعلانات من برّه');
  await adverts.getByLabel('المالك قال إيه').selectOption('refused');
  await adverts.getByRole('button', { name: 'سجّل' }).click();
  await expect(staff.getByText('01555556666')).toHaveCount(0);
  await staff.getByText('خلصت', { exact: true }).click();
  await expect(staff.getByText('المالك رفض')).toBeVisible();

  // The same two places in English, on every width.
  await speakEnglish(staff.context());
  for (const path of ['/inbox', '/collect']) {
    for (const width of [390, 768, 1440]) {
      await staff.setViewportSize({ width, height: 900 });
      await staff.goto(STAFF + path);
      const list = staff.getByText(path === '/inbox' ? 'Referrals' : 'Adverts found elsewhere');
      await expect(list.first()).toBeVisible();
      await staff.waitForLoadState('networkidle');
      await expectNoSidewaysScroll(staff);
    }
    await expectAccessible(staff);
  }
}

/**
 * Largest Contentful Paint of a first visit: nothing cached, a slowed processor, and the network
 * figures Lighthouse uses for a slow 4G phone. A laboratory figure: the server is on this machine,
 * so it does not include the distance to a real one.
 */
async function largestPaint(browser: Browser, path: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: 1_600_000 / 8,
    uploadThroughput: 750_000 / 8,
  });
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(path, { waitUntil: 'load' });
  const took = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let last = 0;
        new PerformanceObserver((list) => {
          last = list.getEntries().at(-1)!.startTime;
        }).observe({ type: 'largest-contentful-paint', buffered: true });
        // A later, larger element replaces the figure. A second of quiet is enough to see it.
        setTimeout(() => resolve(Math.round(last)), 1000);
      }),
  );
  await context.close();
  expect(took, 'a paint was recorded').toBeGreaterThan(0);
  return took;
}

test('a listing goes public with its photo, and leaves when it is paused', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(420_000);
  const staff = await (await browser.newContext()).newPage();
  const problems = watchConsole(staff);
  await staffPassesCode(staff, '+201000000012');
  await staffSetsUpApp(staff);
  await staff.waitForURL((url) => !url.pathname.startsWith('/login'));

  // A photo of the property, taken through the same upload as any paper.
  await staff.goto(`${STAFF}/properties/${DEMO_VERIFIED}`);
  // A drawing of a street stands in for a photograph of the building.
  await page.goto('/');
  const photo = await page.locator('section svg').first().screenshot({ type: 'jpeg' });
  await expect(staff.getByRole('heading', { level: 1 })).toBeVisible();
  await staff
    .locator('input[type=file]')
    .last()
    .setInputFiles({ name: 'front.jpg', mimeType: 'image/jpeg', buffer: photo });
  await staff.getByRole('button', { name: 'جهّز للنشر' }).click();
  await staff.getByRole('button', { name: /^ضيف صورة 1/ }).click();
  await expect(staff.getByRole('img', { name: 'صورة العرض 1' })).toBeVisible();
  await expectAccessible(staff);
  await expect
    .poll(() =>
      staff
        .getByRole('img', { name: 'صورة العرض 1' })
        .evaluate((i: HTMLImageElement) => i.naturalWidth),
    )
    .toBeGreaterThan(0);
  await shot(staff, 'staff-listing', 'العرض على الموقع');

  // BR-70: nothing is advertised before the owner's answer is recorded.
  await expect(staff.getByText('مفيش رد من المالك متسجل')).toBeVisible();
  await staff.getByRole('button', { name: 'ابعت للمالك' }).click();
  await expect(staff.getByText('اتبعتت ومستنية رد المالك')).toBeVisible();
  await staff.getByRole('button', { name: 'سجّل رد بالتليفون' }).click();
  const answer = staff.getByRole('dialog');
  await answer.getByRole('button', { name: 'سجّل', exact: true }).click();
  await expect(answer.locator('[aria-invalid="true"]')).toHaveCount(2);
  await answer.getByLabel('رد المالك').selectOption('verbal');
  await answer.getByLabel('اللي حصل').fill('وافق في مكالمة تجربة');
  await expectAccessible(staff);
  await answer.getByRole('button', { name: 'سجّل', exact: true }).click();
  await expect(staff.getByText('بالكلام بس')).toBeVisible();
  await expect(staff.getByText('مفيش رد من المالك متسجل')).toHaveCount(0);
  await shot(staff, 'staff-consent', 'موافقة المالك');

  await staff.getByRole('button', { name: 'انشر', exact: true }).click();
  const confirmation = staff.getByRole('dialog');
  await expect(confirmation.getByRole('button', { name: 'انشر', exact: true })).toBeDisabled();
  await expect(confirmation.getByRole('img', { name: 'صورة 1 بالكامل' })).toBeVisible();
  await confirmation.getByRole('checkbox').check();
  await shot(staff, 'staff-publish');
  await confirmation.getByRole('button', { name: 'انشر', exact: true }).click();
  await expect(staff.getByText('منشور', { exact: true })).toBeVisible();
  const href = await staff.getByRole('link', { name: 'افتح صفحته' }).getAttribute('href');
  expect(problems).toEqual([]);

  // The visitor, who is not signed in.
  const visitor = watchConsole(page);
  await page.goto('/');
  await shot(page, 'home');
  await page.getByRole('radio', { name: /^صناعي/ }).check({ force: true });
  await page.getByRole('button', { name: 'دوّر' }).click();
  await expect.poll(() => loaded(page)).toBe(true);
  await shot(page, 'results');
  await page.locator(`a[href="${href}"]`).first().click();
  await page.waitForURL(`**${href}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('للبيع');
  const picture = page.getByRole('img', { name: 'صورة 1 من 1' });
  await expect(picture).toBeVisible();
  await expect
    .poll(() => picture.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0);
  const source = (await picture.getAttribute('src'))!;
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);
  expect(visitor).toEqual([]);
  await shot(page, 'listing');
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(page);
  await shot(page, 'listing-phone');
  await page.goto('/');
  await expectNoSidewaysScroll(page);
  await shot(page, 'home-phone');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(href!);

  // Nothing private, anywhere a search engine or a shared link reads.
  for (const path of [href!, '/', '/listings', '/sitemap.xml']) {
    const body = await (await request.get(path)).text();
    for (const secret of PRIVATE_FACTS) expect(body, path).not.toContain(secret);
  }
  const html = await (await request.get(href!)).text();
  expect(html).toContain('application/ld+json');
  expect(html).toContain('rel="canonical"');
  expect(html).toContain(`property="og:image" content="http://localhost:4300${source}"`);
  expect(await (await request.get('/sitemap.xml')).text()).toContain(href);
  expect((await request.get('/listings/never-was-here')).status()).toBe(404);

  // Release gate (docs/14 §7): the pages a visitor lands on, on a phone over simulated 4G.
  for (const path of ['/', '/listings', href!]) {
    const took = await largestPaint(browser, path);
    process.stdout.write(`LCP ${path === href ? '/listings/{ref}' : path}: ${took} ms\n`);
    expect(took, path).toBeLessThan(2500);
  }

  await askAndAnswer(browser, page, href!);
  await page.goto(href!);

  await staff.getByRole('button', { name: 'وقّف العرض' }).click();
  await expect(staff.getByText('موقوف', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('العقار ده مش متاح دلوقتي');
  expect((await request.get(source)).status()).toBe(404);
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain(href);

  await referralsAndAdverts(page, staff);
  await dealOnTheListing(browser, page, staff, href!);
});

/** BR-22 to BR-59: an agreement becomes a deal, and a sale that completes closes the property. */
async function dealOnTheListing(browser: Browser, page: Page, staff: Page, href: string) {
  // The step before this one read the screens in English.
  await staff.context().clearCookies({ name: '__Host-madar-lang' });
  // On sale again, so that the reservation is seen by a visitor.
  await staff.goto(`${STAFF}/properties/${DEMO_VERIFIED}`);
  await staff.getByRole('button', { name: 'انشر', exact: true }).click();
  const publish = staff.getByRole('dialog');
  await publish.getByRole('checkbox').check();
  await publish.getByRole('button', { name: 'انشر', exact: true }).click();
  await expect(staff.getByText('منشور', { exact: true })).toBeVisible();

  await staff.goto(`${STAFF}/inbox`);
  await staff
    .getByRole('table', { name: 'صندوق الوارد' })
    .getByRole('row', { name: /عميل تجربة/ })
    .getByRole('link')
    .click();
  await staff.getByRole('button', { name: 'سجّل اتفاق موثق' }).click();
  const record = staff.getByRole('dialog');
  await record.getByRole('button', { name: 'احفظ الاتفاق' }).click();
  await expect(record.locator('[aria-invalid="true"]').first()).toBeVisible();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  await record.getByLabel('قيمة البيع (جنيه)').fill('٩٠,٠٠٠,٠٠٠');
  await record.getByLabel('تاريخ موافقة العميل').fill(today);
  await record.getByLabel('تاريخ موافقة المالك').fill(today);
  await record.getByLabel('تاريخ الرسالة').fill(today);
  await record.getByLabel('نص الرسالة').fill('رسالة تجربة: الطرفين وافقوا على البيع بالمبلغ ده');
  await expectAccessible(staff);
  await shot(staff, 'staff-agreement');
  await record.getByRole('button', { name: 'احفظ الاتفاق' }).click();
  await expect(record).toBeHidden();
  await staff.getByRole('button', { name: 'افتح صفقة' }).click();
  await staff.getByRole('link', { name: /^DEAL-/ }).click();
  await expect(staff.getByText('اتفاق مبدئي').first()).toBeVisible();
  await expect(staff.getByText('محجوز', { exact: true })).toBeVisible();

  await page.goto(href);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('العقار ده مش متاح دلوقتي');

  await staff.getByRole('button', { name: 'انقلها للتوثيق' }).click();
  await expect(staff.getByText('قيد التوثيق').first()).toBeVisible();
  await expectAccessible(staff);
  await shot(staff, 'staff-deal');
  await staff.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(staff);
  await shot(staff, 'staff-deal-phone');
  await staff.setViewportSize({ width: 1280, height: 860 });
  await staff.goto(`${STAFF}/deals`);
  await expect(staff.getByRole('table', { name: 'الصفقات' })).toContainText('عميل تجربة');
  await expectAccessible(staff);
  await shot(staff, 'staff-deals');
  await staff.getByRole('table', { name: 'الصفقات' }).getByRole('link').first().click();

  // BR-24: whoever runs the deal is told why they cannot confirm it.
  await expect(staff.getByText(/إنت مسؤول الصفقة|التأكيد من شخص/)).toBeVisible();
  const file = (name: string) => ({
    name: `${name}.pdf`,
    mimeType: 'application/pdf',
    buffer: pdf(`DEMO ${name}`),
  });
  await staff.getByLabel('ارفع العقد').setInputFiles(file('contract'));
  await staff.getByLabel('قيمة البيع النهائية على العقد (جنيه)').fill('90,000,000');
  await staff.getByLabel('راجعت القيمة على العقد').check();
  await staff.getByRole('button', { name: 'سجّل النسخة' }).click();
  await expect(staff.getByText('نسخة 1', { exact: true })).toBeVisible();
  await staff.getByLabel('ارفع إثبات الدفع').setInputFiles(file('payment'));
  await staff.getByLabel('مبلغ أول دفعة (جنيه)').fill('9,000,000');
  await staff.getByLabel('تاريخ الدفع').fill(today);
  await staff.getByRole('button', { name: 'سجّل الإثبات' }).click();
  await expect(staff.getByRole('button', { name: 'إثبات تاني' })).toBeVisible();
  // T1: 1.25% of 90,000,000 on the client Madar brought; the owner only agreed by word.
  await expect(staff.getByText('1.25% من قيمة العقد')).toBeVisible();
  await expect(staff.getByText('1,125,000').first()).toBeVisible();
  await expect(staff.getByText('مفيش اتفاق مع المالك بالكود أو برسالة أو على ورق.')).toBeVisible();
  await expectAccessible(staff);
  await shot(staff, 'staff-deal-papers');
  await shot(staff, 'staff-deal-commission', 'سطور العمولة');

  const second = await (await browser.newContext()).newPage();
  await staffPassesCode(second, '+201000000014');
  await staffSetsUpApp(second);
  await second.waitForURL((url) => !url.pathname.startsWith('/login'));
  await second.goto(staff.url());
  const confirm = second.getByRole('button', { name: 'أكّد اكتمال الصفقة' });
  await expect(confirm).toBeVisible();
  await expectAccessible(second);
  await shot(second, 'staff-deal-confirm');
  await confirm.click();
  await expect(second.getByText('مكتملة').first()).toBeVisible();
  await expect(second.getByText('العقار اتباع', { exact: false })).toBeVisible();
  await shot(second, 'staff-deal-completed');
  await second.context().close();
  await collectCommission(browser, file, today);

  // The manager's dashboard, with the adverts that only managers type in.
  await staff.goto(`${STAFF}/sales`);
  const adverts = staff.locator('section').filter({ hasText: 'مصاريف الإعلانات' }).last();
  await adverts.getByLabel('المبلغ بالجنيه').fill('15,000');
  await adverts.getByRole('button', { name: 'احفظ' }).click();
  await expect(adverts.getByText('15,000')).toBeVisible();
  // Another month starts from its own figures: nothing of this one is left in the form.
  const period = staff.getByLabel('الفترة');
  const thisMonth = await period.inputValue();
  await period.selectOption({ index: 1 });
  await expect(adverts.getByText('15,000')).toHaveCount(0);
  await expect(adverts.getByLabel('المبلغ بالجنيه')).toHaveValue('');
  await period.selectOption(thisMonth);
  await expect(adverts.getByText('15,000')).toBeVisible();
  await expectAccessible(staff);
  await staff.locator('main').evaluate((main) => main.scrollTo(0, 0));
  await shot(staff, 'staff-sales');
  await shot(staff, 'staff-sales-money', 'التحويل');
  await shot(staff, 'staff-sales-adverts', 'مصاريف الإعلانات');
  await shot(staff, 'staff-sales-people', 'لكل موظف');
  await staff.goto(`${STAFF}/`);
  await expect(staff.getByRole('heading', { name: 'أرقام آخر 7 أيام' })).toBeVisible();
  await expect(staff.getByRole('heading', { name: 'الطلبات المفتوحة فين' })).toBeVisible();
  await expectAccessible(staff);
  await shot(staff, 'home-manager');
  await shot(staff, 'home-manager-map', 'الطلبات المفتوحة فين');
  await staff.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(staff);
  await shot(staff, 'home-manager-phone');
  await staff.setViewportSize({ width: 1280, height: 860 });
  await staff.goto(`${STAFF}/protections`);
  await expect(staff.getByRole('table', { name: 'الحماية' })).toContainText('سارية');
  await expectAccessible(staff);
  await shot(staff, 'protections');
  await staff.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(staff);
  await shot(staff, 'protections-phone');
  await staff.setViewportSize({ width: 1280, height: 860 });
  await staff.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(staff);
  await shot(staff, 'staff-sales-phone');
  await staff.setViewportSize({ width: 1280, height: 860 });

  await staff.goto(`${STAFF}/properties/${DEMO_VERIFIED}`);
  await expect(staff.getByText('اتباع', { exact: true }).first()).toBeVisible();
  await expect(staff.getByRole('button', { name: 'انشر', exact: true })).toBeHidden();
  await expect(staff.getByRole('button', { name: 'ابعت للمالك' })).toHaveCount(0);
  await shot(staff, 'staff-property-sold');
  await page.goto(href);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('العقار ده مش متاح دلوقتي');
}

/** BR-40, BR-55: finance approves the client's line with the contract in view, and takes money. */
async function collectCommission(
  browser: Browser,
  file: (name: string) => { name: string; mimeType: string; buffer: Buffer },
  today: string,
) {
  const finance = await (await browser.newContext()).newPage();
  const problems = watchConsole(finance);
  await staffPassesCode(finance, '+201000000015');
  await staffSetsUpApp(finance);
  await finance.waitForURL((url) => !url.pathname.startsWith('/login'));
  await finance.goto(`${STAFF}/commissions`);
  const lines = finance.getByRole('table', { name: 'العمولات والتحصيل' });
  await expect(lines.getByRole('link')).toHaveCount(1);
  await expectAccessible(finance);
  await shot(finance, 'staff-commissions');
  await lines.getByRole('link').click();

  const approve = finance.getByRole('button', { name: 'اعتمد', exact: true });
  await expect(approve).toBeDisabled();
  await finance.getByLabel('العقد اتمضى في جلسة مدار كانت ماسكاها').check();
  await finance.getByLabel('العقد فيه بند عمولة مدار').check();
  await expectAccessible(finance);
  await shot(finance, 'staff-commission-approve', 'سطور العمولة');
  await approve.click();
  await expect(finance.getByText('مستحقة', { exact: true })).toBeVisible();

  await finance.getByRole('button', { name: 'سجّل تحصيل' }).click();
  await finance.getByLabel('ارفع إثبات تحصيل').setInputFiles(file('receipt'));
  await finance.getByLabel('المبلغ بالجنيه').fill('500,000');
  await finance.getByLabel('تاريخ الدفع').fill(today);
  await finance.getByLabel('طريقة الدفع').fill('تحويل بنكي تجريبي');
  await finance.getByLabel('رقم الفاتورة الإلكترونية').fill('DEMO-INV-1');
  await finance.getByRole('button', { name: 'احفظ التحصيل' }).click();
  await expect(finance.getByText('اتحصل جزء', { exact: true })).toBeVisible();
  await expectAccessible(finance);
  await shot(finance, 'staff-commission-collected', 'سطور العمولة');
  // The finance home: what waits for approval and collection.
  const dealPage = finance.url();
  await finance.goto(`${STAFF}/`);
  await expect(finance.getByRole('heading', { name: 'معتمدة ولسه ما اتحصلتش' })).toBeVisible();
  await expectAccessible(finance);
  await shot(finance, 'home-finance');
  await finance.goto(dealPage);
  // Specification 1.3: what the deal brought and what it cost, entered by finance.
  await finance.getByLabel('نوع التكلفة').selectOption({ label: 'انتقالات' });
  const economics = finance.locator('section').filter({ hasText: 'المساهمة' });
  await economics.getByLabel('قيمة التكلفة (جنيه)').fill('2,500');
  await economics.getByLabel('ملاحظة').fill('تاكسي تجريبي');
  await economics.getByRole('button', { name: 'ضيف تكلفة' }).click();
  await expect(economics.getByText('تاكسي تجريبي')).toBeVisible();
  await expectAccessible(finance);
  await shot(finance, 'staff-deal-economics', 'اقتصاديات الصفقة');
  // D-12: the facts for incentives leave as a file, and finance enters no advert spend.
  await finance.goto(`${STAFF}/sales`);
  await expect(finance.getByRole('table', { name: 'لكل موظف' })).toBeVisible();
  await expect(finance.getByRole('button', { name: 'احفظ' })).toHaveCount(0);
  const download = finance.waitForEvent('download');
  await finance.getByRole('button', { name: 'نزّل حركة التحصيل' }).click();
  const chunks = await (await download).createReadStream();
  let csv = '';
  for await (const chunk of chunks) csv += String(chunk);
  expect(csv.startsWith('\uFEFF"تاريخ الدفع"')).toBe(true);
  expect(csv).toContain('"500000"');
  await finance.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(finance);
  expect(problems).toEqual([]);
  await finance.context().close();
}
