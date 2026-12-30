import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { AuthForm } from './auth-form';

describe('AuthForm', () => {
  it('登录表单空提交时展示字段错误，不调用 onSubmit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<AuthForm mode="login" onSubmit={onSubmit} />);

    await user.click(screen.getByRole('button', { name: '登录' }));

    expect(await screen.findByText('请输入邮箱')).toBeInTheDocument();
    expect(screen.getByText('请输入密码')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('提交有效登录信息时规范化邮箱并传给 onSubmit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<AuthForm mode="login" onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText('邮箱'), '  Demo@Example.COM ');
    await user.type(screen.getByLabelText('密码'), 'Demo12345!');
    await user.click(screen.getByRole('button', { name: '登录' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ email: 'demo@example.com', password: 'Demo12345!' });
  });

  it('提交中禁用按钮防止重复提交，完成后恢复', async () => {
    const user = userEvent.setup();
    let resolveSubmit: (() => void) | undefined;
    const onSubmit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSubmit = resolve;
        }),
    );
    render(<AuthForm mode="login" onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText('邮箱'), 'demo@example.com');
    await user.type(screen.getByLabelText('密码'), 'Demo12345!');
    await user.click(screen.getByRole('button', { name: '登录' }));

    await waitFor(() => expect(screen.getByRole('button', { name: '登录' })).toBeDisabled());
    expect(screen.getByRole('button', { name: '登录' })).toHaveAttribute('aria-busy', 'true');
    await user.click(screen.getByRole('button', { name: '登录' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);

    resolveSubmit?.();
    await waitFor(() => expect(screen.getByRole('button', { name: '登录' })).toBeEnabled());
  });

  it('注册表单展示昵称并校验弱密码', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<AuthForm mode="register" onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText('邮箱'), 'new@example.com');
    await user.type(screen.getByLabelText('昵称'), '小艾');
    await user.type(screen.getByLabelText('密码'), '12345678');
    await user.click(screen.getByRole('button', { name: '创建账号并进入工作台' }));

    expect(await screen.findByText('密码需包含字母')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('服务端错误（如演示登录未开启）展示在表单顶部', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValue(new Error('邮箱或密码不正确'));
    const onDemoLogin = vi.fn().mockRejectedValue(new Error('演示登录未开启，请使用邮箱密码登录'));
    render(<AuthForm mode="login" onSubmit={onSubmit} onDemoLogin={onDemoLogin} />);

    await user.type(screen.getByLabelText('邮箱'), 'demo@example.com');
    await user.type(screen.getByLabelText('密码'), 'Wrong12345');
    await user.click(screen.getByRole('button', { name: '登录' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('邮箱或密码不正确');

    await user.click(screen.getByRole('button', { name: '演示账号一键登录' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('演示登录未开启'));
    expect(onDemoLogin).toHaveBeenCalledTimes(1);
  });
});
