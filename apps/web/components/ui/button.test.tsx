import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './button';

describe('Button', () => {
  it('点击时触发 onClick，默认 type=button 避免误提交表单', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>开始创作</Button>);

    const button = screen.getByRole('button', { name: '开始创作' });
    expect(button).toHaveAttribute('type', 'button');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('loading 时禁用、标记 aria-busy，并忽略点击', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        提交中
      </Button>,
    );

    const button = screen.getByRole('button', { name: '提交中' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('asChild 时把样式与语义透传给子元素', () => {
    render(
      <Button asChild variant="outline">
        <a href="/help">帮助中心</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: '帮助中心' });
    expect(link).toHaveAttribute('href', '/help');
    expect(link.className).toContain('border');
  });
});
