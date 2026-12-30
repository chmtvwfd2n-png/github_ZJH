'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, registerSchema } from '@mfaa/contracts';
import { Eye, EyeOff, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormError } from '@/components/ui/states';
import { errorMessage } from '@/lib/api';

export interface AuthFormValues {
  email: string;
  password: string;
  nickname: string;
}

export interface AuthFormProps {
  mode: 'login' | 'register';
  onSubmit: (values: AuthFormValues) => Promise<void>;
  onDemoLogin?: () => Promise<void>;
  notice?: string | null;
}

export function AuthForm({ mode, onSubmit, onDemoLogin, notice = null }: AuthFormProps) {
  const isRegister = mode === 'register';
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const schema = isRegister ? registerSchema : loginSchema;
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AuthFormValues>({
    resolver: zodResolver(schema) as unknown as Resolver<AuthFormValues>,
    defaultValues: { email: '', password: '', nickname: '' },
    mode: 'onSubmit',
  });

  const submit = async (values: AuthFormValues): Promise<void> => {
    setServerError(null);
    try {
      await onSubmit(values);
    } catch (error) {
      setServerError(errorMessage(error, isRegister ? '注册失败，请稍后重试' : '登录失败，请稍后重试'));
    }
  };

  const handleDemo = async (): Promise<void> => {
    if (!onDemoLogin || demoLoading || isSubmitting) {
      return;
    }
    setServerError(null);
    setDemoLoading(true);
    try {
      await onDemoLogin();
    } catch (error) {
      setServerError(errorMessage(error, '演示登录失败，请稍后重试'));
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <form noValidate onSubmit={handleSubmit(submit)} className="space-y-4">
      {notice ? (
        <div role="status" className="rounded-lg border border-success/20 bg-success-soft px-3 py-2.5 text-sm text-success">
          {notice}
        </div>
      ) : null}
      <FormError message={serverError} />

      <div className="space-y-2">
        <Label htmlFor="email">邮箱</Label>
        <Input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="name@example.com"
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? 'email-error' : undefined}
          {...register('email')}
        />
        {errors.email ? (
          <p id="email-error" className="text-xs text-destructive">
            {errors.email.message}
          </p>
        ) : null}
      </div>

      {isRegister ? (
        <div className="space-y-2">
          <Label htmlFor="nickname">昵称</Label>
          <Input
            id="nickname"
            autoComplete="nickname"
            placeholder="例如：小艾"
            maxLength={24}
            aria-invalid={errors.nickname ? true : undefined}
            aria-describedby={errors.nickname ? 'nickname-error' : undefined}
            {...register('nickname')}
          />
          {errors.nickname ? (
            <p id="nickname-error" className="text-xs text-destructive">
              {errors.nickname.message}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor="password">密码</Label>
        <div className="relative">
          <Input
            id="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            placeholder={isRegister ? '至少 8 位，包含字母和数字' : '请输入密码'}
            className="pr-11"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'password-error' : isRegister ? 'password-hint' : undefined}
            {...register('password')}
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={showPassword ? '隐藏密码' : '显示密码'}
          >
            {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
        {errors.password ? (
          <p id="password-error" className="text-xs text-destructive">
            {errors.password.message}
          </p>
        ) : isRegister ? (
          <p id="password-hint" className="text-xs text-muted-foreground">
            8–72 位，需同时包含字母和数字。
          </p>
        ) : null}
      </div>

      {isRegister ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          注册即表示你已阅读并同意
          <Link href="/legal/terms" target="_blank" className="mx-1 text-primary underline underline-offset-2 hover:decoration-2">
            《用户协议》
          </Link>
          与
          <Link href="/legal/privacy" target="_blank" className="mx-1 text-primary underline underline-offset-2 hover:decoration-2">
            《隐私政策》
          </Link>
          （占位草案），系统将为你自动创建个人工作空间并赠送初始体验额度。
        </p>
      ) : null}

      <Button type="submit" size="lg" className="w-full" loading={isSubmitting} disabled={demoLoading}>
        {isRegister ? '创建账号并进入工作台' : '登录'}
      </Button>

      {onDemoLogin ? (
        <>
          <div className="relative py-1 text-center text-xs text-muted-foreground">
            <span className="absolute inset-x-0 top-1/2 h-px bg-border" aria-hidden="true" />
            <span className="relative bg-card px-2">或</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="w-full"
            loading={demoLoading}
            disabled={isSubmitting}
            onClick={() => void handleDemo()}
          >
            {!demoLoading ? <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" /> : null}
            演示账号一键登录
          </Button>
          <p className="text-center text-xs leading-relaxed text-muted-foreground">
            使用内置演示数据体验流程，不连接真实第三方账号；生产环境可关闭。
          </p>
        </>
      ) : null}

      <p className="pt-1 text-center text-sm text-muted-foreground">
        {isRegister ? (
          <>
            已有账号？
            <Link href="/login" className="ml-1 font-medium text-primary underline-offset-4 hover:underline">
              直接登录
            </Link>
          </>
        ) : (
          <>
            还没有账号？
            <Link href="/register" className="ml-1 font-medium text-primary underline-offset-4 hover:underline">
              免费注册
            </Link>
          </>
        )}
      </p>
    </form>
  );
}
