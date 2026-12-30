'use client';

import { AVATARS, getAvatar, type AvatarKey } from '@mfaa/contracts';
import { Check } from 'lucide-react';

import { cn } from '@/lib/utils';

const SIZES = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-xl',
} as const;

export function UserAvatar({
  nickname,
  avatarKey,
  size = 'md',
  className,
}: {
  nickname: string;
  avatarKey: string | null | undefined;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const avatar = getAvatar(avatarKey);
  const initial = Array.from(nickname.trim())[0]?.toUpperCase() ?? '创';
  return (
    <span
      role="img"
      aria-label={`${nickname || '用户'}的头像`}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white shadow-sm ring-2 ring-white',
        SIZES[size],
        className,
      )}
      style={{ backgroundImage: `linear-gradient(135deg, ${avatar.from}, ${avatar.to})` }}
    >
      {initial}
    </span>
  );
}

export function AvatarPicker({
  value,
  onChange,
  nickname = '我',
  disabled = false,
}: {
  value: AvatarKey | null;
  onChange: (key: AvatarKey) => void;
  nickname?: string;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-4 gap-2 sm:grid-cols-8" role="radiogroup" aria-label="选择头像">
      {AVATARS.map((avatar) => {
        const selected = value === avatar.key;
        return (
          <button
            key={avatar.key}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${avatar.label}头像`}
            disabled={disabled}
            onClick={() => onChange(avatar.key)}
            className={cn(
              'group flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
              selected ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-muted',
            )}
          >
            <span className="relative">
              <UserAvatar nickname={nickname} avatarKey={avatar.key} size="md" />
              {selected ? (
                <span className="absolute -bottom-0.5 -right-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-primary text-white ring-2 ring-card">
                  <Check className="h-2.5 w-2.5" aria-hidden="true" />
                </span>
              ) : null}
            </span>
            <span className="text-[11px] text-muted-foreground">{avatar.label}</span>
          </button>
        );
      })}
    </div>
  );
}
