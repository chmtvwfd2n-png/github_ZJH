import type { Metadata } from 'next';

export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: '当前离线',
  description: '网络不可用时的离线提示页。',
};

/**
 * 离线回退页（PWA）：由 Service Worker 预缓存，断网时页面导航回退到这里。
 * 为保证离线时（即使静态资源尚未缓存）也能正常显示，本页刻意不依赖 Tailwind 样式表或客户端脚本，全部使用内联样式；
 * “重试连接”使用普通 <a> 整页导航，联网后由 Service Worker 放行到真实页面。
 */
export default function OfflinePage() {
  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '14px',
        padding: '32px 24px',
        textAlign: 'center',
        background: 'linear-gradient(160deg, #EEF2FF 0%, #F8FAFC 55%, #FFFFFF 100%)',
        color: '#0F172A',
        fontFamily: "'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: '64px',
          height: '64px',
          borderRadius: '18px',
          background: 'linear-gradient(135deg, #5B5BF6 0%, #8E6BFF 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 12px 28px rgba(91, 91, 246, 0.28)',
        }}
      >
        <svg width="34" height="34" viewBox="0 0 40 40" aria-hidden="true">
          <path d="M20 7.5L22.9 16.1L31.5 19L22.9 21.9L20 30.5L17.1 21.9L8.5 19L17.1 16.1L20 7.5Z" fill="#FFFFFF" />
          <circle cx="29.5" cy="10.5" r="2.1" fill="#FFFFFF" fillOpacity="0.9" />
        </svg>
      </div>
      <p style={{ margin: 0, fontSize: '13px', fontWeight: 600, color: '#4F46E5', letterSpacing: '0.02em' }}>AI 创作工坊</p>
      <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700, letterSpacing: '-0.01em' }}>当前离线</h1>
      <p style={{ margin: 0, maxWidth: '360px', fontSize: '14px', lineHeight: 1.7, color: '#64748B' }}>
        无法连接到服务，页面暂时无法加载。请检查网络连接；如果正在本地运行演示，请确认 API、Worker 与 Web
        服务已启动，然后点击“重试连接”。已上传的素材与已保存的作品不会因此丢失。
      </p>
      <a
        href="/app"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: '8px',
          minWidth: '168px',
          height: '44px',
          padding: '0 20px',
          borderRadius: '12px',
          background: '#4F46E5',
          color: '#FFFFFF',
          fontSize: '14px',
          fontWeight: 600,
          textDecoration: 'none',
        }}
      >
        重试连接
      </a>
      <p style={{ margin: 0, fontSize: '12px', color: '#94A3B8' }}>把想法，变成精彩内容</p>
    </main>
  );
}
