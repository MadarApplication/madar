import { StreetDrawing } from '@madar/ui';
import type { Metadata } from 'next';
import { Brand } from '../../components/brand';
import { LoginFlow } from '../../components/login-flow';

export const metadata: Metadata = { title: 'دخول الموظفين' };

/** The street after hours: the same drawing as the public home, with the lights on. */
export default function StaffLoginPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-surface md:flex-row-reverse">
      <div className="on-frame flex flex-col overflow-hidden bg-linear-to-b from-frame to-frame-raised text-on-frame md:w-[56%]">
        <div className="px-5 pt-5 md:px-12 md:pt-10">
          <Brand suffix="مساحة العمل" />
        </div>
        <div className="my-auto animate-reveal px-12 py-8 max-md:hidden">
          <p className="max-w-xl text-title font-bold text-balance text-on-action">
            كل خطوة هنا بتتسجل باسمك ووقتها
          </p>
          <p className="pt-2 text-h2">ماتدخلش من جهاز مش بتاعك.</p>
        </div>
        <StreetDrawing over="night" measured={false} className="h-32 w-full md:h-80" />
        <div className="h-3 bg-frame md:h-16" />
      </div>
      <main className="flex flex-1 justify-center px-5 py-10 md:items-center md:px-12">
        <div className="w-full max-w-md">
          <LoginFlow site="staff" afterLogin="/" />
        </div>
      </main>
    </div>
  );
}
