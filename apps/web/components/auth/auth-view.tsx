'use client';

import { useRouter } from 'next/navigation';

import { AuthForm, type AuthFormValues } from '@/components/auth/auth-form';
import { useDemoLogin, useLogin, useRegister } from '@/lib/queries';

export function AuthView({ mode, notice = null }: { mode: 'login' | 'register'; notice?: string | null }) {
  const router = useRouter();
  const login = useLogin();
  const register = useRegister();
  const demoLogin = useDemoLogin();

  const handleSubmit = async (values: AuthFormValues): Promise<void> => {
    if (mode === 'login') {
      await login.mutateAsync({ email: values.email, password: values.password });
    } else {
      await register.mutateAsync({ email: values.email, password: values.password, nickname: values.nickname });
    }
    router.replace('/app');
  };

  const handleDemoLogin = async (): Promise<void> => {
    await demoLogin.mutateAsync();
    router.replace('/app');
  };

  return <AuthForm mode={mode} onSubmit={handleSubmit} onDemoLogin={handleDemoLogin} notice={notice} />;
}
