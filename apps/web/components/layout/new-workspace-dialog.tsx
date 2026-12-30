'use client';

import { workspaceCreateSchema } from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent, type RefObject } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormError } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api';
import { queryKeys, useCreateWorkspace } from '@/lib/queries';

export function NewWorkspaceDialog({
  open,
  onOpenChange,
  onCreated,
  restoreFocusRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (workspaceId: string) => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const createWorkspace = useCreateWorkspace();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  useEffect(() => {
    if (open) {
      setName('');
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const parsed = workspaceCreateSchema.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请输入工作空间名称');
      return;
    }
    setError(null);
    try {
      const created = await createWorkspace.mutateAsync(parsed.data);
      // 先等 me.workspaces 包含新工作空间，再切换，避免上下文回退到旧空间
      await queryClient.refetchQueries({ queryKey: queryKeys.me });
      toast({ title: '工作空间已创建', description: '已切换到新工作空间，并赠送初始体验额度。', variant: 'success' });
      onOpenChange(false);
      onCreated(created.id);
    } catch (err) {
      setError(errorMessage(err, '创建失败，请稍后重试'));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* 经菜单项打开，菜单项随即卸载，无法自动捕获打开者；显式把焦点归还给工作空间切换触发按钮 */}
      <DialogContent className="max-w-md" restoreFocusRef={restoreFocusRef}>
        <DialogHeader>
          <DialogTitle>新建工作空间</DialogTitle>
          <DialogDescription>
            为品牌、门店或客户创建独立的工作空间。每个新工作空间会自动开通免费套餐并赠送初始体验额度。
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
          <FormError message={error} />
          <div className="space-y-2">
            <Label htmlFor="workspace-name">工作空间名称</Label>
            <Input
              id="workspace-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={40}
              placeholder="例如：春季新品推广"
              autoComplete="off"
              aria-invalid={error ? true : undefined}
            />
            <p className="text-xs text-muted-foreground">最多 40 个字符，每位用户最多创建 5 个工作空间。</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={createWorkspace.isPending}>
              取消
            </Button>
            <Button type="submit" loading={createWorkspace.isPending} disabled={!name.trim()}>
              创建并切换
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
