'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  isTerminalJobStatus,
  type AccountDeleteInput,
  type AssetBatchDeleteInput,
  type AssetBatchDeleteResponse,
  type AssetBatchUpdateInput,
  type AssetBatchUpdateResponse,
  type AssetCategory,
  type AssetDto,
  type AssetKind,
  type AssetListResponse,
  type AssetSort,
  type AssetUpdateInput,
  type AuthMeResponse,
  type JobCreateInput,
  type JobDetailDto,
  type JobDto,
  type JobEstimateInput,
  type JobEstimateResponse,
  type JobFilter,
  type JobListResponse,
  type JobResultSaveInput,
  type JobResultSaveResponse,
  type LedgerListResponse,
  type LoginInput,
  type MemberListResponse,
  type PlansResponse,
  type ProfileUpdateInput,
  type RegisterInput,
  type SessionListResponse,
  type SubscriptionResponse,
  type WorkDeleteResponse,
  type WorkDetailDto,
  type WorkListResponse,
  type WorkUpdateInput,
  type WorkspaceCreateInput,
  type WorkspaceDetailDto,
  type WorkspaceUpdateInput,
  type WorkspaceUsageDto,
} from '@mfaa/contracts';

import { apiFetch } from '@/lib/api';

export const queryKeys = {
  me: ['auth', 'me'] as const,
  sessions: ['auth', 'sessions'] as const,
  plans: ['plans'] as const,
  workspace: (workspaceId: string) => ['workspace', workspaceId] as const,
  usage: (workspaceId: string) => ['workspace', workspaceId, 'usage'] as const,
  ledger: (workspaceId: string, type: string) => ['workspace', workspaceId, 'ledger', type] as const,
  members: (workspaceId: string) => ['workspace', workspaceId, 'members'] as const,
  subscription: (workspaceId: string) => ['workspace', workspaceId, 'subscription'] as const,
  assets: (workspaceId: string) => ['workspace', workspaceId, 'assets'] as const,
  jobs: (workspaceId: string) => ['workspace', workspaceId, 'jobs'] as const,
  jobsList: (workspaceId: string, filters: JobListFilters) => ['workspace', workspaceId, 'jobs', 'list', filters] as const,
  recentJobs: (workspaceId: string, limit: number) => ['workspace', workspaceId, 'jobs', 'recent', limit] as const,
  job: (workspaceId: string, jobId: string) => ['workspace', workspaceId, 'job', jobId] as const,
  jobEstimate: (workspaceId: string, toolKey: string, inputKey: string) =>
    ['workspace', workspaceId, 'job-estimate', toolKey, inputKey] as const,
  works: (workspaceId: string) => ['workspace', workspaceId, 'works'] as const,
  worksList: (workspaceId: string, filters: WorkFilters) => ['workspace', workspaceId, 'works', 'list', filters] as const,
  recentWorks: (workspaceId: string, limit: number) => ['workspace', workspaceId, 'works', 'recent', limit] as const,
  work: (workspaceId: string, workId: string) => ['workspace', workspaceId, 'work', workId] as const,
};

export interface AssetFilters {
  kind?: AssetKind;
  category?: AssetCategory;
  tag?: string;
  q?: string;
  sort?: AssetSort;
  limit?: number;
}

function appendAssetFilters(params: URLSearchParams, filters: AssetFilters): void {
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.category) params.set('category', filters.category);
  if (filters.tag) params.set('tag', filters.tag);
  const keyword = filters.q?.trim();
  if (keyword) params.set('q', keyword);
  if (filters.sort) params.set('sort', filters.sort);
  if (filters.limit) params.set('limit', String(filters.limit));
}

/** 素材列表：游标分页（useInfiniteQuery），筛选条件变化时自动切换查询键。 */
export function useAssets(workspaceId: string, filters: AssetFilters) {
  return useInfiniteQuery({
    queryKey: [...queryKeys.assets(workspaceId), filters] as const,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      appendAssetFilters(params, filters);
      if (pageParam) {
        params.set('cursor', pageParam);
      }
      return apiFetch<AssetListResponse>(`/workspaces/${workspaceId}/assets?${params.toString()}`);
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

function invalidateAssetData(queryClient: ReturnType<typeof useQueryClient>, workspaceId: string): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.assets(workspaceId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.usage(workspaceId) });
}

export function useUpdateAsset(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AssetUpdateInput }) =>
      apiFetch<AssetDto>(`/assets/${id}`, { method: 'PATCH', body: input }),
    onSuccess: () => invalidateAssetData(queryClient, workspaceId),
  });
}

export function useDeleteAsset(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (assetId: string) =>
      apiFetch<{ deleted: true; id: string }>(`/assets/${assetId}`, { method: 'DELETE' }),
    onSuccess: () => invalidateAssetData(queryClient, workspaceId),
  });
}

export function useBatchDeleteAssets(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AssetBatchDeleteInput) =>
      apiFetch<AssetBatchDeleteResponse>('/assets/batch-delete', { method: 'POST', body: input }),
    onSuccess: () => invalidateAssetData(queryClient, workspaceId),
  });
}

export function useBatchUpdateAssets(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AssetBatchUpdateInput) =>
      apiFetch<AssetBatchUpdateResponse>('/assets/batch-update', { method: 'POST', body: input }),
    onSuccess: () => invalidateAssetData(queryClient, workspaceId),
  });
}

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: () => apiFetch<AuthMeResponse>('/auth/me'),
    staleTime: 30_000,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) => apiFetch<AuthMeResponse>('/auth/login', { method: 'POST', body: input }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.me, data);
    },
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RegisterInput) =>
      apiFetch<AuthMeResponse>('/auth/register', { method: 'POST', body: input }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.me, data);
    },
  });
}

export function useDemoLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<AuthMeResponse>('/auth/demo-login', { method: 'POST' }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.me, data);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<{ success: true }>('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      // 无论服务端会话是否已失效，都清空本地缓存，避免共享设备残留数据
      queryClient.clear();
    },
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ProfileUpdateInput) =>
      apiFetch<{ user: AuthMeResponse['user'] }>('/me', { method: 'PATCH', body: input }),
    onSuccess: (data) => {
      queryClient.setQueryData<AuthMeResponse>(queryKeys.me, (old) => (old ? { ...old, user: data.user } : old));
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useSessions(enabled = true) {
  return useQuery({
    queryKey: queryKeys.sessions,
    queryFn: () => apiFetch<SessionListResponse>('/auth/sessions'),
    enabled,
  });
}

export function useRevokeSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) =>
      apiFetch<{ sessionId: string; revokedCurrent: boolean }>(`/auth/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    },
  });
}

export function useDeleteAccount() {
  return useMutation({
    mutationFn: (input: AccountDeleteInput) => apiFetch<{ deleted: true }>('/me', { method: 'DELETE', body: input }),
  });
}

export function useCreateWorkspace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: WorkspaceCreateInput) =>
      apiFetch<WorkspaceDetailDto>('/workspaces', { method: 'POST', body: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useUpdateWorkspace(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: WorkspaceUpdateInput) =>
      apiFetch<WorkspaceDetailDto>(`/workspaces/${workspaceId}`, { method: 'PATCH', body: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
      void queryClient.invalidateQueries({ queryKey: queryKeys.workspace(workspaceId) });
    },
  });
}

export function useWorkspaceDetail(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.workspace(workspaceId),
    queryFn: () => apiFetch<WorkspaceDetailDto>(`/workspaces/${workspaceId}`),
  });
}

export function useWorkspaceUsage(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.usage(workspaceId),
    queryFn: () => apiFetch<WorkspaceUsageDto>(`/workspaces/${workspaceId}/usage`),
  });
}

export function useWorkspaceLedger(workspaceId: string, type = 'ALL') {
  const query = type === 'ALL' ? '' : `?type=${type}`;
  return useQuery({
    queryKey: queryKeys.ledger(workspaceId, type),
    queryFn: () => apiFetch<LedgerListResponse>(`/workspaces/${workspaceId}/ledger${query}`),
  });
}

export function useWorkspaceMembers(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.members(workspaceId),
    queryFn: () => apiFetch<MemberListResponse>(`/workspaces/${workspaceId}/members`),
  });
}

export function useWorkspaceSubscription(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.subscription(workspaceId),
    queryFn: () => apiFetch<SubscriptionResponse>(`/workspaces/${workspaceId}/subscription`),
  });
}

export function usePlans() {
  return useQuery({
    queryKey: queryKeys.plans,
    queryFn: () => apiFetch<PlansResponse>('/plans'),
    staleTime: 5 * 60_000,
  });
}

// ---------------------------------------------------------------------------
// 生成任务（文生图 / 图生图）
// ---------------------------------------------------------------------------

function invalidateJobRelatedData(queryClient: ReturnType<typeof useQueryClient>, workspaceId: string): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.usage(workspaceId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.jobs(workspaceId) });
  // 刷新所有预估查询，使“当前可用”在扣费/退款后保持最新
  void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'job-estimate'] });
}

/** 预估消耗（只读，不创建任务、不扣费）；输入不合法或为真实未配置模式时不请求。 */
export function useJobEstimate(workspaceId: string, toolKey: string, input: unknown, enabled: boolean) {
  const inputKey = JSON.stringify(input ?? null);
  return useQuery({
    queryKey: queryKeys.jobEstimate(workspaceId, toolKey, inputKey),
    queryFn: () => {
      const body: JobEstimateInput = { toolKey, input };
      return apiFetch<JobEstimateResponse>(`/workspaces/${workspaceId}/jobs/estimate`, { method: 'POST', body });
    },
    enabled: enabled && input !== null && input !== undefined,
    retry: false,
    staleTime: 0,
  });
}

export function useJob(workspaceId: string, jobId: string | null) {
  return useQuery({
    queryKey: queryKeys.job(workspaceId, jobId ?? 'none'),
    queryFn: () => apiFetch<JobDetailDto>(`/jobs/${jobId}`),
    enabled: Boolean(jobId),
    // 1.5 秒轮询直到进入终态；终态后停止轮询
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && isTerminalJobStatus(status) ? false : 1500;
    },
    refetchIntervalInBackground: false,
    retry: false,
  });
}

export function useCreateJob(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: JobCreateInput) =>
      apiFetch<JobDto>(`/workspaces/${workspaceId}/jobs`, { method: 'POST', body: input }),
    onSuccess: () => {
      invalidateJobRelatedData(queryClient, workspaceId);
      void queryClient.invalidateQueries({ queryKey: queryKeys.ledger(workspaceId, 'ALL') });
    },
  });
}

export function useCancelJob(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => apiFetch<JobDto>(`/jobs/${jobId}/cancel`, { method: 'POST' }),
    onSuccess: (job) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.job(workspaceId, job.id) });
      invalidateJobRelatedData(queryClient, workspaceId);
      void queryClient.invalidateQueries({ queryKey: queryKeys.ledger(workspaceId, 'ALL') });
    },
  });
}

export function useRetryJob(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) =>
      apiFetch<JobDto>(`/jobs/${jobId}/retry`, { method: 'POST', body: { clientRequestId: crypto.randomUUID() } }),
    onSuccess: () => {
      invalidateJobRelatedData(queryClient, workspaceId);
      void queryClient.invalidateQueries({ queryKey: queryKeys.ledger(workspaceId, 'ALL') });
    },
  });
}

export function useSaveJobResult(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ jobId, resultId, targets }: { jobId: string; resultId: string } & JobResultSaveInput) =>
      apiFetch<JobResultSaveResponse>(`/jobs/${jobId}/results/${resultId}/save`, {
        method: 'POST',
        body: { targets },
      }),
    onSuccess: (_response, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.job(workspaceId, variables.jobId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.assets(workspaceId) });
      invalidateJobRelatedData(queryClient, workspaceId);
      // “保存到作品”会创建/更新作品，刷新作品库与首页最近作品
      void queryClient.invalidateQueries({ queryKey: queryKeys.works(workspaceId) });
    },
  });
}

export interface JobListFilters {
  status?: JobFilter;
  toolKey?: string;
  limit?: number;
}

/** 任务中心列表：游标分页 + 1.5 秒轮询；列表中存在 queued/running 任务时才轮询，全部进入终态后自动停止。 */
export function useWorkspaceJobs(workspaceId: string, filters: JobListFilters) {
  return useInfiniteQuery({
    queryKey: queryKeys.jobsList(workspaceId, filters),
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      params.set('status', filters.status ?? 'all');
      if (filters.toolKey) {
        params.set('toolKey', filters.toolKey);
      }
      params.set('limit', String(filters.limit ?? 10));
      if (pageParam) {
        params.set('cursor', pageParam);
      }
      return apiFetch<JobListResponse>(`/workspaces/${workspaceId}/jobs?${params.toString()}`);
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    refetchInterval: (query) => {
      const pages = query.state.data?.pages ?? [];
      const hasActive = pages.some((page) => page.items.some((item) => item.status === 'queued' || item.status === 'running'));
      return hasActive ? 1500 : false;
    },
    refetchIntervalInBackground: false,
  });
}

/** 首页“最近任务”摘要：同样在存在进行中任务时轮询，终态后停止。 */
export function useRecentJobs(workspaceId: string, limit = 3) {
  return useQuery({
    queryKey: queryKeys.recentJobs(workspaceId, limit),
    queryFn: () => apiFetch<JobListResponse>(`/workspaces/${workspaceId}/jobs?status=all&limit=${limit}`),
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      return items.some((item) => item.status === 'queued' || item.status === 'running') ? 1500 : false;
    },
    refetchIntervalInBackground: false,
  });
}

// ---------------------------------------------------------------------------
// 作品库
// ---------------------------------------------------------------------------

export interface WorkFilters {
  kind?: AssetKind;
  favorite?: boolean;
  toolKey?: string;
  q?: string;
  limit?: number;
}

function appendWorkFilters(params: URLSearchParams, filters: WorkFilters): void {
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.favorite) params.set('favorite', 'true');
  if (filters.toolKey) params.set('toolKey', filters.toolKey);
  const keyword = filters.q?.trim();
  if (keyword) params.set('q', keyword);
  if (filters.limit) params.set('limit', String(filters.limit));
}

export function useWorks(workspaceId: string, filters: WorkFilters) {
  return useInfiniteQuery({
    queryKey: queryKeys.worksList(workspaceId, filters),
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      appendWorkFilters(params, filters);
      if (pageParam) {
        params.set('cursor', pageParam);
      }
      return apiFetch<WorkListResponse>(`/workspaces/${workspaceId}/works?${params.toString()}`);
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

export function useRecentWorks(workspaceId: string, limit = 3) {
  return useQuery({
    queryKey: queryKeys.recentWorks(workspaceId, limit),
    queryFn: () => apiFetch<WorkListResponse>(`/workspaces/${workspaceId}/works?limit=${limit}`),
  });
}

export function useWork(workspaceId: string, workId: string | null, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.work(workspaceId, workId ?? 'none'),
    queryFn: () => apiFetch<WorkDetailDto>(`/works/${workId}`),
    enabled: Boolean(workId) && (options.enabled ?? true),
    retry: false,
  });
}

function invalidateWorkData(queryClient: ReturnType<typeof useQueryClient>, workspaceId: string): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.works(workspaceId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.usage(workspaceId) });
}

export function useUpdateWork(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ workId, input }: { workId: string; input: WorkUpdateInput }) =>
      apiFetch<WorkDetailDto>(`/works/${workId}`, { method: 'PATCH', body: input }),
    onSuccess: (work) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.work(workspaceId, work.id) });
      invalidateWorkData(queryClient, workspaceId);
    },
  });
}

export function useDeleteWork(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (workId: string) => apiFetch<WorkDeleteResponse>(`/works/${workId}`, { method: 'DELETE' }),
    onSuccess: (result) => {
      queryClient.removeQueries({ queryKey: queryKeys.work(workspaceId, result.id) });
      invalidateWorkData(queryClient, workspaceId);
    },
  });
}
