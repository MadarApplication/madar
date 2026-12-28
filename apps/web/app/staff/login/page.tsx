import type { Metadata } from 'next';
import { Brand } from '../../components/brand';
import { LoginFlow } from '../../components/login-flow';

export const metadata: Metadata = { title: 'دخول الموظفين' };

export default function StaffLoginPage() {
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <div className="bg-frame px-6 py-5 text-on-frame md:flex md:w-2/5 md:flex-col md:justify-between md:p-10">
        <Brand suffix="مساحة العمل" />
        <p className="hidden max-w-xs md:block">
          كل خطوة هنا بتتسجل باسمك ووقتها. ماتدخلش من جهاز مش بتاعك.
        </p>
      </div>
      <main className="flex flex-1 items-center justify-center bg-surface px-5 py-12">
        <div className="w-full max-w-md">
          <LoginFlow site="staff" afterLogin="/" />
        </div>
      </main>
    </div>
  );
}
