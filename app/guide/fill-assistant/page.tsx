import Link from 'next/link';
import { SiteShell } from '@/components/site-shell';
import { PageHead, SupportNote } from '@/components/pro/billing-ui';
import { FILL_ASSISTANT_CANDIDATE as candidate, FILL_ASSISTANT_DOWNLOAD_HREF } from '@/lib/fill-assistant-download';
import s from '@/components/pro/pro.module.css';

export default function FillAssistantGuide() {
  return (
    <SiteShell><div className={s.page}>
      <PageHead title="寻鹿闪填安装指南" subtitle="在 Chrome 或 Edge 中建立档案，勾选要填的字段，填入后可撤销。" />
      <div className={s.grid2}>
        <section className={s.card}>
          <h2>下载保研版候选安装包</h2>
          <p>本地填写无需登录。首次安装请先用虚构资料试填。已有旧版时，先分别导出档案与申请清单。</p>
          <a className={s.primary} href={FILL_ASSISTANT_DOWNLOAD_HREF} download={candidate.filename}>
            下载寻鹿闪填 {candidate.version} ZIP
          </a>
          <details><summary>核对下载文件</summary>
            <p>{candidate.filename} · {candidate.bytes.toLocaleString('zh-CN')} 字节</p>
            <p style={{ overflowWrap: 'anywhere' }}>SHA-256 <code>{candidate.sha256}</code></p>
          </details>
          <ol className={s.steps}>
            <li><h3>解压到固定目录</h3><p>解压后应能看到 manifest.json。安装后请保留这个目录。</p></li>
            <li><h3>在浏览器加载</h3><p>打开 Chrome 或 Edge 的扩展管理页，开启开发者模式，选择“加载已解压的扩展程序”，选中上一步的目录。</p></li>
            <li><h3>试填并撤销</h3><p>在插件选项中建立档案。在表单页点击工具栏图标，核对并勾选字段，再点击“填入所选字段”。在页面刷新前可撤销本轮填入。</p></li>
          </ol>
        </section>
        <aside className={s.card}>
          <h2>网站账号与可选服务</h2>
          <p>本候选用于安装和本地填写体验。主站传入申请字段处于维护状态。账号、Pro、跨浏览器云恢复和 AI 仍在验收中。</p>
          <p>保存、下一步和提交申请均由你操作。学校适配情况请以当前页面的识别结果为准。</p>
          <Link className={s.quiet} href="/privacy/">查看插件数据处理说明 →</Link>
          <SupportNote />
        </aside>
      </div>
    </div></SiteShell>
  );
}
