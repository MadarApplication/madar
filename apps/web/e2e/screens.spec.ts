import { expect, type Page, test } from '@playwright/test';
import {
  expectAccessible,
  expectNoSidewaysScroll,
  openReady,
  speakEnglish,
  STAFF,
  watchConsole,
} from './helpers.ts';

/**
 * The core screens with invented data. Every change stays in the open page, so the tests may run
 * beside each other, and a page that is loaded again starts from the beginning.
 */
test.describe.configure({ mode: 'parallel' });

const DEAL = '/design/deals/DEMO-DEAL-2026-0000';
/** Each screen as it opens, and once more with a record open beside it. */
const SCREENS = [
  '/design/today',
  '/design/inbox?request=DEMO-LD-2026-000373',
  '/design/inbox?view=table&request=DEMO-LD-2026-000373',
  '/design/viewings?viewing=DEMO-VW-2026-000082',
  '/design/viewings?view=week',
  '/design/properties?property=DEMO-PROP-2026-001002',
  '/design/deals',
  '/design/documents',
  `${DEAL}18`,
];

for (const lang of ['ar', 'en'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`every core screen is accessible, ${lang}, ${theme}`, async ({ page, context }) => {
      test.setTimeout(120_000);
      if (lang === 'en') await speakEnglish(context);
      const problems = watchConsole(page);
      for (const path of SCREENS) {
        const url = new URL(path, STAFF);
        if (theme === 'dark') url.searchParams.set('theme', 'dark');
        await page.goto(url.href);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('h1')).toBeVisible();
        // At the top on a wide screen, above the content on a phone.
        const mark = page.getByText(lang === 'ar' ? 'بيانات تجريبية' : 'Demo data');
        await expect(mark.filter({ visible: true })).toHaveCount(1);
        // The layouts are the same in the dark, so the one between a phone and a desk is left out.
        for (const width of theme === 'dark' ? [390, 1440] : [390, 900, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await expectAccessible(page);
        }
      }
      expect(problems).toEqual([]);
    });
  }

  test(`no core screen is wider than its window from 360 to 1920 pixels, ${lang}`, async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    if (lang === 'en') await speakEnglish(context);
    for (const path of SCREENS) {
      await page.goto(STAFF + path);
      await page.waitForLoadState('networkidle');
      for (const width of [360, 390, 768, 859, 860, 1024, 1179, 1180, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await expectNoSidewaysScroll(page);
      }
    }
  });
}

test('the menu of a demo leads only to other demos', async ({ page }) => {
  await openReady(page, `${STAFF}/design/inbox`);
  const links = await page
    .getByRole('navigation', { name: 'القائمة الرئيسية' })
    .getByRole('link')
    .evaluateAll((all) => all.map((a) => a.getAttribute('href')));
  expect(links.length).toBeGreaterThan(0);
  for (const href of links) expect(href).toMatch(/^\/design\//);
});

const lane = (page: Page, title: string) => page.getByRole('region', { name: title, exact: true });
const cardMenu = (page: Page, name: string) =>
  page.getByRole('button', { name: `إجراءات ${name}` });

test('on a phone the stages take turns, and a record covers the board', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openReady(page, `${STAFF}/design/inbox`);
  const first = page.getByRole('heading', { name: 'تعبئة وتغليف' });
  await expect(first).toBeVisible();
  await page.getByRole('radio', { name: /^تم التواصل/ }).press('Space');
  await expect(first).toBeHidden();
  const opener = page.getByRole('button', { name: 'موزع مياه', exact: true });
  await opener.click();
  const record = page.getByRole('dialog', { name: 'موزع مياه' });
  await expect(record.getByRole('button', { name: /انقله لـ«مؤهل»/ })).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(record).toBeHidden();
  await expect(opener).toBeFocused();
});

test('a request moves one stage with a note, and the focus stays on it', async ({ page }) => {
  await openReady(page, `${STAFF}/design/inbox`);
  await cardMenu(page, 'موزع مياه').press('Enter');
  await page.getByRole('menuitem', { name: 'انقله لـ«مؤهل»' }).press('Enter');
  const window = page.getByRole('dialog', { name: 'نقل لـ«مؤهل»' });
  await expectAccessible(page);
  await window.getByRole('button', { name: 'انقل الطلب' }).click();
  await expect(window.getByText('اكتب اللي حصل')).toBeVisible();
  await window.getByLabel('ملاحظة').fill('الميزانية مناسبة');
  await window.getByRole('button', { name: 'انقل الطلب' }).click();
  await expect(window).toBeHidden();
  await expect(lane(page, 'مؤهل').getByRole('heading', { name: 'موزع مياه' })).toBeVisible();
  await expect(cardMenu(page, 'موزع مياه')).toBeFocused();
});

test('a call is logged with the next follow-up, and the stage stays', async ({ page }) => {
  await openReady(page, `${STAFF}/design/inbox`);
  const card = lane(page, 'تم التواصل').locator('article').filter({ hasText: 'موزع مياه' });
  await expect(card).toContainText('متأخرة 3 أيام');
  await cardMenu(page, 'موزع مياه').press('Enter');
  await page.getByRole('menuitem', { name: 'سجّل مكالمة أو ملاحظة' }).press('Enter');
  const window = page.getByRole('dialog', { name: 'تسجيل مكالمة أو ملاحظة' });
  await expectAccessible(page);
  await window.getByRole('button', { name: 'سجّل' }).click();
  await expect(window.getByText('اكتب اللي حصل')).toBeVisible();
  await window.getByLabel('حصل إيه؟').fill('هيرد بعد ما يشوف شريكه');
  await window.getByRole('button', { name: 'سجّل' }).click();
  await expect(window).toBeHidden();
  await expect(card).toContainText('بعد يومين');
  await expect(cardMenu(page, 'موزع مياه')).toBeFocused();
  await card.getByRole('button', { name: 'موزع مياه', exact: true }).click();
  await expect(page.getByText('مكالمة: هيرد بعد ما يشوف شريكه')).toBeVisible();
});

test('a blocked move says which rule stops it', async ({ page }) => {
  await openReady(page, `${STAFF}/design/inbox`);
  // Nobody is in charge yet.
  await cardMenu(page, 'تعبئة وتغليف').click();
  const first = page.getByRole('menuitem', { name: 'انقله لـ«تم التواصل»' });
  await expect(first).toBeDisabled();
  await expect(first).toContainText('لازم يتسلّم لمسؤول الأول');
  await page.keyboard.press('Escape');
  // BR-17: no attendance before the acknowledgment.
  await cardMenu(page, 'معرض مطابخ').click();
  const second = page.getByRole('menuitem', { name: 'انقله لـ«تمت المعاينة»' });
  await expect(second).toBeDisabled();
  await expect(second).toContainText('قبل ما الإقرار يكتمل');
  await expectAccessible(page);
});

test('a dragged card asks the same question as the menu, and a closed stage answers why', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openReady(page, `${STAFF}/design/inbox`);
  const card = page.locator('li').filter({ has: page.getByRole('heading', { name: 'خردوات' }) });
  await card.dragTo(lane(page, 'مؤهل'));
  const window = page.getByRole('dialog', { name: 'نقل لـ«مؤهل»' });
  await expect(window).toBeVisible();
  await window.getByRole('button', { name: 'رجوع' }).click();
  // Nothing has moved until the window is answered.
  await expect(lane(page, 'تم التواصل').getByRole('heading', { name: 'خردوات' })).toBeVisible();

  const from = (await card.boundingBox())!;
  const to = (await lane(page, 'معاينة محددة').boundingBox())!;
  await page.mouse.move(from.x + 90, from.y + 60);
  await page.mouse.down();
  await page.mouse.move(to.x + 90, from.y + 60, { steps: 8 });
  await expect(page.getByText('خطوة خطوة: اللي عليها الدور «مؤهل».')).toBeVisible();
  await page.mouse.up();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('several requests are handed over at once from the table', async ({ page }) => {
  await openReady(page, `${STAFF}/design/inbox?who=nobody&view=table`);
  const table = page.getByRole('table', { name: 'الطلبات' });
  await expect(table.getByRole('row')).toHaveCount(6);
  await table.getByRole('checkbox', { name: 'تعبئة وتغليف' }).check();
  await table.getByRole('checkbox', { name: 'مصنع عصائر' }).check();
  await page.getByRole('button', { name: 'سلّمهم لمسؤول' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'سلّم', exact: true }).click();
  // They leave this list, because it shows only those that nobody has.
  await expect(table.getByRole('row')).toHaveCount(4);
});

test('attendance needs the right code and a complete acknowledgment', async ({ page }) => {
  await openReady(page, `${STAFF}/design/viewings`);
  const panel = page.getByRole('dialog', { name: 'محل ببدروم' });
  await page.getByRole('button', { name: 'محل ببدروم' }).click();
  await panel.getByRole('button', { name: /سجّل الحضور/ }).click();
  const window = page.getByRole('dialog', { name: 'تسجيل الحضور' });
  const submit = window.getByRole('button', { name: 'سجّل الحضور' });
  const code = window.getByLabel('كود الحضور');
  await code.fill('111111');
  await submit.click();
  await expect(window.getByText('الكود مش مظبوط. اطلبه من العميل تاني.')).toBeVisible();
  await expectAccessible(page);
  await code.fill('٢٤٦٨١٠');
  await submit.click();
  await expect(window).toBeHidden();
  await expect(panel.getByText('تمت', { exact: true })).toBeVisible();

  // BR-17.
  await page.getByRole('button', { name: 'معرض ناصية بواجهة 18 متر' }).click();
  const blocked = page.getByRole('dialog', { name: 'معرض ناصية بواجهة 18 متر' });
  await expect(blocked).toBeVisible();
  await expect(blocked.getByRole('button', { name: /سجّل الحضور/ })).toHaveCount(0);
  await expect(blocked.getByRole('button', { name: /استكمل الإقرار/ })).toBeVisible();
});

test('the second review belongs to someone who did not add the property', async ({ page }) => {
  await openReady(page, `${STAFF}/design/properties?property=DEMO-PROP-2026-001011`);
  const own = page.getByRole('dialog', { name: 'مخزن بمبنى إداري' });
  await expect(own.getByText('إنت اللي ضفت العقار ده.')).toBeVisible();
  await expect(own.getByRole('button', { name: /اعتمد المراجعة التانية/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'مخزن بضلفتين، طريق بلبيس' }).click();
  const other = page.getByRole('dialog', { name: 'مخزن بضلفتين، طريق بلبيس' });
  // BR-30: these are here for the team, under their own heading.
  await expect(other.getByText('للفريق بس، مش بيظهر على الموقع')).toBeVisible();
  await other.getByRole('button', { name: /اعتمد المراجعة التانية/ }).click();
  const window = page.getByRole('dialog', { name: 'اعتماد المراجعة التانية' });
  await window.getByRole('button', { name: 'اعتمد' }).click();
  await expect(window.getByText('أكّد إنك راجعتهم')).toBeVisible();
  await expectAccessible(page);
  await window.getByRole('checkbox').check();
  await window.getByRole('button', { name: 'اعتمد' }).click();
  await expect(other.getByText('موثق', { exact: true })).toBeVisible();
  // Only now can it be published.
  await other.getByRole('button', { name: /انشره على الموقع/ }).click();
  await expect(other.getByText('منشور')).toBeVisible();
});

test('completion is confirmed by someone who does not run the deal', async ({ page }) => {
  await openReady(page, `${STAFF}/design/deals`);
  await page.getByRole('link', { name: /بيع مصنع أغذية/ }).click();
  await expect(page).toHaveURL(/DEMO-DEAL-2026-000018$/);
  await page.getByRole('button', { name: 'أكّد الاكتمال' }).click();
  const window = page.getByRole('dialog', { name: 'تأكيد اكتمال الصفقة' });
  await expectAccessible(page);
  await window.getByRole('button', { name: 'أكّد الاكتمال' }).click();
  await expect(page.getByText('مستنية اعتماد العمولة من المالية')).toBeVisible();
  // BR-43: whoever confirms does not approve.
  await expect(page.getByText('إنت اللي أكّدت الاكتمال')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  // BR-24: the same person runs this one.
  await openReady(page, `${STAFF}${DEAL}16`);
  await expect(page.getByText('إنت مسؤول الصفقة، فالتأكيد من شخص تاني')).toBeVisible();
  await expect(page.getByRole('button', { name: 'أكّد الاكتمال' })).toHaveCount(0);
});

test('a deal is cancelled only with a reason, and never after the approval', async ({ page }) => {
  await openReady(page, `${STAFF}${DEAL}19`);
  await page.getByRole('button', { name: 'إجراءات تانية' }).click();
  await page.getByRole('menuitem', { name: 'الغِ الصفقة' }).click();
  const window = page.getByRole('dialog', { name: 'إلغاء الصفقة' });
  await window.getByRole('button', { name: 'الغِ الصفقة' }).click();
  await expect(window.getByText('السبب مطلوب')).toBeVisible();
  await window.getByLabel('السبب').fill('المالك غيّر رأيه');
  await window.getByRole('button', { name: 'الغِ الصفقة' }).click();
  await expect(page.getByText('الصفقة اتلغت').first()).toBeVisible();
  await expect(page.getByText('المالك غيّر رأيه').first()).toBeVisible();
  // BR-25.
  await openReady(page, `${STAFF}${DEAL}15`);
  await expect(page.getByRole('button', { name: 'إجراءات تانية' })).toHaveCount(0);
});

test('the home shows the same figures as a picture and as a table', async ({ page }) => {
  await openReady(page, `${STAFF}/design/today`);
  await expect(page.getByRole('img', { name: /^60 طلب مفتوح/ })).toBeVisible();
  await page.getByRole('button', { name: 'جدول' }).first().click();
  const open = page.getByRole('table', { name: 'الطلبات المفتوحة بالمرحلة والمنطقة' });
  await expect(open.getByRole('row', { name: /جديد وتواصل/ })).toContainText('31');
  await page.getByRole('button', { name: 'جدول' }).click();
  await expectAccessible(page);

  const figures = page.getByLabel('الأرقام الأربعة');
  await expect(figures).toContainText('طلبات مؤهلة15');
  await page.getByText('آخر 30 يوم', { exact: true }).click();
  await expect(figures).toContainText('طلبات مؤهلة53');
  await expect(page).toHaveURL(/period=30/);

  // What waits for this person leads to the place where it is done.
  await page.getByRole('link', { name: /تأكيد اكتمال بيع مصنع أغذية/ }).click();
  await expect(page.getByRole('button', { name: 'أكّد الاكتمال' })).toBeVisible();
});

test('each door of the public home has its own questions @layout', async ({ page }) => {
  const problems = watchConsole(page);
  await openReady(page, `${STAFF}/design/home`);
  await expectNoSidewaysScroll(page);
  await expectAccessible(page);
  const search = page.getByRole('form', { name: 'بحث عن عقار' });
  const type = search.getByLabel('النوع');
  await expect(type.getByRole('option')).toHaveText(['كل الأنواع', 'مصنع', 'مخزن', 'أرض صناعية']);
  await expect(search.getByLabel('المساحة')).toBeVisible();

  await search.getByText('تجاري', { exact: true }).click();
  await expect(type.getByRole('option')).toHaveText(['كل الأنواع', 'محل', 'معرض', 'وحدة في مول']);
  await expect(search.getByLabel('المساحة')).toHaveCount(0);
  await search.getByLabel('عرض الواجهة').selectOption('10');
  await search.getByRole('button', { name: 'دوّر' }).click();
  const heading = page.getByRole('heading', { name: 'نتايج البحث: 1' });
  await expect(heading).toBeFocused();
  await expect(page.getByRole('article')).toHaveCount(1);

  await search.getByLabel('المنطقة').selectOption('مدينة نصر');
  await search.getByRole('button', { name: 'دوّر' }).click();
  await expect(page.getByText('مفيش عقار بالمواصفات دي دلوقتي')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'رشّح عقار' }).click();
  await expect(page.getByRole('dialog', { name: /رشّح عقار/ })).toBeVisible();
  await expectAccessible(page);
  expect(problems).toEqual([]);
});
