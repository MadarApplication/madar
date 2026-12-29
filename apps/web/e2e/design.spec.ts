import { expect, test } from '@playwright/test';
import {
  expectAccessible,
  expectNoSidewaysScroll,
  openReady,
  speakEnglish,
  STAFF,
  watchConsole,
} from './helpers.ts';

/** Nothing here logs in or writes, so these tests may run beside each other. */
test.describe.configure({ mode: 'parallel' });

const DESIGN = [
  '/design',
  '/design?part=controls',
  '/design?part=patterns',
  '/design?part=domain',
  '/design?part=screens',
  '/design/staff',
  '/design/staff?person=00000000-0000-4000-8000-000000000005',
];

for (const lang of ['ar', 'en'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`every part of the design system is accessible, ${lang}, ${theme}`, async ({
      page,
      context,
    }) => {
      test.setTimeout(90_000);
      if (lang === 'en') await speakEnglish(context);
      const problems = watchConsole(page);
      for (const path of DESIGN) {
        const url = new URL(path, STAFF);
        if (theme === 'dark') url.searchParams.set('theme', 'dark');
        await page.goto(url.href);
        await page.waitForLoadState('networkidle');
        const html = page.locator('html');
        await expect(html).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
        if (theme === 'dark') await expect(html).toHaveAttribute('data-theme', 'dark');
        for (const width of [390, 900, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await expectAccessible(page);
        }
      }
      expect(problems).toEqual([]);
    });
  }

  test(`nothing is wider than its screen from 360 to 1920 pixels, ${lang}`, async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    if (lang === 'en') await speakEnglish(context);
    // Both sides of the two widths where the layout changes, 860 and 1180.
    const widths = [360, 390, 768, 859, 860, 1024, 1179, 1180, 1440, 1920];
    for (const path of [...DESIGN, '/design/home', '/login', '/nothing-here']) {
      await page.goto(STAFF + path);
      await page.waitForLoadState('networkidle');
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await expectNoSidewaysScroll(page);
      }
    }
  });
}

test('the dark theme ends with the design pages, and nobody is offered it', async ({ page }) => {
  await openReady(page, `${STAFF}/design`);
  await page.getByRole('button', { name: 'الوضع الغامق' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // Measured from the page, so the numbers follow the theme.
  await expect(page.getByText('#E8EDF5 · 13.')).toBeVisible();
  await page.goto(`${STAFF}/login`);
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  await expect(page.getByRole('button', { name: 'الوضع الغامق' })).toHaveCount(0);
});

test('windows ask before losing what was typed, and give the focus back @layout', async ({
  page,
}) => {
  const problems = watchConsole(page);
  await openReady(page, `${STAFF}/design?part=controls`);

  const confirm = page.getByRole('button', { name: 'افتح تأكيد' });
  await confirm.click();
  const dialog = page.getByRole('dialog', { name: 'اعتماد عمولة المشتري' });
  // BR-40: the two confirmations never start ticked.
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  for (const box of await dialog.getByRole('checkbox').all()) await expect(box).not.toBeChecked();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(confirm).toBeFocused();

  // Opened from code, which is where the focus used to get lost.
  const open = page.getByRole('button', { name: 'افتح نموذج' });
  const form = page.getByRole('dialog', { name: 'منطقة جديدة' });
  await open.click();
  await expect(form.getByRole('heading', { name: 'منطقة جديدة' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(open).toBeFocused();

  await open.click();
  await form.getByLabel('الاسم').fill('السادس من أكتوبر');
  await page.keyboard.press('Escape');
  const question = page.getByRole('dialog', { name: 'فيه حاجات ماتحفظتش' });
  await expectAccessible(page);
  await question.getByRole('button', { name: 'كمّل كتابة' }).click();
  await expect(form.getByLabel('الاسم')).toHaveValue('السادس من أكتوبر');
  await page.keyboard.press('Escape');
  await question.getByRole('button', { name: 'اقفل من غير حفظ' }).click();
  await expect(form).toBeHidden();
  await expect(open).toBeFocused();

  // Saving never asks.
  await open.click();
  await form.getByLabel('الاسم').fill('تجربة');
  await page.keyboard.press('Enter');
  await expect(form).toBeHidden();
  await expect(page.getByText('دي تجربة، ومفيش حاجة اتسجلت')).toBeVisible();
  expect(problems).toEqual([]);
});

test('a list sorts, filters, pages, hides columns and selects', async ({ page }) => {
  await openReady(page, `${STAFF}/design?part=patterns`);
  const table = page.getByRole('table', { name: 'عقارات تجريبية' });
  const first = table.getByRole('row').nth(1);
  await expect(table.getByRole('row')).toHaveCount(6);
  await expect(first).toContainText('50,000,000');
  await expect(table.getByRole('columnheader', { name: 'السعر' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await table.getByRole('button', { name: 'السعر' }).click();
  await expect(first).toContainText('6,400,000');
  await page.getByRole('button', { name: 'التالي' }).click();
  await expect(table.getByRole('row')).toHaveCount(4);

  await page.getByRole('button', { name: 'النوع' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'محل' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'النوع: محل' })).toBeFocused();
  await expect(table.getByRole('row')).toHaveCount(3);

  await table.getByRole('checkbox').first().check();
  await expect(page.getByText('متعلّم على 2')).toBeVisible();
  await page.getByRole('button', { name: 'الأعمدة' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'المساحة' }).click();
  await page.keyboard.press('Escape');
  await expect(table.getByRole('columnheader', { name: 'المساحة' })).toHaveCount(0);

  await page.getByLabel('دوّر بالاسم أو الرقم المرجعي').fill('مصنع');
  await expect(page.getByText('مفيش عقار بالمواصفات دي')).toBeVisible();
  await page.getByRole('button', { name: 'شيل الفلاتر' }).last().click();
  await expect(table.getByRole('row')).toHaveCount(6);
});

test('the staff page holds a full team and gives the focus back to its row @layout', async ({
  page,
}) => {
  const problems = watchConsole(page);
  await openReady(page, `${STAFF}/design/staff`);
  const team = page.getByRole('table', { name: 'الموظفين الشغالين' });
  // The heading row, and the first page of twelve.
  await expect(team.getByRole('row')).toHaveCount(page.viewportSize()!.width < 860 ? 12 : 13);
  await expect(page.getByText('1 لـ 12 من 15')).toBeVisible();
  const search = page.getByLabel('دوّر بالاسم أو الرقم');
  await search.fill('ليلى');
  await expect(page.getByText('1 لـ 1 من 1')).toBeVisible();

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
  await expect(record).toBeHidden();
  await expect(open).toBeFocused();

  // Nobody changes their own account (D-26).
  await search.fill('سلمى');
  await page.getByRole('button', { name: 'افتح ملف سلمى تجربة' }).click();
  await expect(page.getByText('حد تاني من الإدارة العليا هو اللي يعدّله')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: /عدّل/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // An address someone typed badly still shows a list.
  await page.goto(`${STAFF}/design/staff?sort=salary&page=99&role=owner&person=nobody`);
  await expect(page.getByText('13 لـ 15 من 15')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('the sidebar keeps its size, and a phone has every section behind its menu', async ({
  page,
}) => {
  await openReady(page, `${STAFF}/design/staff`);
  const nav = page.getByRole('navigation', { name: 'القائمة الرئيسية' });
  await page.getByRole('button', { name: 'صغّر القائمة' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'وسّع القائمة' })).toBeVisible();
  await expect(nav).toBeVisible();
  expect((await nav.boundingBox())!.width).toBeLessThan(70);
  // Collapsed, a screen reader still has the name, and everyone else gets it on hover.
  await nav.getByRole('link', { name: 'الموظفين' }).hover();
  await expect(page.locator('[data-radix-popper-content-wrapper]')).toContainText('الموظفين');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(nav).toHaveCount(0);
  await page.getByRole('button', { name: 'القائمة' }).click();
  await expect(nav.getByText('سجل التدقيق')).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'القائمة' })).toBeFocused();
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
