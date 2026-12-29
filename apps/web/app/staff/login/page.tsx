import { StreetDrawing } from '@madar/ui';
import { Brand } from '../../components/brand';
import { LanguageButton } from '../../components/language-button';
import { LoginFlow } from '../../components/login-flow';
import { getWords, staffMetadata } from '../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.login.staffPage);

/** The street after hours: the same drawing as the public home, with the lights on. */
export default async function StaffLoginPage() {
  const { brand, workspace, login } = await getWords();
  return (
    <div className="flex min-h-dvh flex-col bg-frame md:flex-row">
      <main className="order-2 flex flex-1 justify-center rounded-t-phone bg-surface px-5 py-8 md:order-1 md:my-2 md:ms-2 md:items-center md:rounded-sheet md:px-12">
        <div className="w-full max-w-sm">
          <LoginFlow site="staff" afterLogin="/" />
        </div>
      </main>
      <header className="on-frame order-1 flex flex-col overflow-hidden text-on-frame md:order-2 md:w-[54%]">
        <div className="flex items-center justify-between gap-4 ps-5 pe-3 pt-3 md:ps-10 md:pe-6 md:pt-6">
          <Brand name={brand} suffix={workspace} />
          <LanguageButton />
        </div>
        <div className="my-auto px-10 py-8 max-md:hidden">
          <p className="max-w-lg text-display font-semibold text-balance">{login.promise}</p>
          <p className="pt-2 text-lead text-on-frame-muted">{login.device}</p>
        </div>
        <StreetDrawing night measured={false} className="h-24 w-full max-md:mt-3 md:h-72" />
        <div className="h-14 border-t border-frame-line max-md:hidden" />
      </header>
    </div>
  );
}
