import { TOOL_CATALOG, type ToolDefinition } from '@mfaa/contracts';

/** 按名称、分类、关键词过滤工具（首页搜索）。空查询返回全部工具。 */
export function filterTools(query: string, tools: readonly ToolDefinition[] = TOOL_CATALOG): ToolDefinition[] {
  const keyword = query.trim().toLowerCase();
  if (!keyword) {
    return [...tools];
  }
  return tools.filter((tool) => {
    const haystack = [tool.name, tool.categoryLabel, tool.description, tool.key].join(' ').toLowerCase();
    return haystack.includes(keyword);
  });
}
