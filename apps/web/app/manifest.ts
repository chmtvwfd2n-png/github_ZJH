import type { MetadataRoute } from 'next';

import { buildPwaManifest } from '@/lib/pwa';

/** 输出 /manifest.webmanifest（PWA 清单：名称、主题色、独立窗口显示与图标） */
export default function manifest(): MetadataRoute.Manifest {
  return buildPwaManifest();
}
