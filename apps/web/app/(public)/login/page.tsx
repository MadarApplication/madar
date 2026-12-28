import type { Metadata } from 'next';
import { LoginFlow } from '../../components/login-flow';

export const metadata: Metadata = { title: 'تسجيل الدخول' };

export default function LoginPage() {
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <LoginFlow site="public" afterLogin="/" />
    </div>
  );
}
