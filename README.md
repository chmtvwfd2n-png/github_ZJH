# AI 创作工坊（AI 创作工作台）

面向中国市场的 AI 营销内容创作 SaaS：电脑端专业创作工作台 + 手机端轻量创作入口，一套响应式 Web 代码。

> 口号：把想法，变成精彩内容。
>
> **当前进度：阶段七（8 个 AI 工具 Mock 全流程，含混剪）已完成；阶段八已完成安全加固（API/Web 安全响应头 + CSP + 限流）、PWA（manifest + Service Worker + 离线页）、正式 E2E（覆盖全部 8 个工具界面主流程）+ 响应式移动端验收 + CI 接入、可访问性审计（axe WCAG A/AA）+ 无障碍修复、视觉回归（截图基线比对）、键盘可用性与焦点管理（含跳过导航链接）+ 数据态弹窗与列表筛选键盘验收（素材预览 / 作品详情预览 / 重命名 / 删除确认 / 确认注销账户弹窗关闭后焦点归还统一收敛到 `DialogContent`）、数据态素材编辑/批量编辑/删除确认弹窗与任务详情验收、设置页设备列表折叠、键盘表单实际提交与恢复（`keyboard-forms`）、列表筛选控件键盘验收、帮助中心公共页面键盘路径、素材库分类/标签/排序下拉框与有标签时标签筛选键盘验收、设置页“下线该设备”键盘撤销、数据态键盘表单提交恢复（`keyboard-forms-data`）、动画减弱（`prefers-reduced-motion`）支持与验收（`motion`）、320px 重排与文本间距（WCAG 1.4.10/1.4.12）验收、离线页排查与开发环境残留 Service Worker 清理等**二十九个切片** —— 文生图、图生图、数字人口播、文生视频、图生视频、高清修复、视频反推提示词、混剪（均为模拟演示）、素材库、作品库、任务中心均已可用。
> 其余 AI 工具（视频换人）尚未开放，界面会明确标注“即将开放 · 需授权”，不会假装生成成功或扣费。

## 当前阶段能做什么

### 正式 E2E 与响应式移动端验收（阶段八切片）

- **仓库内 E2E 套件**（`e2e/`，基于 `playwright-core` 驱动浏览器，可直接 `node` 运行（可访问性审计另用根 devDependencies 中的 `@axe-core/playwright` + `axe-core`，视觉回归另用 `pixelmatch` + `pngjs`，均不进入运行时依赖）；浏览器优先级：`BROWSER_PATH` → `playwright-core` 自带 Chromium（`node node_modules/playwright-core/cli.js install chromium` 安装，供 CI 使用）→ 本机 Edge/Chrome）：
  - `e2e/suites/responsive.mjs`（**96 项**）：桌面 1440 访问 /app 与 8 个已开放工具页、素材库、作品库、任务中心、帮助中心、额度与套餐、设置（渲染 + 无横向溢出）；手机 375 / 390 / 430 宽度验证登录页、底部导航、首页及主要页面的无横向溢出；另在 390 手机上下文中切到 **320px 视口（等效 1280 宽 400% 缩放）** 对 6 个公共页面（登录/注册/帮助中心/用户协议/隐私政策/离线页）与 13 个登录后应用页面分别检查默认状态与 **WCAG 1.4.12 文本间距**覆盖样式（行高 1.5、字距 0.12em、词距 0.16em、段落间距 2em，并断言样式确实生效）下均无横向溢出
  - `e2e/suites/security.mjs`（**9 项**）：开发/生产 CSP 差异（开发含 `unsafe-eval` / `ws:`，生产不含且下发 HSTS）、Web 安全响应头、经代理的 API 严格 CSP / `no-store` / `X-RateLimit-*`、manifest 字段与图标、`/sw.js` 可访问且声明离线回退与跳过 `/api`、页面 manifest / apple-touch-icon / theme-color 声明
  - `e2e/suites/generate.mjs`（**26 项**）：在复位后的演示账号上串行跑通 5 个工具全流程——**文生图**（1024×1024 预览 + 存作品）→ **高清修复**（上传 poster.png，2× → 1920×1440 预览）→ **视频反推提示词**（上传视频，模板文本 + 1080×1440 卡片 + 存作品）→ **混剪**（从素材库选择 poster.png + video-fixture.mp4，960×540 / 4 秒演示视频播放 + 存作品）→ **数字人**（勾选授权，540×960 演示视频播放）；每步核对扣费、素材/作品/任务计数与结果元数据，并覆盖任务中心摘要与来源工具筛选、作品库筛选/详情/再次创作预填
  - `e2e/suites/generate-media.mjs`（**14 项**）：在复位后的演示账号上补齐其余 3 个工具的界面主流程——**图生图**（上传 poster.png（960×720 参考图）→ 1024×1024 PNG 预览 + 存作品）→ **文生视频**（清新生活 / 16:9 / 4 秒 / 字幕 → 960×540 MP4 预览播放 + 存作品）→ **图生视频**（上传 poster.png，科技感 / 16:9 / 4 秒 / 运动幅度 0.6 / 字幕 → 960×540 MP4 预览播放 + 存作品）；核对扣费（15 / 40 / 60，余额 85）、素材/作品/任务计数、结果元数据（mock.image REFERENCE_IMAGE、mock.video 等）、作品库按来源工具筛选的默认标题（“图生图：…”/“文生视频：…”/“图生视频：…”）与任务中心摘要/筛选
  - `e2e/suites/pwa.mjs`（**15 项**，仅生产构建运行，开发模式自动跳过）：生产响应头、manifest 与图标实际尺寸、Service Worker 激活与接管、预缓存精确清单、运行时缓存仅含静态资源、断网访问 `/help` 与 `/app/assets` 回退到“当前离线”离线页（内联样式生效）、离线已缓存静态资源可读而 `/api/*` 不缓存、恢复在线点击“重试连接”回到应用
  - `e2e/suites/a11y.mjs`（**39 项**）：基于 `@axe-core/playwright`（`axe-core`）按 WCAG 2.0 / 2.1 / 2.2 A+AA 规则集审计并要求 **0 违规**——未登录 `/login`、公共页面 `/register`、`/legal/terms`、`/legal/privacy`、`/offline`、桌面 1440 的 `/app` 与 8 个工具页、素材库、作品库、任务中心、帮助中心、额度与套餐、设置（共 15 页），以及 `/app` 的工具选择弹窗与账户菜单两个弹出层；手机 390 的 `/app`、混剪、文生图、素材库、作品库。套件只读、不创建数据、不需要复位；全量运行时排在 `generate` / `media` 之后，因此同时审计“已有素材/作品/任务数据”的页面状态（素材卡片、作品详情预览、混剪素材选择器等），并额外审计数据态下的 `/app/assets` 素材预览弹窗、素材编辑弹窗、删除素材确认弹窗、素材批量编辑弹窗、批量删除确认弹窗（列表视图下打开，只打开并关闭）、作品详情页、作品详情预览弹窗、重命名弹窗、删除作品确认弹窗、任务详情页（有结果的任务）、任务详情结果预览弹窗（打开态），以及不依赖数据的确认注销账户弹窗（打开态）；独立运行且演示账号无素材/作品数据时自动跳过数据态审计并打印提示（空态 24 项 = 原 23 项 + 确认注销账户弹窗）
  - `e2e/suites/visual-data.mjs`（**13 项** = 10 张截图比对 + 1 项基线环境信息 + 2 项前置数据校验，只读、依赖 `media` 套件结束时的演示数据（素材 5 / 作品 3 / 任务 3 / 余额 85），全量运行时紧随 `media` 之后）：在**数据态**演示账号上截取首屏视口并与 `e2e/visual-baselines-data/*.png`（+ `manifest.json`）逐像素比对——桌面 1440×900：素材库、作品库、任务中心、额度与套餐、图生图作品详情、删除作品确认弹窗、图生图任务详情、poster.png 素材预览弹窗；手机 390×844：素材库、作品库。遮罩：日期时间文本、`main p[title]`（素材名称）、`main span[title]`（作品素材名 / 任务编号）、“任务 xxxxxxxx”链接文本与 `main img`（Mock 按随机 jobId 生成的装饰性随机画面，整块遮罩不校验画面内容）；截图前把 DOM 文本中的 8 位十六进制随机片段统一替换为 `00000000` 以稳定遮罩宽度；基线平台不一致时自动跳过（Linux CI 跳过），失败时输出 `e2e-artifacts/visual-data-diff-<name>.png` / `visual-data-actual-<name>.png`。
  - `e2e/suites/visual.mjs`（**28 项** = 27 张截图比对 + 1 项基线环境信息）：在**复位后的空态**演示账号上截取首屏视口（`animations: 'disabled'`、`caret: 'hide'`、`scale: 'css'`）并与仓库内基线 `e2e/visual-baselines/*.png`（+ `manifest.json`）逐像素比对——桌面 1440×900：登录页、注册页、用户协议、隐私政策、离线页、`/app`、8 个工具页、素材库、作品库、任务中心、帮助中心、额度与套餐、设置，以及“开始新的创作”工具选择弹窗与账户菜单两个打开态；手机 390×844：登录页、`/app`、混剪、文生图、素材库。截图前等待字体与网络空闲、鼠标移出可交互区域；“注册于 / 登录于 / 有效期至 / 流水时间”等日期时间文本用统一颜色（`#FF00FF`）遮罩；比对用 `pixelmatch`（单像素阈值 0.1、忽略抗锯齿），允许差异 `max(80, 全图像素 × 0.02%)`；失败时输出 `e2e-artifacts/visual-diff-<name>.png`（差异图）与 `visual-actual-<name>.png`（当前截图）。基线清单记录 `platform / arch / 浏览器版本 / 录制模式`，**平台不一致时套件自动跳过**（Linux CI 不与 Windows 基线比对，并提示重录），`E2E_VISUAL_FORCE=1` 可强制比对；**更新基线**：启动服务后运行 `E2E_UPDATE_BASELINES=1 E2E_SUITES=visual corepack pnpm e2e`（覆盖写入 23 张 PNG 与 `manifest.json`，并清理清单外的旧基线）
  - `e2e/suites/keyboard-dialogs.mjs`（**105 项**，只读、不需要复位，依赖 `media` 套件生成的数据，全量运行时排在 `media` 之后、`a11y` 之前）：数据态键盘验收——**素材库**跳过导航链接直达主内容、Tab 到首个素材卡片（“预览：…”）Enter 打开**素材预览弹窗**（焦点移入弹窗、焦点陷阱不逃逸且每站有焦点指示、Escape 关闭后焦点归还该素材卡片）；**素材库列表视图与批量选择**（整页重载后经跳过导航链接，只取消不保存/不删除）：Tab 到“列表视图”Enter 切换（`aria-pressed=true`，行内出现 编辑/下载/删除）→ Tab 到“编辑 …”Enter 打开**编辑素材弹窗**（初始焦点 `#asset-edit-name`、焦点陷阱 6 个可聚焦元素、Tab 离开 `<select>` 后 Escape 关闭、焦点归还“编辑 …”按钮）→ Tab 到“删除 …”Enter 打开**删除素材确认弹窗**（焦点陷阱 3 个、Escape 取消归还“删除 …”）；整页重载 Tab 到“批量选择”Enter 进入选择模式（按钮变“退出选择”，出现 `role=region`“批量操作”，已选 0 个且批量编辑/批量删除禁用）→ Tab 到“选择 …”Enter 选中（`aria-pressed=true`，名称变“取消选择 …”，已选 1 个且两按钮启用）→ Shift+Tab 2 步到“批量编辑”Enter 打开**批量编辑弹窗**（初始焦点 `#batch-category`、陷阱 5 个、Escape 归还“批量编辑”）→ Tab 到“批量删除”Enter 打开**批量删除确认弹窗**（陷阱 3 个、Escape 取消归还“批量删除”）→ Shift+Tab 回“退出选择”Enter 退出选择模式（恢复“批量选择”、批量操作区域消失）；**作品库** Tab 到“图生视频”作品卡片 Enter 进入详情页 → “预览作品素材 1”打开视频预览弹窗 → Escape 关闭后焦点归还该按钮；**重命名弹窗** Enter 打开后焦点位于 `#work-rename-title` 输入框、Escape 关闭（不保存）后焦点归还“重命名”按钮；**删除作品确认弹窗**（只取消、不删除）Enter 打开后焦点移入弹窗、焦点陷阱 3 个可聚焦元素、Escape 关闭后焦点归还“删除”按钮；**任务中心**状态筛选按钮组（`role="group"`“按任务状态筛选”）Tab 可达“全部”（默认 `aria-pressed=true`）与“已完成”，Enter 切换筛选并更新 `aria-pressed`，Shift+Tab 回到“全部”恢复；**任务详情页**（经任务中心列表“查看详情”链接键盘进入，整页重载后从跳过导航链接开始）主内容区控件依次 Tab 可达且有可见焦点指示（返回“任务中心”链接、“预览结果 1”按钮、“下载”、“复制…”与“重新生成”按钮等，只校验可达不按下保存/复制/重新生成）；**结果预览弹窗** Enter 打开后焦点移入弹窗、焦点陷阱不逃逸、Tab 离开 `<video controls>` 内部控件后到达“关闭”按钮、按 Escape 关闭后焦点归还结果预览按钮（注：原生视频内部控件会吞掉 Escape，属浏览器行为）；**额度与套餐**流水筛选按钮组（`role="group"`“按流水类型筛选”）Tab 可达“全部”与“消耗”，Enter 切换后 `aria-pressed` 更新且桌面流水表只剩“消耗”类型，Shift+Tab 回到“全部”恢复；**设置页**经跳过导航链接进入主内容后，依次 Tab 经过昵称输入框、头像单选组（`role=radio`）、工作空间名称输入框、会话按钮（登录设备列表默认最多展示 5 个会话）、“显示其余 N 个设备（共 M 个）”折叠按钮直至“注销我的账户”全部有可见焦点指示且不离开 `main`；**登录设备列表折叠**：默认展示前 5 个会话（`aria-expanded=false`）→ 在“显示其余 …”按钮按 Enter 展开全部会话（按钮变“收起设备列表”、`aria-expanded=true`、焦点留在按钮上）→ Enter 收起（恢复 5 个）→ Tab 回“注销我的账户”；**列表筛选控件**（只读筛选，预期数量由 API 数据动态计算）：**作品库** Tab 到搜索框输入“图生视频”后列表过滤（数量与卡片数同 API 结果一致）→ Tab 到“清空搜索”Enter 恢复 → “按来源工具筛选”下拉框 ArrowDown 切到“图生视频”只剩该工具作品、ArrowUp 回“全部来源”恢复 → 下一站“按类型筛选”下拉框 ArrowDown 切到“视频”只剩视频作品、ArrowUp 回“全部类型”恢复 → “仅看收藏”Enter 只显示收藏作品（`aria-pressed=true`，当前为 0 个）、再 Enter 恢复；**任务中心**“按来源工具筛选”下拉框 ArrowDown 切到“图生视频”只剩该工具任务、ArrowUp 恢复；**素材库**搜索框输入“poster”过滤、“清空搜索”恢复，类型筛选按钮组（`role="group"`“按类型筛选”）“图片”Enter 后 `aria-pressed` 更新且只剩图片素材、Shift+Tab 回“全部”Enter 恢复 → “按分类筛选”下拉框 ArrowDown 到“商品”只剩该分类素材（当前 0 个）、ArrowUp 回“全部分类”恢复 → 下一站“按标签筛选”下拉框（无标签时仅“全部标签”）→ 下一站“排序方式”下拉框 ArrowDown 到“按名称”后首张素材名与 API `sort=name` 首条一致、ArrowUp 回“最新上传”首张恢复为最新素材；**确认注销账户弹窗**（只输入、不提交）Enter 打开后焦点位于 `#delete-password`、焦点陷阱 4 个可聚焦元素、键盘输入当前密码占位值与确认文本“注销账户”后“确认注销”按钮启用、Escape 关闭后焦点归还“注销我的账户”；**账户菜单** ArrowDown 到“退出登录”按 Enter 仅用键盘退出并回到 `/login`
  - `e2e/suites/keyboard.mjs`（**57 项**，只读、不需要复位）：仅用键盘（Tab / Shift+Tab / Enter / 方向键 / Escape）完成验收——登录页首次 Tab 聚焦公共页面“跳到主要内容”跳过导航链接（焦点时浮层可见，Enter 后焦点进入主内容区 #main-content，下一次 Tab 直达“邮箱”输入框），10 个 Tab 停靠点顺序（跳到主要内容 → 品牌链接 → 邮箱 → 密码 → 显示密码 → 登录 → 演示账号一键登录 → 免费注册 → 用户协议 → 隐私政策）且每站都有可见焦点指示（`:focus-visible` 且 outline/box-shadow 非空）；Shift+Tab 反向回到“演示账号一键登录”后按 Enter 完成登录进入 `/app`；**跳过导航链接**（`/app` 首次 Tab 聚焦“跳到主要内容”浮层、Enter 后焦点移到 `#main-content`、下一次 Tab 直接进入主内容区跳过侧栏）；`/app` 前 5 个 Tab 停靠点顺序（跳到主要内容 → 品牌链接 → 工作空间切换 → 开始新的创作 → 创作中心）与前 12 站焦点指示；Enter 打开“开始新的创作”弹窗后焦点移入、连续 Tab 焦点陷阱不逃逸、经过全部工具与“关闭”按钮后循环回到起点、Shift+Tab 反向到“关闭”、Escape 关闭后**焦点归还到触发按钮**；账户菜单 Enter 打开后焦点位于“个人设置”、ArrowDown 依次 个人设置 → 额度与套餐 → 帮助中心 → 退出登录、ArrowUp 反向、Escape 后焦点归还“账户菜单”按钮；**新建工作空间弹窗**（工作空间菜单 Enter 打开 → ArrowDown 到“新建工作空间”→ Enter 打开弹窗后焦点位于“工作空间名称”输入框 → 焦点陷阱 → Escape 关闭后**焦点归还“切换或新建工作空间”触发按钮**）；**其余 7 个工具工作台**（图生图 / 数字人 / 文生视频 / 图生视频 / 高清修复 / 视频反推提示词 / 混剪）均通过跳转链接直达主内容，Tab 依次经过主内容区全部表单控件（5–11 个）且均有可见焦点指示、不进入侧栏；Tab 到侧栏“文生图”按 Enter 跳转工具页；提示词 textarea 纯键盘输入生效、原生 `select#aspect-ratio` 方向键切换、Tab 可达“开始生成”按钮（不实际按下，避免创建任务与扣费）；**帮助中心公共页面**：`/app` 侧栏 Tab 到“帮助中心”链接（第 20 站）Enter 跳转 `/help`；首次 Tab 为公共页面“跳到主要内容”跳过导航链接（Enter 后焦点进入主内容区 #main-content，下一次 Tab 直达“新手教程”锚点）；整页重载后停靠点依次为 跳过导航链接 → 公共页头 3 个（品牌链接 → 登录 → 免费注册）与主内容区 7 个停靠点（4 个“帮助主题”锚点链接：新手教程 / 常见问题 / 生成失败怎么办 / 授权与合规说明；底部 3 个链接：返回工作台 / 隐私政策（占位）/ 用户协议（占位））均有可见焦点指示；Tab 到“生成失败怎么办”锚点链接 Enter 后 hash 变为 `#troubleshooting`、目标小节存在并滚动到位（`scrollY > 0`），下一次 Tab 直接落到目标之后的“返回工作台”链接（页内锚点激活后 `document.activeElement` 为 `BODY`，但顺序聚焦起点在目标之后）
  - `e2e/suites/keyboard-forms.mjs`（**14 项**，不需要复位）：键盘表单实际提交与恢复——设置页跳过导航链接进入主内容，首次 Tab 聚焦“昵称”输入框 `#profile-nickname` 并有焦点指示，`Ctrl+A` 全选并键入新昵称后 Tab 9 站到“保存资料”按钮（由禁用变为可用、有焦点指示）按 Enter 提交，`/auth/me` 读到新昵称；整页重载后再次用键盘改回原昵称并提交，`/auth/me` 恢复原值；工作空间名称输入 `#workspace-rename` 同样键盘改为新名称、Tab 到“保存名称”按 Enter 提交并验证新值，再键盘改回原名称提交恢复；**登录设备“下线该设备”**（真实撤销一个旧会话、不可恢复）：记录 `/auth/sessions` 的 50 条会话 → Tab 12 站到旧会话的“下线该设备”按钮（当前会话为“退出当前设备”）Enter → 出现“该设备已下线”提示，`/auth/sessions` 前后差集仅被点的那条旧会话且当前会话保留，会话列表自动刷新并仍默认折叠展示 5 个会话；结束校验昵称/头像/工作空间名称与套件开始时一致（异常时通过 API 兜底恢复）
  - `e2e/suites/motion.mjs`（**13 项**，只读、不需要复位，默认模式登录一次并把 storageState 复用给减弱模式上下文，全量运行时排在 `keyboard-forms` 之后、`generate` 之前）：动画减弱验收——默认模式（`reducedMotion: 'no-preference'`）下探针元素保持原动画与过渡时长（spin 1s 无限循环、pulse 2s 无限循环、fade 160ms、slide 200ms、transition 300ms），工具选择弹窗遮罩/内容/关闭按钮仍为 160ms/200ms/150ms，手机 390 视口首页点击“开始创作”时 `scrollIntoView` 使用 `smooth`；减弱模式（`reducedMotion: 'reduce'`）下 `matchMedia('(prefers-reduced-motion: reduce)')` 为 true，`globals.css` 全局规则把 spin/pulse/fade/slide 动画压缩为 0.01ms 且只播放 1 次、transform/width 过渡压缩为 0.01ms，工具选择弹窗与账户菜单打开后无仍在运行的动画（`getAnimations` 为空或全部 finished）、内容 `opacity=1` 且弹窗居中（无起始位移残留），Escape 关闭后焦点归还触发按钮，手机视口首页“开始创作”改用 `behavior: 'auto'` 瞬时滚动到 `#ai-tools`
  - `e2e/suites/keyboard-forms-data.mjs`（**22 项**，依赖 `media` 套件生成的素材，全量运行时排在 `media` 之后、`keyboard-dialogs` 之前）：数据态键盘表单实际提交与恢复——记录首个素材的原名/分类/标签；① **编辑素材**：列表视图 Tab 到“编辑 …”Enter 打开弹窗（焦点位于 `#asset-edit-name` 且为原名）→ `Ctrl+A` 键入 `键盘测试-{原名}` → Tab 到“保存修改”Enter → API 读到新名称且弹窗关闭 → 整页重载后键盘改回原名称提交，API 恢复原名；② **批量编辑**：键盘进入选择模式选中首个素材并 Shift+Tab 到“批量编辑”Enter → Tab 到 `#batch-add-tag` 键入“键盘测试标签”→ Tab 到“添加”Enter（出现“取消添加标签 键盘测试标签”，**焦点回到标签输入框**）→ Tab 到“应用到 1 个素材”Enter → API 读到新标签；再次打开批量编辑 Tab 到标签按钮 `#键盘测试标签`（`aria-pressed=false`）Enter 标记移除（`aria-pressed=true`）→ “应用到 1 个素材”Enter → 标签恢复原值；**2b 有标签时的“按标签筛选”**：整页打开素材库 Tab 9 站到“按标签筛选”下拉框（选项含 `#键盘测试标签`）→ ArrowDown 选中该标签只剩含此标签的素材（与 API 数据一致）→ ArrowUp 回“全部标签”恢复；移除标签后重新打开素材库，标签下拉框不再包含该标签且选中“全部标签”、列表为全部素材；③ **数据导出**：设置页 Tab 到“导出 JSON”Enter 触发下载 `mfaa-account-export.json`，JSON 为 `formatVersion: 1` 且含演示账号邮箱、不含 `passwordHash`/`tokenHash`；④ 结束校验素材名称/分类/标签与开始时一致（异常时 API 兜底恢复）
- **无障碍修复（随 a11y / keyboard 套件一并完成）**：`--warning` 颜色由 `32 95% 36%` 加深为 `32 95% 33%`（文字对比度 4.27 → 4.94）；新增 `components/ui/filter-tabs.tsx`（`role="group"` + 按钮 `aria-pressed`）替换任务中心状态筛选与额度流水筛选里没有对应 tabpanel 的 Radix Tabs；`DropdownMenu` 默认 `modal={false}`（打开账户菜单时不再把背景可聚焦元素置入 `aria-hidden`）；品牌链接 / 工作空间切换 / 账户菜单按钮改用 `sr-only` 文本或移除与可见文本不一致的 `aria-label`（`label-content-name-mismatch`）；登录页与注册页协议/隐私链接常驻下划线（`link-in-text-block`；注册页链接为 a11y 扩展审计公共页面时发现并修复）；数字人形象按钮移除多余的 `aria-label`（保留 `aria-pressed`）；素材卡片主按钮以内容作为可访问名称并前置 `sr-only`“预览：”；混剪素材网格与作品详情/任务结果的预览按钮把演示徽标等装饰元素标为 `aria-hidden`，`aria-label` 补充素材类型与已选片段序号；**弹窗关闭后焦点归还统一收敛到 `DialogContent`**（`components/ui/dialog.tsx`：`DialogOpenerCapture` 在弹窗打开、Portal 挂载时记录当前聚焦的触发元素，`onCloseAutoFocus` 中若元素仍连接则把焦点归还给它；不使用 Radix `DialogTrigger` 导致原先 Escape 关闭后焦点落到 `body`；支持可选的 `restoreFocusRef` 显式指定归还目标，优先于自动捕获）——覆盖工具选择弹窗、素材预览弹窗、作品详情预览弹窗、重命名弹窗等所有受控弹窗；**新建工作空间弹窗**的打开者是随即卸载的菜单项，无法自动捕获，故 `WorkspaceSwitcher` 以 `triggerRef` 记录“切换或新建工作空间”触发按钮并经 `onNewWorkspace(trigger)` 传给 `Sidebar` 的 `newWorkspaceTriggerRef`，再作为 `restoreFocusRef` 传入 `DialogContent`；**新增“跳到主要内容”跳过导航链接**（`components/layout/skip-to-main-link.tsx` 共用组件：`app-shell.tsx` 顶部用于登录后应用页面，`(auth)/layout.tsx`（/login、/register）、`help/page.tsx` 与 `legal/layout.tsx`（/legal/*）用于公共页面；`sr-only` 视觉隐藏、聚焦时以浮层显示，目标为各页 `<main id="main-content" tabIndex={-1}>`；键盘用户无需逐一 Tab 通过 20 余个侧栏导航链接或公共页头）；**作品详情素材预览按钮与 `job-result-panel.tsx` 结果预览按钮的 `aria-label` 追加可见演示徽标文本**（`预览作品素材 N · 演示结果/演示生成 · 模拟生成`、`预览结果 N · …`，非演示作品不加），修复数据态 axe `label-content-name-mismatch`（可见徽标文本须包含在可访问名称内）；`components/assets/asset-edit-dialog.tsx` 与 `asset-batch-edit-dialog.tsx` 的“添加”标签按钮在点击/Enter 后因输入框清空而变为 disabled（焦点原会丢到 `body`），现通过 `tagInputRef` 把焦点移回标签输入框；**动画减弱**：`app/globals.css` 增加 `@media (prefers-reduced-motion: reduce)` 全局规则（`animation-duration: 0.01ms !important`、`animation-iteration-count: 1 !important`、`transition-duration: 0.01ms !important`、`scroll-behavior: auto !important`），并新增 `lib/motion.ts`（`prefersReducedMotion()` / `scrollToBlock()`）替换首页“开始创作”与 7 个工具工作台提交后共 8 处 `scrollIntoView({ behavior: 'smooth' })`（显式 `behavior` 不受 CSS `scroll-behavior` 约束，reduce 时改传 `'auto'`）；**重排与文本间距**：`components/layout/public-header.tsx` 页头容器由固定 `h-14` 改为 `min-h-14 flex-wrap gap-x-3 gap-y-1.5 py-2`，按钮组加 `ml-auto`（320px + 文本间距下“登录 / 免费注册”自动换行而不再横向溢出约 10px；常规视口仍为单行 56px 高，视觉基线不变）
- **数据复位与夹具**：`pnpm e2e:reset`（`packages/db/scripts/reset-demo-data.mjs`）仅清空演示账号 `demo@mfaa.local` 所在工作空间的素材 / 作品 / 任务 / 结果 / 流水 / 审计并清理对应本地文件、恢复初始 200 点，并恢复演示账号昵称/头像（`演示用户` / `indigo`）与最早创建的种子工作空间名称（`演示工作空间`）默认值，不触碰其他账号数据与自建工作空间名称，拒绝非本地 SQLite；若演示账号已被 E2E 的“注销账户”破坏性用例注销（邮箱假名化为 deleted+<id>@deleted.invalid、status=DELETED、工作空间归档），reset 会按唯一匹配恢复演示账号默认邮箱/昵称/头像/演示密码（Demo12345!）并把其拥有的工作空间恢复为 ACTIVE；`e2e/run.mjs` 在运行声明了 `needsCleanState` 的套件（`visual`、`generate`、`media`）前各自自动复位一次（`E2E_SKIP_RESET=1` 跳过，此时套件自带初始状态校验并直接报错提示）；夹具 `e2e/fixtures/poster.png`（960×720）、`banner.png`（800×600）、`video-fixture.mp4` 随仓库保存
- **运行方式**：
  - 开发模式：终端 A `corepack pnpm dev`，终端 B `corepack pnpm e2e`（在 `visual` / `generate` / `media` 套件前各自自动复位演示数据；`pwa` 套件跳过，`visual` 套件在开发模式同样比对基线）
  - 生产构建（含 PWA 套件）：`corepack pnpm build` 后启动 API + Worker + `next start`（`pnpm --filter @mfaa/web start`），再运行 `corepack pnpm e2e`
  - 可选环境变量：`BASE_URL`、`E2E_SUITES=responsive,security,visual,keyboard,keyboard-forms,motion,generate,media,visual-data,keyboard-forms-data,keyboard-dialogs,a11y,pwa,keyboard-destructive`、`E2E_SKIP_RESET=1`、`E2E_HEADED=1`、`E2E_PWA=1`、`E2E_UPDATE_BASELINES=1`（重录视觉基线：空态 `E2E_SUITES=visual`；数据态 `E2E_SUITES=media,visual-data`）、`E2E_VISUAL_FORCE=1`（跨平台强制比对基线）、`BROWSER_PATH`；截图输出到 `e2e-artifacts/`（已加入 `.gitignore`）
- **CI 接入**：`.github/workflows/ci.yml` 新增独立的 `e2e` job（`ubuntu-latest`）：`pnpm install` → `pnpm db:setup` → `node node_modules/playwright-core/cli.js install --with-deps chromium` → `pnpm build` → 后台启动 API / Worker / `next start` 并等待 `/api/health`、`/login` 与 `worker.started` → `pnpm e2e`（生产构建模式，包含 PWA 与 a11y 套件）→ 失败时上传 `e2e-artifacts` 与 `api.log` / `worker.log` / `web.log`；job 中检测系统 `ffmpeg` 并写入 `FFMPEG_PATH`（Linux runner 无 `@ffmpeg-installer/linux-x64` 时使用系统 ffmpeg）。**该工作流已在 GitHub Actions 实际运行并全部通过**（2026-12-30，run [52742218103](https://github.com/chmtvwfd2n-png/github_ZJH/actions/runs/52742218103)：`verify` 173 秒、`e2e` 259 秒（Linux 上 `visual` 因基线绑定 Windows/Edge 自动跳过，350 项通过 / 0 失败 / 0 控制台与页面错误，含 `generate`/`media` 的系统 ffmpeg 转码）、`postgres-migration` 22 秒）

### PWA：可安装与离线提示页（阶段八切片）

- **Web App Manifest**（`apps/web/lib/pwa.ts` + `app/manifest.ts` → `/manifest.webmanifest`，`Content-Type: application/manifest+json`）：名称/短名“AI 创作工坊”、`start_url: /app`、`scope: /`、`display: standalone`、`lang: zh-CN`、`theme_color: #4F46E5`、`background_color: #F8FAFC`、三套图标（`/icons/icon-192.png`、`/icons/icon-512.png`、maskable `/icons/maskable-512.png`）；`apple-touch-icon`（`/apple-icon.png`，`app/apple-icon.png`）与 `appleWebApp` 元数据；根布局声明 `<link rel="manifest">`
- **Service Worker**（`apps/web/public/sw.js`，scope `/`）：仅在生产环境由 `PwaRegister`（`components/pwa/pwa-register.tsx`，挂载于根布局）注册；**开发环境不注册，并调用 `lib/pwa.ts` 的 `unregisterStalePwa()` 注销此前生产构建留下的 Service Worker、清理 `mfaa-pwa-*` 缓存**（避免 `next dev` 被残留 SW 接管导航/缓存旧静态资源，或在其未启动时回退到离线页）；安装时预缓存 `/offline`、`/manifest.webmanifest`、全部图标与 `/icon.svg` 并 `skipWaiting`，激活时清理旧版本缓存（`mfaa-pwa-*`）并 `clients.claim`；**页面导航网络优先**，断网/网络失败时回退到缓存的离线页；`/_next/static/*`、`/icons/*`、`/icon.svg`、`/apple-icon.png` 缓存优先；**`/api/*`、`/sw.js` 与其他请求不拦截**（API 数据与页面 HTML 均不缓存）
- **离线页**（`apps/web/app/offline/page.tsx`，静态路由 `/offline`）：显示“当前离线”标题、说明（“无法连接到服务……如果正在本地运行演示，请确认 API、Worker 与 Web 服务已启动，然后点击‘重试连接’”）与“重试连接”链接（整页跳转 `/app`），页面全部使用内联样式、不依赖样式表或客户端脚本，并已由 Service Worker 预缓存；**本地服务未启动时**，曾加载过生产构建且已安装 Service Worker 的浏览器访问任意页面会看到此页（属 PWA 离线回退设计，启动服务后点“重试连接”即可恢复）
- **验收方式**：`pnpm build` 后 `pnpm --filter @mfaa/web start`（生产构建才注册 Service Worker），首次访问后可在浏览器开发者工具 Application 面板看到 manifest / Service Worker / 缓存；断网后刷新或跳转任意页面会回退到 `/offline`

### 安全加固：安全响应头、CSP 与限流（阶段八切片）

- **API 安全响应头**（`apps/api/src/common/security-headers.ts`，Fastify `onSend` 钩子，覆盖成功响应、错误响应与 404）：`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`、`Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`、`Cross-Origin-Resource-Policy: same-origin`、`Cross-Origin-Opener-Policy: same-origin`；非签名文件接口附加 `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` 与缺省 `Cache-Control: no-store`；签名文件路由 `/api/v1/files/*` 不附加文档级 CSP、保留自身 `Cache-Control: private, max-age=60`；仅 `NODE_ENV=production` 且 `COOKIE_SECURE=true` 时附加 `Strict-Transport-Security`
- **Web 安全响应头与 CSP**（`apps/web/security-headers.mjs` + `next.config.mjs` 的 `headers()`，应用所有路由）：`Content-Security-Policy`（`default-src 'self'`；`script-src 'self' 'unsafe-inline'`，开发模式额外允许 `'unsafe-eval'`；`style-src 'self' 'unsafe-inline'`；`img-src 'self' data: blob:`；`media-src 'self' blob:`；`font-src 'self' data:`；`connect-src 'self'`，开发模式额外允许 `ws: wss:`；`worker-src 'self' blob:`；`manifest-src 'self'`；`object-src 'none'`；`base-uri 'self'`；`form-action 'self'`；`frame-ancestors 'none'`）、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy`、`Cross-Origin-Opener-Policy: same-origin`、`X-DNS-Prefetch-Control: off`，生产模式追加 HSTS；保留 `poweredByHeader: false`
- **速率限制**（`apps/api/src/common/rate-limit.ts`，`RateLimitGuard` 为第一个全局守卫，先于 CSRF 与会话认证）：进程内固定窗口计数（key 为「桶:客户端 IP」，表大小上限 10000，过期项按批量/满额淘汰），超限抛 `429 RATE_LIMITED` + `Retry-After` 响应头 + `X-RateLimit-Limit/Remaining/Reset`；分桶：`auth`（`POST /auth/login`、`/auth/register`、`/auth/demo-login`，默认 20 次 / 300 秒，按 IP 防暴力尝试）、`files`（`/api/v1/files/*`，默认 1200 次 / 60 秒）、`global`（其余 `/api/*`，默认 300 次 / 60 秒）；`/api/health`、`/api/ready` 与 OPTIONS 预检不计入。可用环境变量 `RATE_LIMIT_ENABLED`、`RATE_LIMIT_WINDOW_SECONDS`、`RATE_LIMIT_GLOBAL_MAX`、`RATE_LIMIT_AUTH_WINDOW_SECONDS`、`RATE_LIMIT_AUTH_MAX`、`RATE_LIMIT_FILES_MAX` 调整
- **验收方式**：`pnpm dev` 后访问任意页面/接口查看响应头；连续错误登录超过阈值返回 429（可在独立端口以 `RATE_LIMIT_AUTH_MAX=2` 启动 API 验证，不影响主进程 IP 桶）


### 混剪（阶段七，模拟演示）

- 工具入口：侧栏“AI 工具 → 混剪”、创作中心工具矩阵卡片与手机端核心入口可用（“可用（模拟演示）”标识）；页面 `/app/remix` 顶部明确提示：**不读取、不解析、不剪辑真实视频画面**，视频素材仅显示“视频素材占位卡”，成片为**无音轨的演示视频**，暂不支持音频素材、背景音乐与真实转场特效，**不代表真实剪辑成片**
- 表单：混剪素材（2–6 个，按选择顺序成为片段 1→n；新组件 `RemixAssetPicker`：可分别上传图片 JPG/PNG/WebP 或视频 MP4/MOV/WebM 进入素材库并自动追加，也可从素材库最近的图片/视频网格中点击添加/取消；已选列表支持上移/下移调整片段顺序与移除）、画面比例（9:16 / 16:9 / 1:1）、成片总时长（4/6/8 秒，尽量均分给各片段，余数帧分给靠前的片段）、转场方式（硬切 / 淡入淡出（叠化））、可选画面字幕（最多 40 字）
- 计价与预估：**12 点/秒**（占位价格：4/6/8 秒 = 48/72/96 点，与素材数量无关）；未选素材或参数非法时提交被拦截（服务端返回 `400 VALIDATION_ERROR`，含素材不足 2 个/超过 6 个/重复/不属于本空间/已删除/音频素材等）；余额不足时禁用提交并提示套餐页；该工具**不写授权确认记录**
- Mock 混剪（`MockRemixProvider`，复用 `mock-video.kit`）：图片素材读取真实图片文件，按所选比例 cover 裁剪并施加镜头缩放/平移运动示意（每片段 9 个关键帧逐帧线性插值）；视频素材**不读取视频文件**，仅按文件名渲染“视频素材占位卡”（确定性渐变配色 + 片段编号 + “Mock 演示不解析、不剪辑真实视频画面”）；转场“淡入淡出（叠化）”在片段结尾若干帧与下一片段首帧交叉淡化（最多 6 帧，按最短片段 1/3 缩短）；画面叠加“演示结果 · DEMO”徽标、斜向“演示结果 · MOCK · 非真实混剪成片”水印条、片段标签（`片段 i/n · 图片素材/视频素材 · 文件名`）、可选字幕条、提示行、进度条与页脚，写入 MP4 元数据（title/artist/comment/description/copyright）；H.264 / yuv420p / +faststart / 12fps / 无音轨；任务执行前任一素材被删除 → 永久失败 `REFERENCE_ASSET_NOT_FOUND` 并自动退款；图片文件缺失/无法解析时以 `REFERENCE_ASSET_NOT_FOUND` / `REFERENCE_IMAGE_INVALID` 永久失败；ffmpeg 不可用 → `VIDEO_ENCODER_UNAVAILABLE`
- 结果操作：结果面板展示演示视频封面（“演示生成 · 模拟生成”徽标）与混剪演示说明；预览弹窗 `<video>` 可直接播放；下载（`混剪-演示-<任务短ID>-<序号>.mp4`）；保存到素材（`kind = VIDEO`，带 WebP 封面与 `durationMs`）；保存到作品（`kind = VIDEO`，标题为“混剪作品”，可重命名）；“复制字幕”在填写了字幕时复制字幕文本；重新生成（同一任务参数重新合成演示视频）；失败/取消后重试
- 任务中心 / 作品库 / 素材库接入：任务摘要显示“素材数 · 比例 · 时长 · 转场 · 含字幕”（如“3 个素材 · 9:16 · 4 秒 · 淡入淡出（叠化） · 含字幕”）；素材库显示结果视频封面与时长；作品库可按类型（视频）与来源工具（混剪）筛选；再次创作跳转 `/app/remix?fromJob=<任务ID>` 预填比例/时长/转场/字幕并自动选中仍可用的素材（部分素材已不可用时提示重新选择）
- 真实模式（`PROVIDER_MODE=real`）：页面提示真实混剪供应商未配置并禁用提交；服务端返回 `503 PROVIDER_NOT_CONFIGURED`，不创建任务、不扣费；`RealRemixProvider` 仅为骨架
- 验收页流程（`pnpm dev` 后使用演示账号）：`/app/remix`

### 视频反推提示词（阶段七，模拟演示）

- 工具入口：侧栏“AI 工具 → 视频反推提示词”与创作中心工具矩阵卡片可用（“可用（模拟演示）”标识）；页面 `/app/video-to-prompt` 顶部明确提示：**不解析视频画面、音频或字幕内容**，仅根据视频文件信息与所选选项生成确定性的结构化提示词模板与结果卡片，**不代表对视频内容的真实理解**
- 表单：要分析的视频（必填，复用 `ReferenceAssetPicker` 的视频模式：上传 MP4/MOV/WebM 进入素材库并自动选中，或从素材库最近的视频中选择；必须属于当前工作空间且为视频素材）、复用目标（文生视频 / 图生视频 / 混剪）、分析重点（镜头与画面 / 节奏与剪辑 / 口播文案）
- 计价与预估：**15 点/次**（固定占位价格）；提交前实时显示服务端预计消耗与当前可用额度；未选视频或参数非法时提交被拦截（服务端返回 `400 VALIDATION_ERROR`，含视频不属于本空间、已删除、非视频素材）；余额不足时禁用提交并提示套餐页；网络异常后重试复用同一 `clientRequestId`（不重复扣费）；该工具**不写授权确认记录**
- Mock 反推（`MockVideoPromptProvider`）：**不读取也不解析视频文件内容**，只用资产的名称/类型/大小/时长（上传视频 `durationMs` 为空时按 8–15 秒示意）与所选选项，经确定性哈希从内置词条池生成 `textContent` 结构化提示词模板（首行“【模拟反推｜非真实视频理解，不解析视频画面内容】”、来源文件信息、复用目标与分析重点、提示词、三段式结构拆解、按重点给出的补充建议与免责声明），示意镜头数 3–5 个；同一视频 + 同一选项的结果完全一致（与任务 ID 无关）；再用 SVG + sharp 渲染 1080×1440 结果卡片 PNG（“演示结果 · DEMO”徽标、斜向“演示结果 · MOCK · 非真实视频理解”水印条、“Mock · 非真实视频理解”与页脚“不解析视频画面、音频或字幕内容”，自动折行、超长截断）+ EXIF/XMP 元数据 + WebP 缩略图（最长边 480px）；任务执行前视频被删除 → 永久失败 `REFERENCE_VIDEO_NOT_FOUND` 并自动退款
- 结果操作：结果面板展示结果卡片缩略图 + **结构化文本区块（`textContent`，可滚动查看）**、“演示生成 · 模拟生成”徽标与反推演示说明；预览弹窗同时展示卡片图片（1080×1440）与模板文本；下载（`视频反推提示词-演示-<任务短ID>-<序号>.png`）；**保存到素材**（卡片图按 `kind = IMAGE` 保存）；**保存到作品**（`kind = IMAGE`，标题为“视频反推提示词作品”，可重命名）；“复制提示词”在输入无文案时自动复制结果模板文本；重新生成（模板一致）；失败/取消后重试
- 任务中心 / 作品库 / 素材库接入：任务摘要显示“复用目标标签 · 分析重点标签”（如“文生视频 · 镜头与画面”）；作品库可按类型（图片）与来源工具（视频反推提示词）筛选；再次创作跳转 `/app/video-to-prompt?fromJob=<任务ID>` 预填复用目标/分析重点，并在视频仍可用时自动选中（已不可用时提示重新选择）
- 真实模式（`PROVIDER_MODE=real`）：页面提示真实视频反推供应商未配置并禁用提交；服务端返回 `503 PROVIDER_NOT_CONFIGURED`，不创建任务、不扣费；`RealVideoPromptProvider` 仅为骨架
- 验收页流程（`pnpm dev` 后使用演示账号）：`/app/video-to-prompt`

### 高清修复（阶段七，模拟演示）

- 工具入口：侧栏“AI 工具 → 高清修复”与创作中心工具矩阵卡片可用（“可用（模拟演示）”标识）；页面 `/app/upscale` 顶部明确提示：结果由本地程序使用 Lanczos3 重采样放大并可选锐化，带水印与 EXIF/XMP 元数据，**不是 AI 超分，不会凭空补出真实细节**
- 表单：待修复图片（必填，复用 `ReferenceAssetPicker`：上传新图进入素材库并自动选中，或从素材库最近的图片中选择；必须属于当前工作空间且为图片素材）、放大倍数（2× · 10 点 / 4× · 20 点，默认 2×）、锐化强度（0–1，默认 0.5，滑块；0 表示只放大不锐化）
- 计价与预估：2× = 10 点、4× = 20 点（占位价格）；提交前实时显示服务端预计消耗、原图 → 输出尺寸估算（`原图 960×720 → 输出约 1920×1440`，长边超过 4096 时等比截断并提示实际倍数）与当前可用额度；未选图片或参数非法时提交被拦截（服务端返回 `400 VALIDATION_ERROR`，含图片不属于本空间、已删除、非图片素材）；余额不足时禁用提交并提示套餐页；网络异常后重试复用同一 `clientRequestId`（不重复扣费）；该工具**不写授权确认记录**
- Mock 高清修复（`MockUpscaleProvider`）：读取待修复图片（任务执行前图片被删除 → 永久失败 `REFERENCE_IMAGE_NOT_FOUND` 并自动退款）→ 按 EXIF 方向修正原图宽高 → `rotate → resize(fit: fill, kernel: lanczos3)` 放大到目标尺寸（`upscaleTargetSize`：倍数 × 原尺寸，长边 > 4096 等比截断）→ 锐化强度 > 0 时 `sharpen({ sigma: 0.5 + sharpen × 1.5 })` → 叠加水印层（左上“演示生成 · DEMO”徽标、斜向“演示生成 · MOCK · 本地放大非 AI 超分”水印条、页脚“Lanczos3 本地放大与锐化（非 AI 超分）· 倍数 · 锐化强度”）→ 输出 PNG（`compressionLevel: 9`）并写入 EXIF（ImageDescription/Software/Artist/Copyright）与 XMP（dc:description）标明 Mock 本地放大 → WebP 缩略图（最长边 480px）；不需要 ffmpeg；中止/失败会清理已写文件
- 结果操作：结果卡片显示缩略图、“演示生成 · 模拟生成”徽标与高清修复演示说明；预览弹窗展示完整 PNG 并可直接下载（`高清修复-演示-<任务短ID>-<序号>.png`）；**保存到素材**（`kind = IMAGE`，`source = GENERATION`）；**保存到作品**（`kind = IMAGE`，标题为“高清修复作品”，可重命名）；重新生成；失败/取消后重试
- 任务中心 / 作品库 / 素材库接入：任务摘要显示“放大 N× · 锐化 X / 不锐化”；作品库可按类型（图片）与来源工具（高清修复）筛选；再次创作跳转 `/app/upscale?fromJob=<任务ID>` 预填放大倍数与锐化强度，并在原图仍可用时自动选中（已不可用时提示重新选择）
- 真实模式（`PROVIDER_MODE=real`）：页面提示真实高清修复供应商未配置并禁用提交；服务端返回 `503 PROVIDER_NOT_CONFIGURED`，不创建任务、不扣费；`RealUpscaleProvider` 仅为骨架
- 验收页流程（`pnpm dev` 后使用演示账号）：`/app/upscale`

### 图生视频（阶段七，模拟演示）

- 工具入口：侧栏“AI 工具 → 图生视频”与创作中心工具矩阵卡片可用（“可用（模拟演示）”标识）；页面 `/app/image-to-video` 顶部明确提示：结果为本地合成的示例视频（以参考图为底图，叠加风格色调与镜头缩放/平移运动 + 画面描述文字排版示意，最多 3 个镜头 + 可选字幕条），带水印与视频元数据，**不是真实 AI 视频，不解析画面语义，不会让物体真正动起来**
- 表单：参考图（必填，复用 `ReferenceAssetPicker`：上传新图进入素材库并自动选中，或从素材库最近的图片中选择；必须属于当前工作空间且为图片素材）、画面描述（1–300 字）、画面字幕（可选，≤40 字）、运动幅度（0.1–1，默认 0.6，滑块：控制参考图镜头推近与平移的幅度）、视频风格（6 种，仅影响色调与叠加层文案）、画面比例（9:16 540×960 / 16:9 960×540 / 1:1 640×640）、时长档位（4 秒 · 60 点 / 6 秒 · 90 点 / 8 秒 · 120 点，默认 6 秒）
- 计价与预估：按视频时长 **15 点/秒**（占位价格）；提交前实时显示服务端预计消耗（含“N 秒 × 15 点/秒”）与当前可用额度；未选参考图或参数非法时提交被拦截（服务端返回 `400 VALIDATION_ERROR`，含参考图不属于本空间、已删除、非图片素材）；余额不足时禁用提交并提示套餐页；网络异常后重试复用同一 `clientRequestId`（不重复扣费）；该工具**不写授权确认记录**（不涉及人物肖像/声音克隆）
- Mock 演示视频（`MockVideoProvider` 图生视频模式）：用 `StorageProvider.getBuffer` 读取参考图（任务执行前参考图被删除 → 永久失败 `REFERENCE_IMAGE_NOT_FOUND` 并自动退款）→ 按镜头渲染 9 个镜头运动关键帧（sharp `rotate → resize(cover, position: attention) → extract`：放大倍数随关键帧递增，平移位置在可移动范围内移动，相邻镜头方向交替；缩放范围 ≈ 3%–12%，平移幅度随运动幅度增大）→ 叠加透明叠加层（风格色调渐变、底部压暗渐变、“参考图合成 · 镜头运动示意”标签、“演示结果 · DEMO”徽标、圆形播放图形、斜向“演示结果 · MOCK · 非真实 AI 生成”水印条、“镜头 x/y · 风格 · 文字排版示意”标签、带暗色圆角卡片底的画面描述文字、可选字幕条、说明与页脚、进度条轨道）→ 逐帧在相邻关键帧间线性插值实现平滑运动 + 进度条填充 → 本地 ffmpeg 编码为 H.264 / yuv420p / `+faststart` 的 MP4（12fps、无音轨、4/6/8 秒）+ WebP 封面（复用第 1 个镜头第 1 个关键帧，最长边 480px）；MP4 元数据 title/artist/comment/description/copyright 标明 Mock 演示与非真实 AI 生成；中止/失败会清理已写文件与临时目录；ffmpeg 不可用时任务永久失败 `VIDEO_ENCODER_UNAVAILABLE` 并自动退款
- 结果操作：结果卡片显示封面 + 播放图标、“演示结果 · 模拟生成”徽标与图生视频演示说明；预览弹窗内嵌 `<video controls>` 播放；下载（`图生视频-演示-<任务短ID>-<序号>.mp4`）；**保存到素材**（`kind = VIDEO`，带海报缩略图与时长）；**保存到作品**（`kind = VIDEO`，标题取画面描述前 18 字）；复制提示词；重新生成；失败/取消后重试
- 任务中心 / 作品库 / 素材库接入：任务摘要显示“风格 · 比例 · N 秒 · 运动幅度 X · 提示词 N 字（· 含字幕）”；作品库可按类型（视频/图片）与来源工具（图生视频）筛选；作品详情与素材库对视频素材用 `<video>` 预览并显示海报；再次创作跳转 `/app/image-to-video?fromJob=<任务ID>` 预填画面描述/字幕/运动幅度/风格/比例/时长，并在原参考图仍可用时自动选中（已不可用时提示重新选择）
- 真实模式（`PROVIDER_MODE=real`）：页面提示真实视频生成供应商未配置并禁用提交；服务端返回 `503 PROVIDER_NOT_CONFIGURED`，不创建任务、不扣费；`RealVideoProvider` 仅为骨架
- 验收页流程（`pnpm dev` 后使用演示账号）：`/app/image-to-video`

### 文生视频（阶段七，模拟演示）

- 工具入口：侧栏“AI 工具 → 文生视频”与创作中心工具矩阵卡片可用（“可用（模拟演示）”标识）；页面 `/app/text-to-video` 顶部明确提示：结果为本地程序合成的示例视频（动态图形 + 画面描述文字排版示意，最多 3 个镜头），带水印与视频元数据，**不是真实 AI 视频，不解析画面语义**
- 表单：画面描述（1–300 字，实时字数与“分镜文字排版示意”提示）、画面字幕（可选，≤40 字，叠加在每段画面底部）、视频风格（产品展示 / 门店探店 / 节日促销 / 品牌宣传 / 科技感 / 清新生活，仅影响配色与装饰图形）、画面比例（9:16 540×960 / 16:9 960×540 / 1:1 640×640）、时长档位（4 秒 · 40 点 / 6 秒 · 60 点 / 8 秒 · 80 点，默认 6 秒）
- 计价与预估：按视频时长 **10 点/秒**（占位价格）；提交前实时显示服务端预计消耗（含“N 秒 × 10 点/秒”）与当前可用额度；余额不足时禁用提交并提示套餐页；提交中禁用按钮，网络异常后重试复用同一 `clientRequestId`（不重复扣费）；参数非法（空描述、超长、非法风格/比例/时长档位、未知字段）被服务端拒绝且不建任务、不扣费；该工具不涉及人物肖像/声音克隆，**不写授权确认记录**
- Mock 演示视频（`MockVideoProvider`）：sharp 渲染每个镜头的整帧图层（风格渐变背景、顶部“演示结果 · DEMO”徽标、“程序合成 · 动态图形示意”标签、圆形播放图形、斜向“演示结果 · MOCK · 非真实 AI 生成”水印条、“镜头 x/y · 风格 · 文字排版示意”标签、画面描述分镜文字、可选字幕条、说明与页脚、进度条轨道）→ JS 逐帧叠加按确定性轨迹漂移的半透明方块与进度条 → 本地 ffmpeg（`@ffmpeg-installer/ffmpeg`，可用 `FFMPEG_PATH` 覆盖）编码为 H.264 / yuv420p / `+faststart` 的 MP4（12fps、无音轨、4/6/8 秒）+ WebP 封面（复用第 1 个镜头画面，最长边 480px）；MP4 元数据 title/artist/comment/description/copyright 标明 Mock 演示与非真实 AI 生成；同一任务的画面确定可复现；中止/失败会清理已写文件与临时目录；ffmpeg 不可用时任务永久失败 `VIDEO_ENCODER_UNAVAILABLE` 并自动退款
- 画面描述排版：按字符宽度折行（中文避头标点不出现在行首）并均分到最多 3 个镜头（每镜头 9:16 / 1:1 最多 4 行、16:9 最多 3 行，超出部分以省略号截断）
- 结果操作：结果卡片显示封面 + 播放图标、“演示结果 · 模拟生成”徽标与文生视频演示说明；预览弹窗内嵌 `<video controls>` 播放（支持进度拖动）；下载（`文生视频-演示-<任务短ID>-<序号>.mp4`）；**保存到素材**（`kind = VIDEO`，带海报缩略图与时长）；**保存到作品**（`kind = VIDEO`，标题取画面描述前 18 字）；复制提示词；重新生成；失败/取消后重试
- 任务中心 / 作品库 / 素材库接入：任务摘要显示“风格 · 比例 · N 秒 · 提示词 N 字（· 含字幕）”；作品库可按类型（视频/图片）与来源工具（文生视频）筛选；作品详情与素材库对视频素材用 `<video>` 预览并显示海报；再次创作跳转 `/app/text-to-video?fromJob=<任务ID>` 预填画面描述/字幕/风格/比例/时长
- 真实模式（`PROVIDER_MODE=real`）：页面提示真实视频生成供应商未配置并禁用提交；服务端返回 `503 PROVIDER_NOT_CONFIGURED`，不创建任务、不扣费；`RealVideoProvider` 仅为骨架，未编造任何供应商接口
- 验收页流程（`pnpm dev` 后使用演示账号）：`/app/text-to-video`

### 数字人口播（阶段六，模拟演示）

- 工具入口：侧栏“AI 工具 → 数字人”、创作中心快捷创作与工具矩阵、手机端核心入口卡片均可用（“可用（模拟演示）”标识）；页面 `/app/avatar` 顶部明确提示：仅使用平台**预设演示形象与演示音色**，不开放上传真人肖像或声音克隆；结果为本地合成的示例视频（字幕排版示意 + 模拟波形条），带水印与视频元数据，**不包含真实口播语音与真实数字人口型**
- 预设选项：4 个原创演示形象（小雅 / 阿明 / 乐乐 / 陈老师，含展示用渐变色）、4 个演示音色（温和女声 / 沉稳男声 / 清亮女声 / 磁性男声，仅用于字幕/标签展示，不合成语音）、语速 0.8–1.5（默认 1.0）、画面比例 9:16 竖屏（540×960）与 16:9 横屏（960×540）
- 表单：口播文案（1–500 字，实时字数与时长估算：每秒 5 字 × 语速，限制 4–12 秒）、语速滑块、画面比例、**授权确认**（4 条声明 + 必填勾选“我已阅读并同意以上授权声明”，未勾选时提交被拦截并聚焦勾选框）
- 计价与预估：按文案长度 **15 点 / 100 字**（占位价格，不足 100 字按 100 字计）；提交前实时显示服务端预计消耗、预计演示时长与当前可用额度；余额不足时禁用提交并提示套餐页；提交中禁用按钮，网络异常后重试复用同一 `clientRequestId`（不重复扣费、不重复写授权记录）
- 授权确认记录：提交时在与扣费、创建任务同一事务内写入只追加的 `ConsentRecord`（`type = AVATAR_DIGITAL_HUMAN_AUTHORIZATION`、`documentVersion = v1`、4 条声明原文、SHA-256 哈希、`jobId`），审计 `job.submit` 记录声明类型/版本/哈希；重复请求不重复写入；重试/重新生成会为新任务写入新记录；取消/失败后记录保留；未勾选授权或参数非法时不创建任务、不扣费、不写记录
- Mock 演示视频（`MockAvatarProvider`）：sharp 渲染背景与字幕图层 → JS 逐帧合成（模拟波形条 + 进度条）→ 本地 ffmpeg（`@ffmpeg-installer/ffmpeg`，可用 `FFMPEG_PATH` 覆盖）编码为 H.264 / yuv420p / `+faststart` 的 MP4（12fps、无音轨、4–12 秒）+ WebP 封面（最长边 480px）；画面上有“演示结果 · DEMO”徽标、“预设演示形象 · 非真实人物”标签、斜向“演示结果 · MOCK · 非真实数字人”水印条、模拟波形示意说明与页脚“Mock 演示（不含真实语音与口型）”；MP4 元数据 title/artist/comment/description/copyright 标明 Mock 演示与非真实数字人；同一任务的画面确定可复现；中止/失败会清理已写文件与临时目录；ffmpeg 不可用时任务永久失败 `AVATAR_ENCODER_UNAVAILABLE` 并自动退款
- 结果操作：结果卡片显示封面 + 播放图标、“演示结果 · 模拟生成”徽标与演示说明；预览弹窗内嵌 `<video controls>` 播放（支持进度拖动）；下载（`数字人-演示-<任务短ID>-<序号>.mp4`）；**保存到素材**（素材 `kind = VIDEO`，带封面缩略图与时长）；**保存到作品**（作品 `kind = VIDEO`，标题取口播文案前 18 字）；复制口播文案；重新生成（新任务并写入新授权记录）；失败/取消后重试
- 任务中心 / 作品库 / 素材库接入：任务列表摘要显示“形象 · 音色 · 语速 · 文案 N 字”；作品库可按类型（视频/图片）与来源工具（数字人）筛选；作品详情与素材库对视频素材用 `<video>` 预览并显示海报；再次创作跳转 `/app/avatar?fromJob=<任务ID>` 预填形象/音色/文案/语速/比例，但**授权确认必须重新勾选**
- 真实模式（`PROVIDER_MODE=real`）：页面提示真实数字人供应商未配置并禁用提交；服务端返回 `503 PROVIDER_NOT_CONFIGURED`，不创建任务、不扣费、不写授权记录；`RealAvatarProvider` 仅为骨架，未编造任何供应商接口
- 验收页流程（`pnpm dev` 后使用演示账号）：`/app/avatar`

### 作品库、任务中心与首页（阶段五）

- **作品库** `/app/works`：
  - 展示“保存到作品”写入的作品卡片：封面缩略图（演示作品带“演示生成”徽标）、标题、来源工具、素材数量、创建时间、收藏状态
  - 搜索（标题关键词，300ms 防抖）、来源工具筛选、类型筛选（图片/音频/视频）、仅看收藏、重置筛选；游标分页“加载更多”；空状态与“清空搜索”
  - 卡片上一键收藏/取消收藏；点击进入作品详情
- **作品详情** `/app/works/[id]`：
  - 素材网格（关联素材，宽高与文件名），点击或“预览”打开预览弹窗并可直接下载（保留原文件名）
  - 收藏/取消收藏、重命名（1–60 字符）、删除（二次确认；**仅软删除作品记录，不删除素材库素材与来源任务结果**，删除后返回列表）
  - 覆盖/失效处理：素材全部被删除后提示“作品素材已全部删除”，封面回退到剩余素材
  - 再次创作：按来源工具跳转到 `/app/text-to-image?fromJob=<任务ID>`、`/app/image-to-image?fromJob=<任务ID>`、`/app/avatar?fromJob=<任务ID>`、`/app/text-to-video?fromJob=<任务ID>`、`/app/image-to-video?fromJob=<任务ID>`、`/app/upscale?fromJob=<任务ID>` 或 `/app/video-to-prompt?fromJob=<任务ID>`，工具页读取来源任务的原始输入预填表单（参考图/待修复图片/待分析视频仍可用时自动选中；数字人预填形象/音色/文案/语速/比例，授权确认需重新勾选；文生视频预填画面描述/字幕/风格/比例/时长；图生视频另预填运动幅度；高清修复预填放大倍数与锐化强度；视频反推提示词预填复用目标/分析重点）
  - 作品级接口：`GET /workspaces/:wid/works`、`GET/PATCH/DELETE /works/:workId`（契约 `packages/contracts/src/works.ts`）；重命名/收藏与删除写入审计 `work.update` / `work.delete`；非成员统一 404
- **任务中心** `/app/jobs`：
  - 状态 Tabs（全部 / 进行中 / 已完成 / 失败 / 已取消）+ 来源工具筛选 + “加载更多”；列表项展示工具、状态徽标、演示徽标、提交时间、消耗/退回额度、脱敏输入摘要、进度条、失败原因与错误码、结果缩略图与数量
  - 列表含 `queued/running` 任务时每 1.5 秒自动刷新，全部任务进入终态后**停止轮询**；支持“刷新列表”
  - 进行中任务可取消（额度退回）；失败/已取消任务可“重试”（创建新任务、重新计价扣费并跳转到新任务详情）
- **任务详情** `/app/jobs/[id]`：复用工具页的任务进度与结果面板（1.5 秒轮询、终态停止、取消、失败重试、预览/下载、保存到素材/作品、复制提示词）；“重新生成”以当前任务为 `retryOfJobId` 创建新任务并跳转到新任务详情（重新扣费）；显示来源任务（由旧任务重试/重新生成而来时）
- **首页**：统计卡片显示真实额度、存储用量、套餐与“素材 / 作品 / 任务”数量；新增“最近作品”（最多 3 个，含封面/演示徽标/收藏，链接到作品详情）与“最近任务”（最多 3 个，进行中时自动刷新，链接到任务详情/任务中心）
- **导航**：侧栏“资产与记录”的素材库、作品库、任务中心均已开放；手机端底部导航为首页 / 素材 / 作品 / 我的，任务中心可从首页“最近任务 → 任务中心”进入
- **额度与套餐** `/app/plans`：只读展示可用额度、套餐与额度流水（赠送/消耗/退回），支付按钮保持禁用并显示“支付即将开放”
- 桌面（1440）与手机（390）均无横向溢出；全流程无控制台错误

### 文生图 / 图生图（阶段四，模拟演示）

- 工具入口：侧栏、创作中心工具卡片与快捷创作均已可用（“可用（模拟演示）”标识）；页面顶部明确提示结果为本地程序合成的演示图片，不调用任何外部 AI 服务
- 文生图表单：提示词（≤500 字）、负向提示词（可选，≤300 字）、画面比例（1:1 / 3:4 / 4:3 / 16:9 / 9:16）、风格（营销海报 / 极简留白 / 电商主图 / 国潮 / 清新自然 / 科技未来）、生成数量（1–4 张）；10 点/张（占位价格）
- 图生图表单：参考图（上传新图进入素材库后再选，或直接选素材库最近的图片）、重绘强度（0.05–1，滑块）、提示词、负向提示词、风格；15 点/次（占位价格）；参考图必须属于当前工作空间且为图片素材
- 提交前实时显示服务端**预计消耗**与当前可用额度；余额不足时禁用提交并给出差额与套餐页入口；提交中按钮禁用并显示加载态，网络异常后重试复用同一 `clientRequestId`（不重复扣费）
- 任务进度与结果面板：每 1.5 秒轮询任务详情，进入终态后停止；展示排队/处理中进度，可取消运行中任务（额度退回）
- Mock 图片（`MockImageProvider`）：用 sharp + SVG 本地合成 PNG（按比例 1024×1024 / 768×1024 / 1024×768 / 1280×720 / 720×1280）与 WebP 缩略图（最长边 480px）；画面上有斜向“演示生成 · MOCK · 非真实 AI 生成”水印条与“演示生成 · DEMO”徽标；文件内嵌 EXIF（ImageDescription/Software/Artist/Copyright）与 XMP（dc:description）标注 Mock 演示；图生图会对参考图缩放/调色/模糊后叠加风格色罩与文字；同一任务与序号的输出确定可复现
- 结果操作：预览弹窗、下载（原文件名 `文生图-演示-<任务短ID>-<序号>.png`）、**保存到素材**（复制到素材独立存储键，`source=GENERATION`，受素材数量上限与空间配额约束，幂等，删除后可重新保存恢复）、**保存到作品**（同一任务的结果归入同一作品并关联素材，可在作品库 `/app/works` 中查看）
- 任务操作：复制提示词（从任务详情读取原始输入）、重新生成（以 `retryOfJobId` 创建新任务并重新计价扣费）、失败/取消后重试（创建新任务并重新扣费，原任务保持终态）
- 失败退款：图片处理器永久失败或重试耗尽/超时 → 自动退回额度并显示原因、错误码与退款说明
- 真实模式（`PROVIDER_MODE=real`）：页面提示真实供应商未配置并禁用提交；服务端返回 `503 PROVIDER_NOT_CONFIGURED`，不创建任务、不扣费；`RealImageProvider` 仅为骨架，未编造任何供应商接口
- 验收页流程（`pnpm dev` 后使用演示账号）：`/app/text-to-image`、`/app/image-to-image`

### 任务队列与额度流水内核（阶段三）

- 服务端工具注册表与计价：只有已注册且开放的工具可提交，输入由 Zod 校验；`mock.echo` 是内部回环测试工具（不生成真实内容、演示标识 `isDemo=true`），生产环境默认不注册、模拟引擎以外不可用，也不出现在界面与工具目录中
- 预计消耗接口（只读，不扣费、不建任务）与提交接口：服务端计价；事务内**条件扣减**（`available >= cost` 才扣减）并写 `CONSUME` 流水，并发提交不会出现负余额；余额不足返回 `402 INSUFFICIENT_CREDITS` 且不创建任务
- 提交幂等：同一 `clientRequestId` 重复请求返回同一任务、只扣一次费；同键不同请求返回 `409 IDEMPOTENCY_CONFLICT`；入队失败自动标记失败并退回额度
- 任务状态机：`queued → running → succeeded / failed`，`queued / running → cancelled`；终态不可再迁移（取消/重试返回 `409`）；取消与完成竞争时以带条件的更新为准，迟到的结果被丢弃
- 自动重试：可重试错误在尝试次数未耗尽时重新排队（不重复扣费），耗尽 / 永久错误 / 超时 → `failed` 并在同一事务**恰好退款一次**（退款流水幂等键 `job:{id}:refund`）；用户重试创建新任务（`retryOfJobId` 指向旧任务）并重新计价扣费
- Worker 进程（`apps/worker`）：轮询领取数据库队列任务、定时心跳续期租约、上报进度事件；执行超时中止处理器；心跳过期的 running 任务（如 Worker 崩溃）由清理器重新排队或失败退款
- 可观测与审计：`JobEvent` 任务时间线、`ProviderInvocation` 调用日志（参数摘要 + 输入哈希 + 长度，**不记录原文**）、`AuditLog`（`job.submit/cancel/retry/succeeded/failed/requeued/timeout`）；Worker 结构化日志不含密码、Token、密钥与完整提示词
- 任务查询 API：列表（状态筛选、工具过滤、游标分页）、详情、事件时间线；非成员一律 404。任务中心界面见上方阶段五
- 队列端口 `JobQueue`：数据库轮询适配器可用；Redis/BullMQ 适配器为骨架（`QUEUE_DRIVER=redis` 时 API 返回 503、Worker 启动失败）

手工验证内核（仅开发环境，`pnpm dev` 运行时；`mock.echo` 不在界面暴露）：

```bash
# 1) 演示登录并保存 Cookie
curl -c cookies.txt -H "Content-Type: application/json" -H "Origin: http://localhost:3000" -X POST http://localhost:3000/api/v1/auth/demo-login
# 2) 取 CSRF Token 与工作空间 ID（工作空间 ID 在返回 JSON 的 workspaces[0].id）
CSRF=$(grep mfaa_csrf cookies.txt | awk '{print $7}')
# 3) 预估（把 <WID> 换成工作空间 ID）
curl -b cookies.txt -H "Content-Type: application/json" -H "X-CSRF-Token: $CSRF" -H "Origin: http://localhost:3000" \
  -X POST http://localhost:3000/api/v1/workspaces/<WID>/jobs/estimate -d '{"toolKey":"mock.echo","input":{"text":"hello"}}'
# 4) 提交任务（clientRequestId 为 UUID）；随后 GET /api/v1/jobs/<任务ID> 观察 Worker 处理进度
curl -b cookies.txt -H "Content-Type: application/json" -H "X-CSRF-Token: $CSRF" -H "Origin: http://localhost:3000" \
  -X POST http://localhost:3000/api/v1/workspaces/<WID>/jobs \
  -d '{"toolKey":"mock.echo","input":{"text":"hello","delayMs":1000},"clientRequestId":"'$(node -e "console.log(crypto.randomUUID())")'"}'
```

### 素材库（阶段二）

- 上传图片（JPG/PNG/WebP，≤10MB）、音频（MP3/WAV/OGG/M4A，≤20MB）、视频（MP4/MOV/WebM，≤200MB）：点击选择或拖拽，多文件排队逐个上传并显示进度，失败可在上传队列查看原因并重试
- 服务端以文件头魔数识别真实类型（不信任扩展名与声明的 MIME），校验声明类型一致性、单文件大小、工作空间素材数量上限（默认 200）与存储空间配额
- 图片使用 sharp 校验可解析性、记录宽高并生成最长边 480px 的 WebP 缩略图（不放大）；音频/视频不转码、不生成缩略图
- 文件保存在非公开的本地目录（默认 `data/uploads`），一切访问通过带有效期的 HMAC-SHA256 签名地址；视频/音频支持 Range 拖动播放
- 列表（分页加载更多）与网格两种视图；按类型页签、分类、标签、名称关键词筛选，支持排序（最新/最早/名称/大小）
- 预览（图片/视频/音频）、下载（保留原文件名）、编辑（名称、分类、标签，单素材最多 10 个标签）
- 批量选择（当前列表最多 100 个）、批量编辑（分类、添加/移除标签）与批量删除；任一素材不可访问时整批不生效
- 删除为软删除并尽力清理物理文件（原文件 + 缩略图），立即释放用量；账户注销时同步清理该用户素材的物理文件
- 所有关键操作写入审计日志（`asset.upload/update/delete/batch_update/batch_delete`）

### 账户与工作空间（阶段一）

- 邮箱注册 / 登录 / 退出、演示账号一键登录（仅 `DEMO_MODE=true`）、会话列表与吊销
- 个人资料：昵称、8 个原创预设渐变头像
- 工作空间：注册自动创建个人空间与免费订阅，赠送 200 点初始额度并写入额度流水；支持切换、新建（最多 5 个）、改名、成员只读列表
- 额度流水（只追加、幂等键唯一）、套餐只读展示（支付接口返回 501，不扣款）
- 账户数据导出（JSON）、账户注销（密码 + 确认文本，会话立即失效、PII 假名化）
- 桌面端（侧栏 + 顶栏 + 面包屑）与手机端（顶部品牌栏 + 底部导航）应用外壳
- 设计系统与基础组件，开发环境验收页 `/design`
- 工具目录、各工具“即将开放”说明页、帮助中心、隐私政策与用户协议占位页

## 尚未实现（如实声明）

- 其余 AI 工具（视频换人，需授权，保持禁用）
- 真实 AI Provider 接入（文生图/图生图/数字人/文生视频/图生视频/高清修复/视频反推提示词均为 Mock 演示，真实供应商适配器仅骨架）、真实内容审核
- 数字人的真人肖像上传、声音克隆、真实语音合成与口型驱动、授权记录查询/撤销界面
- 文生视频/图生视频的真实视频生成、配音/配乐/转场、物体/人物动作、镜头拉远或旋转、多参考图/首尾帧、镜头级编辑
- 高清修复的 AI 超分（去模糊/降噪/人脸修复）、自定义尺寸或倍数、JPG/WebP 输出选项
- 视频反推提示词的真实视频理解（不解析画面/音频/字幕）、自定义模板风格与输出语言、分镜数量/时长配置
- 混剪的真实视频剪辑（不读取/不剪辑视频画面，视频素材仅为占位卡）、音频素材与背景音乐、真实转场特效（叠化仅为帧混合示意）、素材裁剪/镜头级编辑与 AI 配乐配音
- 真实支付、真实微信登录、小程序
- Redis/BullMQ 队列适配器（仅骨架）、云端对象存储（S3/OSS 仅骨架）、视频/音频缩略图与转码、对象存储清理补偿任务
- 作品的批量操作/公开分享/打包下载、任务 SSE 实时推送
- 详细清单见 [docs/known-limitations.md](docs/known-limitations.md)

## 技术栈

- **包管理 / 结构**：pnpm workspace（`apps/*`、`packages/*`）
- **Web**：Next.js 15 App Router + React 19 + TypeScript + Tailwind CSS 3 + shadcn/ui 风格组件（Radix）+ lucide-react + TanStack Query + React Hook Form + Zod；`next.config.mjs` `headers()` 统一附加 CSP 等安全响应头（`security-headers.mjs`）；PWA（`app/manifest.ts`、`public/sw.js`、`components/pwa/pwa-register.tsx`、离线页 `/offline`，无第三方依赖）
- **API**：NestJS 11（Fastify 适配器 + `@fastify/multipart` 流式上传），REST `/api/v1`，Swagger/OpenAPI 骨架；Fastify `onSend` 钩子安全响应头 + 进程内固定窗口限流守卫 `RateLimitGuard`（`RATE_LIMIT_*` 配置）
- **Worker**：独立 Node 进程；阶段三起轮询数据库队列消费任务（心跳续期、进度事件、超时中止与崩溃恢复）；Redis/BullMQ 仅骨架
- **数据库**：Prisma 6；本地/测试用 SQLite（由基准 Schema 派生），生产目标 PostgreSQL
- **存储**：本地磁盘适配器（HMAC 签名 URL + Range 响应）；S3/OSS 仅骨架
- **媒体处理**：`sharp`（素材校验与缩略图；Mock 图片 Provider 的 SVG+Sharp 合成与 EXIF/XMP 元数据；Mock 数字人/文生视频的画面渲染）；`@ffmpeg-installer/ffmpeg`（Mock 数字人与文生视频的本地视频编码为 H.264 MP4，可用 `FFMPEG_PATH` 覆盖）
- **共享包**：`@mfaa/contracts`（Zod 契约、错误码、工具目录、套餐占位、素材/任务/图片工具/数字人工具/文生视频与图生视频工具（风格/比例/时长/运动幅度/按秒计价）/高清修复工具（倍数/锐化/输出尺寸计算）/视频反推提示词工具（复用目标/分析重点/固定计价）/混剪工具（2–6 个素材/比例/时长/转场/字幕/按秒计价）/作品契约）、`@mfaa/db`、`@mfaa/core`（领域服务：任务/额度内核 `JobService`、`JobWorker`、工具注册表与文生图/图生图/数字人/文生视频/图生视频/高清修复/视频反推提示词/混剪工具定义、`ImageGenerationProvider` / `AvatarGenerationProvider` / `VideoGenerationProvider` / `UpscaleGenerationProvider` / `VideoPromptProvider` / `RemixProvider` 端口、作品库 `WorkService`）、`@mfaa/integrations`（本地存储适配器、数据库轮询队列 `DbJobQueue`、共享视频合成工具集 `mock-video.kit`、`MockImageProvider` / `MockAvatarProvider` / `MockVideoProvider` / `MockUpscaleProvider` / `MockVideoPromptProvider` / `MockRemixProvider` 与 `RealImageProvider` / `RealAvatarProvider` / `RealVideoProvider` / `RealUpscaleProvider` / `RealVideoPromptProvider` / `RealRemixProvider` 骨架、图片/数字人/文生视频与图生视频/高清修复/视频反推提示词/混剪/`MockEchoHandler` 处理器，以及 S3/OSS 与 BullMQ 骨架）
- **测试**：Vitest + Testing Library；可选 Playwright-core 界面冒烟脚本（驱动本机 Edge/Chrome）；正式 E2E 套件（`pnpm e2e`，playwright-core + `@axe-core/playwright` / `axe-core` 可访问性审计 + `pixelmatch` / `pngjs` 视觉回归）
- **部署**：Dockerfile + docker-compose.yml（PostgreSQL、Redis、Web、API、Worker、migrate），GitHub Actions CI

更详细说明见 [docs/architecture.md](docs/architecture.md)。

## 快速开始（本机）

环境要求：Node.js ≥ 22、corepack（本机 Node 24.15 已验证）。本机无需 Docker / PostgreSQL / Redis。

```bash
# 1. 安装依赖（pnpm 未全局安装时，用 corepack pnpm 代替下方所有 pnpm 命令）
pnpm install

# 2. 准备环境变量（Windows 可用 copy .env.example .env）
cp .env.example .env

# 3. 生成 Prisma Client、创建本地 SQLite 数据库、写入套餐与演示账号
pnpm db:setup

# 4. 同时启动 API(4000)、Web(3000)、Worker
pnpm dev
```

访问：

| 地址 | 说明 |
|---|---|
| http://localhost:3000 | Web 应用（未登录会跳转 `/login`） |
| http://localhost:3000/app/assets | 素材库 |
| http://localhost:3000/app/works | 作品库 |
| http://localhost:3000/app/jobs | 任务中心 |
| http://localhost:3000/app/text-to-image | 文生图（模拟演示） |
| http://localhost:3000/app/image-to-image | 图生图（模拟演示） |
| http://localhost:3000/app/avatar | 数字人（模拟演示，预设形象与音色） |
| http://localhost:3000/app/text-to-video | 文生视频（模拟演示） |
| http://localhost:3000/app/image-to-video | 图生视频（模拟演示，需参考图） |
| http://localhost:3000/app/upscale | 高清修复（模拟演示，本地放大非 AI 超分） |
| http://localhost:3000/app/video-to-prompt | 视频反推提示词（模拟演示，不解析视频内容） |
| http://localhost:3000/design | 设计系统与组件状态验收（仅开发环境） |
| http://localhost:3000/help | 帮助中心 |
| http://localhost:4000/api/health、`/api/ready` | 健康检查 |
| http://localhost:4000/api/docs、`/api/openapi.json` | Swagger UI 与 OpenAPI（仅非生产） |

**演示账号**：`demo@mfaa.local` / `Demo12345!`（登录页也可点击“演示账号一键登录”，仅在 `DEMO_MODE=true` 时可用）。本地数据库文件位于 `packages/db/prisma/dev.db`。

> 本机若无法全局启用 pnpm（例如 `corepack enable` 提示 EPERM），直接用 `corepack pnpm <命令>` 即可；仓库脚本内部已使用 `corepack pnpm`。

## 常用脚本

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 同时启动 API、Web、Worker |
| `pnpm dev:api` / `dev:web` / `dev:worker` | 单独启动 |
| `pnpm lint` | 全仓库 ESLint（`--max-warnings=0`） |
| `pnpm typecheck` | 所有应用与包的 `tsc --noEmit` |
| `pnpm test` | contracts / core / integrations / api / web 全部测试（API 测试会用独立 SQLite 测试库，不触碰开发库） |
| `pnpm build` | Next.js 生产构建 |
| `pnpm db:setup` | 生成 SQLite Schema 与 Prisma Client、同步表结构、运行 seed |
| `pnpm db:seed` | 仅运行 seed（幂等） |
| `pnpm db:reset` | **会清空本地开发库**后重建并 seed（不会触碰生产库，请勿在有价值数据的库上运行） |
| `pnpm db:migrate:pg:generate` | 从 `schema.prisma` 离线生成 PostgreSQL 初始化迁移 SQL |
| `pnpm ui:smoke` | 可选：在 `pnpm dev` 运行时用本机 Edge/Chrome 做桌面与 375/390/430 手机宽度冒烟并截图到 `.ui-screenshots/`（需本机安装浏览器，可用 `BROWSER_PATH` 指定） |
| `pnpm e2e` | 正式端到端验收（需先启动 Web / API / Worker）：在 visual / generate / media 套件前自动执行 `pnpm e2e:reset` 复位演示账号数据，再依次运行 responsive / security / visual / keyboard / keyboard-forms / motion / generate / media / visual-data / keyboard-forms-data / keyboard-dialogs / a11y / pwa / keyboard-destructive 套件（visual 为空态截图基线比对，visual-data 为数据态截图基线比对，keyboard 为键盘可用性与焦点管理，keyboard-forms 为键盘表单实际提交与恢复，motion 为动画减弱（prefers-reduced-motion）验收，keyboard-forms-data 为数据态素材编辑/批量编辑/数据导出的键盘提交与恢复，keyboard-dialogs 为数据态弹窗与筛选的键盘验收，a11y 为 axe WCAG A/AA 可访问性审计，keyboard-destructive 为不可回滚破坏性操作（真实删除作品/素材/批量删除/注销账户）的键盘验收，排在最后并自行执行 pnpm e2e:reset 复位）；`E2E_UPDATE_BASELINES=1` 重录视觉基线；可用 `E2E_SUITES` 选择套件，`E2E_SKIP_RESET=1` 跳过复位；截图输出到 `e2e-artifacts/` |
| `pnpm e2e:reset` | 仅重置演示账号（demo@mfaa.local）的业务数据与本地文件、恢复 200 点初始额度（仅本地 SQLite；不影响其他账号；若演示账号已被注销则恢复为默认账号与 ACTIVE 工作空间） |
| `pnpm sessions:cleanup` | 清理会话历史（`apps/api/scripts/cleanup-sessions.ts`，调用 `@mfaa/core` 的 `cleanupSessions`）：删除已撤销 / 已过期的 `Session` 记录，并把每个用户仍然有效的会话保留在最近 50 条（与 `/auth/sessions` 展示上限一致，更早的有效会话会一并清理）；默认读取仓库根 `.env`（已有环境变量优先）；`--dry-run` 只统计不删除，`--keep=N` 自定义每用户保留数（≥1）；仅操作 `Session` 表 |

## 测试与验证（阶段七结束时实际执行结果）

- `pnpm lint`：通过（0 error / 0 warning）
- `pnpm typecheck`：7 个 workspace 包/应用全部通过
- `pnpm test`：**236 个测试全部通过**
  - `@mfaa/contracts`：30（阶段一 6 + 任务契约 6 + 图片工具输入契约 3 + 作品契约 2 + 数字人契约 3 + 文生视频契约 2 + 图生视频契约 2 + 高清修复契约 2 + 视频反推提示词契约 2 + 混剪契约 2：输入校验（2–6 个素材 UUID、不重复、比例/时长/转场枚举、可选字幕、拒绝未知字段）、按总时长 12 点/秒计价（48/72/96）、转场标签、片段帧分配 `splitRemixFrames` 与工具目录）
  - `@mfaa/core`：28（阶段一 5 + 媒体 5 + 任务内核 4 + 图片工具注册表 2 + 数字人工具注册表 2 + 文生视频工具注册表 2 + 图生视频工具注册表 2 + 高清修复工具注册表 2 + 视频反推提示词工具注册表 2 + 混剪工具注册表 2：模拟模式按秒计价/演示标识/摘要仅含数量与选项/注册了 `validateInput`/无需授权确认；真实模式返回 `PROVIDER_NOT_CONFIGURED(503)`）
  - `@mfaa/integrations`：41（本地存储 5 + MockEchoHandler 4 + MockImageProvider 4 + MockAvatarProvider 5 + MockVideoProvider 7 + MockUpscaleProvider 5 + MockVideoPromptProvider 4 + MockRemixProvider 7：图片 + 视频占位卡混剪 MP4（ffmpeg 解码校验 960×540/6 秒/h264/无音轨，叠化；视频素材存储键不存在也可合成，证明不读取视频文件）、9:16 / 1:1 与 4/8 秒、水印/元数据文案、图片缺失 `REFERENCE_ASSET_NOT_FOUND` 不写结果、中止清理、片段帧分配与叠化帧数、过长素材名截断）
  - `@mfaa/api`：99（阶段一 13 + 素材库 13 + 任务内核 16 + 图片工具 9 + 作品库 5 + 数字人 7 + 文生视频 6 + 图生视频 5 + 高清修复 5 + 视频反推提示词 5 + 混剪 5 + 安全加固 10：限流桶划分与 `FixedWindowRateLimiter`（上限/重置/独立 key/maxKeys 淘汰）、API 安全响应头（含 401/404/非法签名文件错误响应与签名文件路由例外、生产 HTTPS 才下发 HSTS）、auth 桶 429（`RATE_LIMITED` + `Retry-After` + `X-RateLimit-*`，不同 IP 独立，注册/演示登录共用 auth 桶，不影响其他接口与健康检查）、global 桶 429 与 files 桶独立、`RATE_LIMIT_ENABLED=false` 关闭限流；未开放工具用例已改用 `video-swap`；混剪 5：预估 48/72/96；素材不足/过多/重复/非本空间/不存在/音频/非法 UUID/非法比例时长转场/超长字幕/未知字段均被拒且不建任务、不扣费、不写授权记录；提交扣 72 并合成 960×540 MP4 演示视频（meta 含 mock.remix/assetCount/imageCount/videoCount/transition/fadeFrames/clipFrames）；列表不含 input；任务执行前删除素材 → `REFERENCE_ASSET_NOT_FOUND` 永久失败并恰好退款一次；保存到素材/作品（`kind = VIDEO`、标题“混剪作品”）与来源工具筛选；重新生成扣费并成功；真实模式 `503 PROVIDER_NOT_CONFIGURED`）
  - `@mfaa/web`：39（阶段一 16 + 素材 3 + 图片/视频生成辅助函数 5（含混剪下载名、`复制字幕` 与输入字幕回退） + 任务中心本地辅助函数 3（含混剪摘要格式化与 `/app/remix?fromJob=` 再次创作链接） + Web 安全响应头 4（生产/开发 CSP、HSTS 仅生产下发） + PWA 8（manifest 字段/图标/预缓存列表、`app/manifest.ts` 与根布局接入、`public/sw.js` 与契约常量一致且跳过 `/api` 与 `/sw.js`、图标 PNG 尺寸、离线页渲染与内联样式、`PwaRegister` 非生产不注册、非生产环境注销残留 Service Worker 并仅清理 `mfaa-pwa-*` 缓存））
- `pnpm build`：Next.js 生产构建通过（当前共 8 个已开放工具页面；新增静态路由 `/manifest.webmanifest`、`/offline` 与 `/apple-icon.png`）
- 真实多进程 + 无头 Edge 浏览器实测（`pnpm dev`：Next 代理 → API → SQLite(WAL) → Worker；playwright-core 驱动本机 Edge，四轮流程全部通过、无控制台/页面错误）：
  - **文生视频（38 项，前一轮）、图生视频（39 项，前一轮）、高清修复（35 项，前一轮）**：见各自提交记录（同一阶段的先前切片，测试套件持续覆盖）
  - **混剪（63 项检查）**：首页“8 个 AI 工具已开放”徽标与混剪卡片“可用/开始创作” → 工作台（默认 16:9 / 6 秒（72 点）/ 硬切、模拟能力声明、未选素材提交被前端拦截且不建任务不扣费）→ 上传 poster.png / banner.png / video-fixture.mp4 依次成为片段 1/2/3（视频片段标注“占位卡，不解析画面”）→ 上移/下移调整顺序、移除视频后从素材库网格重新选择追加为片段 3 → 9:16 / 4 秒 / 淡入淡出（叠化）/ 字幕“夏日新品上市” → 预估 48 点（当前可用 200 点）→ 提交扣 48 点 → Worker 生成 540×960 / 4 秒 MP4（接口核对输入、脱敏摘要、结果 meta：mock.remix / 3 素材 2 图 1 视频 / fadeFrames 5 / clipFrames 16·16·16 / hasAudio false）→ 结果面板说明与“复制字幕”可用 → 预览弹窗 `<video>` 加载（540×960、4 秒）并实际播放，含“演示结果 · MOCK · 非真实混剪成片”说明 → 存作品 → 用量 152 点 / 4 素材（3 上传 + 1 视频结果带封面与 4000ms 时长）/ 1 作品“混剪作品”/ 1 任务 → 任务中心摘要“3 个素材 · 9:16 · 4 秒 · 淡入淡出（叠化） · 含字幕”与来源工具筛选 → 任务详情“重新生成”（余额 104，任务 2，新任务结果一致）→ 作品库类型=视频 + 来源工具=混剪筛选与作品详情素材预览弹窗视频（540×960）→ 再次创作预填比例/时长/转场/字幕且 3 个素材按原顺序自动选中、预估可用 → 素材库显示上传素材与“混剪-”结果视频素材 → 手机 390：上传 2 张图片、1:1 / 4 秒 / 硬切 / 无字幕生成（640×640、4 秒、clipFrames 24·24、无叠化帧），结果页/预览弹窗/任务中心/作品库均无横向溢出；最终用量 56 点 / 6 素材 / 1 作品 / 3 任务；全程无控制台错误
  - **视频反推提示词（36 项检查）**：首页“7 个 AI 工具已开放”徽标与卡片 → 工作台（默认复用目标=文生视频/分析重点=镜头与画面、“不解析视频画面、音频或字幕内容”“不代表对视频内容的真实理解”说明、未选视频提交被拦截）→ 上传视频 MP4 并自动选中 → 预估 15 点（固定占位价格）→ 提交扣 15 点 → Worker 生成 → 结果面板展示结构化提示词模板（textContent）与反推说明、“复制提示词”可用（来自结果文本）→ 预览弹窗结果卡片加载（1080×1440）且含模板文本与“演示结果 · MOCK · 非真实视频理解”说明 → 存作品 → 接口核对摘要（`assetId`、`purpose: text-to-video`、`focus: shot`）与结果（`resultType: TEXT`、1080×1440、`textContent` 含模板、`meta.provider: mock.video-prompt`），用量 2 素材/1 作品/1 任务、余额 185 → 任务中心摘要“文生视频 · 镜头与画面”与来源工具筛选 → 任务详情“重新生成”（余额 170，模板文本与首次完全一致）→ 作品库类型=图片 + 来源工具=视频反推提示词筛选与作品详情卡片预览（1080×1440）→ 再次创作预填复用目标/分析重点且视频自动选中、预估可用 → 素材库缩略图与原图预览 → 手机 390：上传视频、复用目标=混剪/分析重点=口播文案生成（模板含“复用目标：混剪 · 分析重点：口播文案”、预览 1080×1440）、任务中心“混剪 · 口播文案”、作品详情均无横向溢出
  - **安全加固（11 项检查 + ui:smoke）**：`/login` 响应头（开发 CSP 含 'unsafe-eval' 与 ws:、nosniff、X-Frame-Options DENY、Referrer-Policy、Permissions-Policy、COOP、X-DNS-Prefetch-Control、无 X-Powered-By、开发模式无 HSTS）→ 演示登录与素材库页面在 CSP 下正常渲染 → 经 Next 代理的 `/api/health` 返回 API CSP（`default-src 'none'`）、`Cache-Control: no-store`、nosniff/X-Frame-Options/Referrer-Policy/CORP → 上传 poster.png 与 video-fixture.mp4 → 图片预览弹窗（签名 URL 同源）加载成功，签名文件响应带 nosniff/CORP 且无 `default-src 'none'` 文档 CSP → 视频预览弹窗在 CSP 下加载元数据（960×540、6 秒）并实际播放 → /app、/app/remix、/app/text-to-video、/app/works、/app/jobs、/help、/app/plans 页面访问完成；全程 0 控制台错误、0 页面错误、0 CSP 违规；`pnpm ui:smoke` 桌面与 375/390/430 全部通过（无横向溢出、无控制台错误、底部导航可见）；另以独立端口 4100 启动 API（`RATE_LIMIT_AUTH_MAX=2`）curl 实测：连续错误登录第 1/2 次 401（`X-RateLimit-Remaining` 递减 1→0），第 3 次 429 `RATE_LIMITED` + `Retry-After: 60` + 安全响应头/API CSP/no-store，另一 IP（X-Forwarded-For）独立计数 401、auth 桶耗尽的同一 IP 访问 `/api/v1/plans` 仍 200（global 桶 limit=5）、`/api/health` 不计入限流
  - **PWA（19 项检查，生产构建 `next start` + API）**：生产响应头（CSP 无 `'unsafe-eval'`/无 `ws:`、含 HSTS）→ 页面声明 manifest 与 apple-touch-icon、theme-color 与清单一致 → `/manifest.webmanifest` 为 `application/manifest+json` 且字段完整 → 192/512/maskable 图标实际尺寸与声明一致 → Service Worker 注册并激活（scope `/`、脚本 `/sw.js`）并接管页面 → 预缓存精确包含离线页、manifest、全部图标 → 演示登录后访问帮助中心与混剪页正常 → 运行时缓存仅含 `/_next/static/*` 等静态资源、不含任何 `/api/*` 或页面 HTML → 断网后访问 `/help` 与 `/app/assets` 均回退到离线页（“当前离线”+ 重试连接 `/app` + 内联样式生效）→ 离线时已缓存静态资源仍可读取、`/api/health` 请求失败（不走缓存）→ 恢复在线点击“重试连接”进入应用 → 最终缓存仅含预缓存与静态资源；全程 0 控制台错误、0 页面错误；开发模式 `pnpm ui:smoke` 桌面与 375/390/430 全部通过（无横向溢出、无控制台错误、底部导航可见）
  - **正式 E2E（`corepack pnpm e2e`，写入仓库的 `e2e/` 套件）**：生产构建（`pnpm build` 后 API + Worker + `next start`）运行 **487 项检查全部通过**（responsive 96 / security 9 / visual 28 / keyboard 57 / keyboard-forms 14 / motion 13 / generate 26 / media 14 / visual-data 13 / keyboard-forms-data 22 / keyboard-dialogs 105 / a11y 39 / pwa 15 / keyboard-destructive 36），0 控制台/页面错误（开发模式上一轮 8 个套件 200 项通过，新增的只读 `keyboard-dialogs`、`motion` 与数据态 `a11y` 扩展未在开发模式单独重跑；空态单独运行 `E2E_SUITES=a11y` 24 项通过并打印跳过数据态提示）；覆盖全部 8 个 AI 工具的界面主流程，并以 axe 审计主要页面（含已填充数据状态与两个弹出层）0 违规；`pnpm e2e:reset` 可重复复位演示账号并清理对应存储文件（验证后演示工作空间已恢复 200 点、素材/作品/任务为空）；`pnpm sessions:cleanup` 清理已撤销/已过期会话并把每用户有效会话保留在最近 50 条（`--dry-run` 只统计）
  - 阶段七与阶段八早期切片验证用的临时脚本已删除，演示数据已复位（仅保留注册时的协议同意记录）

## 未验证 / 受限项（重要）

- 本机没有 Docker、PostgreSQL、Redis：**PostgreSQL 迁移 SQL 未在真实 Postgres 上执行**、Dockerfile/Compose 未实测；Redis/BullMQ 队列适配器仅为骨架（`QUEUE_DRIVER=redis` 时 API 返回 503 `QUEUE_NOT_CONFIGURED`、Worker 启动失败并说明原因）
- 文生图 / 图生图是**模拟演示**：结果由本地 sharp + SVG 合成（渐变/色块/文字排版 + 水印 + EXIF/XMP 元数据），不是真实 AI 生成；**真实图片供应商未接入**，`RealImageProvider` 仅为骨架，`PROVIDER_MODE=real` 时页面禁用提交、服务端返回 `503 PROVIDER_NOT_CONFIGURED`
- 数字人口播是**模拟演示**：结果是本地 sharp 渲染画面 + 本地 ffmpeg 合成的 H.264 MP4（字幕排版示意 + 模拟波形条 + 进度条，**无音轨、无真实语音、无口型**，带“演示结果 · MOCK · 非真实数字人”水印与 MP4 元数据）；仅 4 个预设演示形象/4 个预设音色、2 种比例（540×960 / 960×540）、12fps、4–12 秒；**真实数字人供应商未接入**，`RealAvatarProvider` 仅为骨架，`PROVIDER_MODE=real` 时返回 `503 PROVIDER_NOT_CONFIGURED`（不建任务、不扣费、不写授权记录）
- 文生视频是**模拟演示**：结果是本地 sharp 渲染分镜图层 + 本地 ffmpeg 合成的 H.264 MP4（动态图形 + 画面描述文字排版示意，最多 3 个镜头 + 可选字幕条，**无音轨、不解析画面语义**，带“演示结果 · MOCK · 非真实 AI 生成”水印与 MP4 元数据）；仅 6 种风格、3 种比例（9:16 / 16:9 / 1:1）、时长 4/6/8 秒、12fps；**真实视频供应商未接入**，`RealVideoProvider` 仅为骨架，`PROVIDER_MODE=real` 时返回 `503 PROVIDER_NOT_CONFIGURED`（不建任务、不扣费）；不做授权确认（不写 `ConsentRecord`）
- 图生视频是**模拟演示**：以参考图（必须属于本工作空间、未删除且为图片素材；按所选比例 cover 裁剪）为底图，叠加风格色调、镜头缩放/平移运动（运动幅度 0.1–1 控制缩放约 3%–12% 与平移幅度；每镜头 9 个关键帧逐帧插值）与文字排版示意/可选字幕条，**无音轨、不解析画面语义、不会让物体真正动起来**；仅 6 种风格、3 种比例、时长 4/6/8 秒、12fps；任务执行前参考图被删除 → 永久失败 `REFERENCE_IMAGE_NOT_FOUND` 并退款；**真实视频供应商未接入**（`RealVideoProvider` 仅骨架，real 模式返回 503）；不做授权确认（不写 `ConsentRecord`），参考图若含真人肖像或他人作品其权利由用户自行负责
- 混剪是**模拟演示**：把 2–6 个图片/视频素材按顺序合成为**无音轨**的 H.264 MP4（12fps、3 比例、总时长 4/6/8 秒均分、硬切或叠化帧混合）；**图片素材**读取原图做镜头缩放/平移示意，**视频素材不读取、不解析、不剪辑真实画面**（仅按文件名渲染占位卡），**不是真实剪辑成片**；不支持音频素材/背景音乐/真实转场特效/素材裁剪；任一素材须属于当前工作空间、未删除且为图片或视频（执行前被删除 → `REFERENCE_ASSET_NOT_FOUND` 永久失败并退款；图片无法解析 → `REFERENCE_IMAGE_INVALID`）；带“演示结果 · MOCK · 非真实混剪成片”水印与 MP4 元数据；不做授权确认（不写 `ConsentRecord`）；真实混剪供应商未接入（`RealRemixProvider` 仅骨架，real 模式返回 503）
- Mock 视频编码（数字人 / 文生视频 / 图生视频 / 混剪共用 `mock-video.kit`）依赖 `@ffmpeg-installer/ffmpeg`（本机 win32-x64 已验证；可用 `FFMPEG_PATH` 覆盖）；**Linux/macOS/Docker 容器的随包 ffmpeg 与中文字体渲染未验证**，ffmpeg 不可用时任务以 `AVATAR_ENCODER_UNAVAILABLE` / `VIDEO_ENCODER_UNAVAILABLE`（含混剪）失败并自动退款；数字人的授权确认仅为表单必填勾选 + 只追加 `ConsentRecord`（类型/版本/声明原文/哈希/jobId，无独立弹窗、签名、存证与撤销/查询界面），只覆盖预设演示形象与音色，不构成对真人肖像/声音授权的核验
- Mock 图片中的中文文字依赖系统字体（Windows 本机已验证）；Linux 容器/Docker 中的中文字体渲染未验证；图生图输入参考图若是带水印的 Mock 图，结果会叠加上一层参考图自带的水印
- **作品库与任务中心已开放（阶段五）**，但粒度较粗：作品只能整体重命名/收藏/软删除，不支持从作品移除单个素材、调整顺序/更换封面、合并作品、公开分享或打包下载，也没有批量操作；再次创作依赖来源任务仍存在且原始输入符合当前工具契约；任务列表只支持状态与来源工具筛选；手机端底部导航无任务中心入口（从首页“最近任务 → 任务中心”进入）
- 没有任务结果的 SSE 实时推送（1.5 秒轮询）；没有失败任务自动清理/归档；取消运行中任务依赖 Worker 心跳（默认 15 秒）或处理器响应中止信号；重试为立即重新排队，无指数退避
- 任务内核基于本地 SQLite（WAL + synchronous=NORMAL + busy_timeout 调优，进程内串行化写事务），不适合高并发生产；PostgreSQL 并发路径未实测
- 存储仅实测本地磁盘适配器；S3/OSS 适配器为**骨架**（始终返回 503 `STORAGE_NOT_CONFIGURED`），未接入任何云 SDK
- 高清修复是**模拟演示**：由本地 sharp 使用 Lanczos3 重采样放大并可选锐化（`sharpen` sigma 0.5–2.0），**不是 AI 超分，不会补出真实细节或修复模糊/噪点/压缩失真**；仅 2×/4× 两种倍数、固定 PNG 输出、输出长边上限 4096px（超出等比截断并在 `meta.capped` 标注）；图片必须属于当前工作空间且为图片素材（执行前被删除 → `REFERENCE_IMAGE_NOT_FOUND` 永久失败并退款）；带“演示生成 · MOCK · 本地放大非 AI 超分”水印与 EXIF/XMP 元数据；不做授权确认（不写 `ConsentRecord`）；真实高清修复供应商未接入（`RealUpscaleProvider` 仅骨架，real 模式返回 503）
- 视频反推提示词是**模拟模板**：**不读取也不解析视频文件内容**（不解码画面/音频/字幕），只用视频名称、MIME、大小、时长（上传视频时长为空则按 8–15 秒示意）与所选复用目标/分析重点，从内置词条池按确定性哈希生成结构化提示词模板与三段式拆解，并输出 1080×1440 结果卡片 PNG（水印 + EXIF/XMP 元数据）；**不是对视频内容的真实理解**，与视频实际画面无关，需人工修改后使用；仅 3 种复用目标 × 3 种分析重点；同一视频+选项结果完全一致；视频须属于当前工作空间且为视频素材（执行前被删除 → `REFERENCE_VIDEO_NOT_FOUND` 永久失败并退款）；不做授权确认（不写 `ConsentRecord`）；真实多模态视频理解供应商未接入（`RealVideoPromptProvider` 仅骨架，real 模式返回 503）
- 素材仅支持单文件流式上传，无断点续传/分片上传；上传的音频与视频不转码、不生成缩略图、不解析时长（`durationMs` 目前恒为空）；仅数字人/文生视频/图生视频/混剪生成的视频素材自带海报缩略图与时长
- 没有上传内容的病毒扫描或内容审核；无限流（后续阶段）；真实 AI 生成内容审核与标识合规方案待接入真实供应商时一并设计
- 真实 AI 供应商、真实内容审核、真实支付、真实微信登录：**全部未接入**，无任何密钥或伪造接口
- 邮件/短信验证码、找回密码、手机号登录未实现
- 安全加固（阶段八首个切片）已实现基础响应头/CSP/限流，但仍有限制：限流为 **API 进程内固定窗口计数**（单实例有效、重启清零，多实例部署需换 Redis 等共享存储；按 `request.ip` 分桶并信任 `trustProxy: true`，若直接暴露公网而未经过会覆写 `X-Forwarded-For` 的反向代理则 IP 可被伪造绕过）；没有登录失败锁定、CAPTCHA、账号级限流或 WAF/防 DDoS；Web CSP 的 `script-src` 含 `'unsafe-inline'`（Next.js 内联启动脚本所需，尚未采用 nonce），未启用 `upgrade-insecure-requests`，HSTS 仅在 `NODE_ENV=production` 且 `COOKIE_SECURE=true` 时下发
- PWA 已实现基础能力（manifest + Service Worker + 离线页），但仍有限制：离线只能显示离线提示页，**不支持离线创作/离线查看已加载数据**（API 与页面 HTML 均不缓存，所有数据仍需联网）；Service Worker 仅在生产构建（`next start`）注册，开发环境跳过；无推送通知、后台同步、安装引导弹窗/更新提示、快捷方式（shortcuts）、分享目标（share_target）与文件处理；未提供 iOS 启动图（splash screens）；运行时缓存的 `/_next/static/*` 仅在 `SW_VERSION` 升级时整体清理；安装为应用需要 HTTPS（或 localhost）
- E2E 已纳入仓库（`pnpm e2e`）并覆盖全部 8 个 AI 工具的界面主流程（`generate` 5 个 + `media` 3 个），但取消/失败/重试/余额不足/限流等边界仍由 API 集成测试覆盖；E2E 需手工先启动服务、依赖本机或 Playwright 自带浏览器、串行执行；`.github/workflows/ci.yml` 已新增 `e2e` job，工作流已在 GitHub Actions（`ubuntu-latest`）实际运行通过（run 52742218103：`e2e` 259 秒、Playwright Chromium 安装与 Next 生产构建启动等待、`generate`/`media` 系统 ffmpeg 转码均实测通过，Linux 上 350 项通过 / 0 失败 / 0 控制台与页面错误，`visual` 因基线绑定 Windows/Edge 自动跳过；`verify` 与 `postgres-migration` 同时通过），但 Linux runner 生成的 Mock 图片/视频中文字体渲染尚未做视觉比对；响应式验收检查主要页面无横向溢出，并在 320px 视口（等效 1280 宽 400% 缩放）下以 WCAG 1.4.12 文本间距覆盖样式检查 6 个公共页面与 13 个应用页面无横向溢出（`responsive` 套件），不含真机测试与逐元素纵向裁剪检查；可访问性由 `a11y` 套件做 axe 自动规则审计（WCAG 2.0/2.1/2.2 A+AA，39 个页面/弹出层状态 0 违规（含注册页、用户协议、隐私政策、离线页 4 个公共页面），含数据态作品详情页、任务详情页与 12 个打开态弹窗/菜单），键盘路径由 `keyboard` + `keyboard-dialogs` + `keyboard-forms` 套件验收（仅桌面 1440：登录页、`/app` 与跳过导航链接、工具选择弹窗、账户菜单、新建工作空间弹窗、全部 8 个工具工作台主内容区的 Tab 顺序与焦点指示、文生图表单的输入与下拉框切换、帮助中心公共页面（公共页头 + 帮助主题锚点 + 底部链接，锚点 Enter 跳转）；数据态的素材预览弹窗、素材列表视图与批量选择（编辑素材 / 删除素材确认 / 批量编辑 / 批量删除确认弹窗）、作品详情预览/重命名/删除确认弹窗、任务详情页主内容区控件与结果预览弹窗、确认注销账户弹窗、任务中心状态筛选与额度与套餐流水筛选按钮组、列表筛选控件（作品库搜索/来源工具/类型/仅看收藏、任务中心来源工具、素材库搜索/类型按钮组/分类/标签/排序；按 API 数据动态校验过滤结果数量与排序首条）、设置页主内容区控件的 Tab 可达与焦点指示（含登录设备列表默认折叠 5 个与“显示其余 …”展开/收起切换）、仅键盘退出登录；`keyboard-forms` 用键盘实际提交设置页昵称与工作空间名称并当场改回（`/auth/me` 校验新值与恢复值，结束校验与开始时一致），并用键盘“下线该设备”撤销一个旧会话（提示“该设备已下线”，接口前后差集仅该会话）；`keyboard-forms-data` 用键盘实际提交素材编辑改名并改回、批量编辑添加标签后标记移除（`aria-pressed`）、有标签时的“按标签筛选”切换与移除后选项消失、设置页“导出 JSON”下载并校验文件内容与脱敏；动画减弱由 `motion` 套件验收（默认模式保留原动画与 `smooth` 滚动，`reducedMotion: 'reduce'` 下全局动画/过渡压缩为 0.01ms 且只播放 1 次、弹窗/菜单打开后无运行中动画且立即居中可见、焦点归还不变、手机视口首页滚动改为 `auto`）；320px 重排与 WCAG 1.4.12 文本间距由 `responsive` 套件验收（公共页头改为可换行 `min-h-14 flex-wrap`）；不含屏幕阅读器实测、真实浏览器缩放操作（320px 重排与文本间距由 `responsive` 套件自动验收）、移动端外接键盘、结果保存/退出确认/退出当前设备/数据导出等按钮的键盘操作、其他表单提交的键盘操作（不可回滚破坏性操作——真正删除作品、删除单个素材、批量删除 2 个素材、注销账户——的键盘路径已由 keyboard-destructive 套件覆盖：仅桌面 1440、仅本地演示账号，注销后由 pnpm e2e:reset 恢复演示账号），也不审计错误态、加载骨架与弹窗内交互后的动态状态；视觉回归由 `visual`（空态 27 张，含注册/用户协议/隐私政策/离线页）与 `visual-data`（数据态 10 张：素材库/作品库/任务中心/额度与套餐/图生图作品详情/删除作品确认弹窗/图生图任务详情/素材预览弹窗/手机素材库与作品库；遮罩日期时间、随机素材名/任务编号与 Mock 随机装饰画面）两个套件做首屏视口截图基线比对（不含整页长截图、悬浮/聚焦/动画中间态），基线共约 4.8 MB 已入库、绑定 Windows + Edge 159 + 系统 Microsoft YaHei 字体，**在 Linux CI 上自动跳过**，前端/样式改动后需在 Windows 重新录制并人工审阅基线变更；日期时间文本用遮罩忽略，不校验具体时间
- Web CSP 仍为 `script-src 'self' 'unsafe-inline'`（无 nonce），与 PWA 的离线页（内联样式）兼容但不算严格 CSP
- OpenAPI 目前只自动列出路由，请求/响应 Body 的 Schema 尚未逐接口注解；权威契约在 `packages/contracts` 的 Zod Schema
- 详细列表：[docs/known-limitations.md](docs/known-limitations.md)

## 文档索引

- [docs/architecture.md](docs/architecture.md) —— 架构、认证/CSRF/额度事务、素材库与存储、任务队列/状态机/额度内核、图片工具与 Mock Provider、作品库与任务中心（阶段五）、数字人口播与授权确认记录（阶段六）、文生视频/图生视频与共享视频合成工具集、高清修复、视频反推提示词、混剪（阶段七）、安全加固、PWA 与正式 E2E / 可访问性审计 / 视觉回归 / 键盘可用性（阶段八切片）、数据库策略、目录说明
- [docs/api.md](docs/api.md) —— API 清单（含素材库、任务/预估/取消/重试/结果保存、图片工具/数字人/文生视频/图生视频/高清修复/视频反推提示词/混剪输入、作品库）、错误码与统一响应结构
- [docs/known-limitations.md](docs/known-limitations.md) —— 已知限制与未验证项清单
- [docs/screen-reader-acceptance.md](docs/screen-reader-acceptance.md) —— 屏幕阅读器（NVDA / VoiceOver）人工验收清单：环境与数据准备、判定标准、38 条用例（SR-01 ~ SR-38）、记录表与结论模板（待人工执行）
- [.env.example](.env.example) —— 环境变量说明

## 下一阶段建议

**阶段八（响应式移动端验收 + PWA + 安全加固 + 正式 Playwright E2E + 可访问性审计 + 视觉回归 + 键盘可用性）收尾完成** —— E2E 已接入 CI 工作流，补齐全部 8 个工具的界面主流程，新增 axe WCAG A/AA 可访问性审计（39 项，含数据态作品/任务详情页与打开态弹窗）、配套无障碍修复（弹窗关闭后焦点归还统一收敛到 `DialogContent`、跳到主要内容跳过导航链接、预览按钮可访问名称包含演示徽标文本）、27 张截图基线比对（新增注册/用户协议/隐私政策/离线页公共页面）、46 项键盘可用性验收（覆盖全部 8 个工具工作台）、57 项键盘可用性验收（`keyboard`，含公共页面（登录/帮助中心/协议页）跳过导航链接与帮助中心公共页面）、105 项数据态弹窗/任务详情/列表筛选键盘验收（`keyboard-dialogs`）、14 项键盘表单实际提交与恢复（`keyboard-forms`，含下线旧会话）与 22 项数据态键盘表单提交与恢复（`keyboard-forms-data`）；GitHub Actions CI 已于 2026-12-30 实际运行通过（run 52742218103：`verify` / `e2e`（Linux 350 项，`visual` 自动跳过）/ `postgres-migration` 三个 job 全部成功）、36 项不可回滚破坏性操作键盘验收（`keyboard-destructive`：用键盘真实删除作品、删除单个素材、批量删除 2 个素材、注销演示账号，结束时 `pnpm e2e:reset` 恢复账号与空数据）、10 张数据态首屏视口基线（`visual-data`：素材库/作品库/任务中心/额度与套餐/图生图作品详情与删除确认弹窗/图生图任务详情/素材预览弹窗/手机素材库与作品库，遮罩随机素材名/任务编号与 Mock 随机装饰画面）、动画减弱支持（`app/globals.css` 的 `prefers-reduced-motion: reduce` 全局规则 + `lib/motion.ts` 的 `scrollToBlock` 替换 8 处 JS 平滑滚动）与 13 项 `motion` 套件验收、320px 重排（等效 1280 宽 400% 缩放）与 WCAG 1.4.12 文本间距验收（`responsive` 套件扩展到 96 项，公共页头改为可换行 `min-h-14 flex-wrap` 修复 320px + 文本间距横向溢出）；下一步可考虑：按 `docs/screen-reader-acceptance.md` 执行屏幕阅读器人工验收（需真人在 NVDA / VoiceOver 中听读并记录，待执行），或按第一轮方案接入真实供应商（需先提供官方文档、密钥、计费与内容审核要求）。视频换人保持 `gated`。每个阶段仍只推进一个可独立验收的切片。

## 合规声明

本仓库当前为演示/开发阶段代码，不构成任何合规承诺。上线前须由你结合业务资质与专业法律意见，就生成式人工智能服务备案/算法备案、深度合成与 AI 内容标识、个人信息保护、支付与订阅、小程序发布等事项逐项确认。
