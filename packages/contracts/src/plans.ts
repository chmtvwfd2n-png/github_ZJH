/**
 * 套餐占位配置：仅用于产品展示与初始额度赠送，不构成定价承诺。
 * 真实支付、订阅计费与自动续费在具备支付资质和正式配置前不会实现。
 */
export interface PlanSeed {
  code: string;
  name: string;
  description: string;
  priceCents: number;
  monthlyCredits: number;
  storageQuotaMb: number;
  features: string[];
  isActive: boolean;
  sortOrder: number;
}

export const FREE_PLAN_CODE = 'free';

export const PLAN_SEEDS: readonly PlanSeed[] = [
  {
    code: FREE_PLAN_CODE,
    name: '免费版',
    description: '先体验完整的创作流程',
    priceCents: 0,
    monthlyCredits: 200,
    storageQuotaMb: 1024,
    features: ['200 点/月', '1 GB 素材空间', '基础创作工具（Mock 演示）', '社区支持'],
    isActive: true,
    sortOrder: 1,
  },
  {
    code: 'creator',
    name: '创作者版',
    description: '适合自媒体与个人创作者（规划）',
    priceCents: 3900,
    monthlyCredits: 2000,
    storageQuotaMb: 20480,
    features: ['2,000 点/月', '20 GB 素材空间', '更高清导出（规划）', '优先生成队列（规划）'],
    isActive: true,
    sortOrder: 2,
  },
  {
    code: 'team',
    name: '团队版',
    description: '适合电商、本地生活与代运营团队（规划）',
    priceCents: 19900,
    monthlyCredits: 10000,
    storageQuotaMb: 102400,
    features: ['10,000 点/月', '100 GB 素材空间', '团队协作与成员管理（规划）', '专属支持（规划）'],
    isActive: true,
    sortOrder: 3,
  },
];
