'use client';

import type { AuthMeResponse, WorkspaceSummaryDto } from '@mfaa/contracts';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

const STORAGE_KEY = 'mfaa.activeWorkspaceId';

interface WorkspaceContextValue {
  me: AuthMeResponse;
  workspace: WorkspaceSummaryDto;
  setActiveWorkspaceId: (workspaceId: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/**
 * 当前工作空间上下文：选择结果保存在 localStorage，并在 me.workspaces 更新后自动回退到有效空间。
 * 会话与数据归属校验始终在服务端完成，这里只负责 UI 选择。
 */
export function WorkspaceProvider({ me, children }: { me: AuthMeResponse; children: ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    try {
      setActiveId(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      // 隐私模式或禁用存储时忽略
    }
  }, []);

  useEffect(() => {
    if (me.workspaces.length === 0) {
      return;
    }
    const exists = activeId !== null && me.workspaces.some((workspace) => workspace.id === activeId);
    if (!exists) {
      const fallback =
        me.workspaces.find((workspace) => workspace.id === me.currentWorkspaceId)?.id ??
        me.workspaces[0]?.id ??
        null;
      setActiveId(fallback);
    }
  }, [me.workspaces, me.currentWorkspaceId, activeId]);

  const setActiveWorkspaceId = useCallback((workspaceId: string) => {
    setActiveId(workspaceId);
    try {
      window.localStorage.setItem(STORAGE_KEY, workspaceId);
    } catch {
      // ignore
    }
  }, []);

  const workspace =
    me.workspaces.find((item) => item.id === activeId) ??
    me.workspaces.find((item) => item.id === me.currentWorkspaceId) ??
    me.workspaces[0];

  const value = useMemo<WorkspaceContextValue | null>(
    () => (workspace ? { me, workspace, setActiveWorkspaceId } : null),
    [me, workspace, setActiveWorkspaceId],
  );

  if (!value) {
    return null;
  }
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error('useWorkspace 必须在 AppShell 内使用');
  }
  return context;
}
