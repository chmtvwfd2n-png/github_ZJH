import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Vitest 未开启 globals，需要显式清理 DOM，避免上一个用例的组件残留导致重复匹配
afterEach(() => {
  cleanup();
});
