'use client';

import {
  ASSET_CATEGORIES,
  MAX_TAGS_PER_ASSET,
  assetUpdateSchema,
  type AssetCategory,
  type AssetDto,
} from '@mfaa/contracts';
import { Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormError } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api';
import { addTagToList } from '@/lib/asset-upload';
import { useUpdateAsset } from '@/lib/queries';

export function AssetEditDialog({
  asset,
  workspaceId,
  onClose,
}: {
  asset: AssetDto | null;
  workspaceId: string;
  onClose: () => void;
}) {
  const updateAsset = useUpdateAsset(workspaceId);
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AssetCategory>('GENERAL');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  // 添加标签按钮在输入框清空后会变为 disabled（焦点丢失到 body）；添加后把焦点移回标签输入框
  const tagInputRef = useRef<HTMLInputElement>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (asset) {
      setName(asset.name);
      setCategory(asset.category);
      setTags(asset.tags);
      setTagInput('');
      setTagError(null);
      setError(null);
    }
  }, [asset]);

  if (!asset) {
    return null;
  }

  const handleAddTag = (): void => {
    const result = addTagToList(tags, tagInput);
    if (result.error) {
      setTagError(result.error);
      return;
    }
    setTags(result.tags);
    setTagInput('');
    setTagError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const parsed = assetUpdateSchema.safeParse({ name, category, tags });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setError(null);
    try {
      await updateAsset.mutateAsync({ id: asset.id, input: parsed.data });
      toast({ title: '素材已更新', variant: 'success' });
      onClose();
    } catch (err) {
      setError(errorMessage(err, '保存失败，请稍后重试'));
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !updateAsset.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>编辑素材</DialogTitle>
          <DialogDescription>修改素材名称、分类与标签。标签最多 {MAX_TAGS_PER_ASSET} 个，可用逗号一次输入多个。</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
          <FormError message={error} />

          <div className="space-y-2">
            <Label htmlFor="asset-edit-name">素材名称</Label>
            <Input
              id="asset-edit-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              autoComplete="off"
              aria-invalid={error ? true : undefined}
            />
            <p className="text-xs text-muted-foreground">1–120 个字符；不会修改实际存储格式。</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="asset-edit-category">分类</Label>
            <Select
              id="asset-edit-category"
              value={category}
              onChange={(event) => setCategory(event.target.value as AssetCategory)}
            >
              {ASSET_CATEGORIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="asset-edit-tag">标签</Label>
              <span className="text-xs text-muted-foreground">
                {tags.length}/{MAX_TAGS_PER_ASSET}
              </span>
            </div>
            <div className="flex gap-2">
              <Input
                ref={tagInputRef}
                id="asset-edit-tag"
                value={tagInput}
                onChange={(event) => {
                  setTagInput(event.target.value);
                  setTagError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleAddTag();
                  }
                }}
                placeholder="输入标签后按回车或点击添加"
                maxLength={60}
                autoComplete="off"
                aria-invalid={tagError ? true : undefined}
              />
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                onClick={() => {
                  handleAddTag();
                  tagInputRef.current?.focus();
                }}
                disabled={!tagInput.trim()}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                添加
              </Button>
            </div>
            {tagError ? <p className="text-xs text-destructive">{tagError}</p> : null}
            {tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {tags.map((tag) => (
                  <span key={tag} className="inline-flex items-center gap-1 rounded-lg bg-muted py-1 pl-2 pr-1 text-xs text-foreground">
                    #{tag}
                    <button
                      type="button"
                      onClick={() => setTags((current) => current.filter((item) => item !== tag))}
                      aria-label={`移除标签 ${tag}`}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-md text-muted-foreground hover:bg-card hover:text-destructive"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">暂无标签。</p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={updateAsset.isPending}>
              取消
            </Button>
            <Button type="submit" loading={updateAsset.isPending}>
              保存修改
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
