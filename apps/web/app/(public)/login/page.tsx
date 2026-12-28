import { StreetDrawing } from '@madar/ui';
import type { Metadata } from 'next';
import { LoginFlow } from '../../components/login-flow';

export const metadata: Metadata = { title: 'تسجيل الدخول' };

/** The street stands on the footer, which is its ground. */
export default function LoginPage() {
  return (
    <div className="flex h-full flex-col justify-between gap-12">
      <div className="mx-auto w-full max-w-md px-5 pt-12 md:pt-20">
        <LoginFlow site="public" afterLogin="/" />
      </div>
      <StreetDrawing measured={false} className="h-36 w-full md:h-56" />
    </div>
  );
}
