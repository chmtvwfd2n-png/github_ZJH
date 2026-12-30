'use client';

import {
  ASSET_CATEGORIES,
  assetBatchUpdateSchema,
  MAX_TAGS_PER_ASSET,
  type AssetBatchUpdateInput,
  type AssetCategory,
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
import { addTagToList, parseTagsInput } from '@/lib/asset-upload';
import { useBatchUpdateAssets } from '@/lib/queries';
import { cn } from '@/lib/utils';

export function AssetBatchEditDialog({
  open,
  onOpenChange,
  workspaceId,
  selectedIds,
  availableTags,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  selectedIds: string[];
  availableTags: string[];
  onDone: () => void;
}) {
  const batchUpdate = useBatchUpdateAssets(workspaceId);
  const { toast } = useToast();
  const [category, setCategory] = useState<'UNCHANGED' | AssetCategory>('UNCHANGED');
  const [addTags, setAddTags] = useState<string[]>([]);
  const [removeTags, setRemoveTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  // 添加标签按钮在输入框清空后会变为 disabled（焦点丢失到 body）；添加后把焦点移回标签输入框
  const tagInputRef = useRef<HTMLInputElement>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCategory('UNCHANGED');
      setAddTags([]);
      setRemoveTags([]);
      setTagInput('');
      setTagError(null);
      setError(null);
    }
  }, [open]);

  const handleAddTag = (): void => {
    const result = addTagToList(addTags, tagInput);
    if (result.error) {
      setTagError(result.error);
      return;
    }
    const added = parseTagsInput(tagInput);
    setAddTags(result.tags);
    setRemoveTags((current) => current.filter((tag) => !added.includes(tag)));
    setTagInput('');
    setTagError(null);
  };

  const toggleRemoveTag = (tag: string): void => {
    setRemoveTags((current) => (current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]));
    setAddTags((current) => current.filter((item) => item !== tag));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const payload: AssetBatchUpdateInput = { ids: selectedIds };
    if (category !== 'UNCHANGED') {
      payload.category = category;
    }
    if (addTags.length > 0) {
      payload.addTags = addTags;
    }
    if (removeTags.length > 0) {
      payload.removeTags = removeTags;
    }
    const parsed = assetBatchUpdateSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请至少选择一项要修改的内容');
      return;
    }
    setError(null);
    try {
      await batchUpdate.mutateAsync(parsed.data);
      toast({ title: `已更新 ${selectedIds.length} 个素材`, variant: 'success' });
      onDone();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err, '批量修改失败，请稍后重试'));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!batchUpdate.isPending) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>批量编辑 {selectedIds.length} 个素材</DialogTitle>
          <DialogDescription>可以只修改其中一项。标签操作会与每个素材已有标签合并，单个素材最多 {MAX_TAGS_PER_ASSET} 个标签。</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
          <FormError message={error} />

          <div className="space-y-2">
            <Label htmlFor="batch-category">分类</Label>
            <Select
              id="batch-category"
              value={category}
              onChange={(event) => setCategory(event.target.value as 'UNCHANGED' | AssetCategory)}
            >
              <option value="UNCHANGED">不修改分类</option>
              {ASSET_CATEGORIES.map((item) => (
                <option key={item.value} value={item.value}>
                  设为：{item.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="batch-add-tag">添加标签</Label>
              <span className="text-xs text-muted-foreground">
                {addTags.length}/{MAX_TAGS_PER_ASSET}
              </span>
            </div>
            <div className="flex gap-2">
              <Input
                ref={tagInputRef}
                id="batch-add-tag"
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
                placeholder="输入标签，可用逗号分隔"
                maxLength={60}
                autoComplete="off"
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
            {addTags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {addTags.map((tag) => (
                  <span key={tag} className="inline-flex items-center gap-1 rounded-lg bg-primary/10 py-1 pl-2 pr-1 text-xs font-medium text-primary">
                    #{tag}
                    <button
                      type="button"
                      onClick={() => setAddTags((current) => current.filter((item) => item !== tag))}
                      aria-label={`取消添加标签 ${tag}`}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-md hover:bg-card"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">移除标签</p>
            {availableTags.length > 0 ? (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {availableTags.map((tag) => {
                    const marked = removeTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={marked}
                        onClick={() => toggleRemoveTag(tag)}
                        className={cn(
                          'rounded-lg border px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          marked
                            ? 'border-destructive/40 bg-destructive-soft text-destructive line-through'
                            : 'border-border bg-card text-muted-foreground hover:border-destructive/30 hover:text-destructive',
                        )}
                      >
                        #{tag}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground">点击标签标记为移除；只对含有该标签的素材生效。</p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">当前工作空间还没有标签可移除。</p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={batchUpdate.isPending}>
              取消
            </Button>
            <Button type="submit" loading={batchUpdate.isPending}>
              应用到 {selectedIds.length} 个素材
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
