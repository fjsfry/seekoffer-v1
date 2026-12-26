import Link from 'next/link';
import companion from '@/lib/fill-assistant-local-ai.json';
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
          <h2>下载寻鹿闪填保研版</h2>
          <p>本地填写无需登录。新版支持多页换号时清除旧权益。重启后若浏览器撤回站点权限，点击“重新授权并刷新”可一起检查会员和云备份。</p>
          <a className={s.primary} href={FILL_ASSISTANT_DOWNLOAD_HREF} download={candidate.filename}>
            下载寻鹿闪填 {candidate.version} ZIP
          </a>
          <details><summary>已安装旧版？如何保留档案</summary>
            <p>先分别导出档案和申请清单，再把新版解压到原安装目录。到扩展管理页点击“重新加载”，刷新报名页后重新识别。卸载扩展会清除对应的本地数据。</p>
          </details>
          <details><summary>核对下载文件</summary>
            <p>{candidate.filename} · {candidate.bytes.toLocaleString('zh-CN')} 字节</p>
            <p style={{ overflowWrap: 'anywhere' }}>SHA-256 <code>{candidate.sha256}</code></p>
          </details>
          <ol className={s.steps}>
            <li><h3>解压到固定目录</h3><p>解压后应能看到 manifest.json。安装后请保留这个目录。</p></li>
            <li><h3>在浏览器加载</h3><p>打开 Chrome 或 Edge 的扩展管理页，开启开发者模式，选择“加载已解压的扩展程序”，选中上一步的目录。</p></li>
            <li><h3>试填并撤销</h3><p>在插件选项中用虚构资料建档，再打开练习表，点击扩展图标。核对已选项，取消不需要的预选，再填入并撤销。</p></li>
          </ol>
          <a className={s.quiet} href="/guide/fill-assistant/practice.html">打开练习表，试填两项 →</a>
        </section>
        <aside className={s.card}>
          <h2>网站账号与可选服务</h2>
          <p>登录后可免费加密备份当前一份档案。Pro 可备份全部档案和设置。每个账号保留一份最新云备份。使用主站传入功能前，请在两端登录相同账号。AI 可另行选用本机组件。</p>
          <p>在插件“设置与安全”点“通过寻鹿授权登录”，保留设置页。在新标签页完成本人验证和授权后，按页面提示再点一次扩展图标。两端的“我的会员”和“会员与权益”可对照账号核对码。</p>
          <p>更新请保留原目录并在扩展管理页重新加载。换目录可能改变扩展 ID。建议用标签页授权，只有已登记的扩展 ID 能使用独立授权窗口。</p>
          <p>保存、下一步和提交申请均由你操作。学校适配情况请以当前页面的识别结果为准。</p>
          <details id="transfer"><summary>从主站传入报名字段</summary>
            <p>进入 <Link className={s.quiet} href="/me/">我的工作台</Link>，在“申请项目”中展开“用寻鹿闪填准备报名”。选择一个已同步的项目。若列表为空，请检查归档筛选或先添加申请。</p>
            <p>在这个工作台标签页点击浏览器工具栏中的插件图标。确认连接后，可批选本科院校、专业和年级，其他字段单独选择。电脑上的插件只暂存本次选择，最长 5 分钟。每次成功传入计 1 次。超时未收到确认时请先查看侧栏与用量，避免重复发送。</p>
            <p>工作台只用于传入，不会被当作报名页扫描。传入后切到报名页或练习表，点击插件图标，在侧栏核对要填的项目。如果侧栏已经打开但未识别，点一次“重新识别”。授权服务维护时仍可直接使用本机档案。</p>
          </details>
          <details id="local-ai"><summary>可选的本机 AI 组件</summary>
            <p>Windows x64 电脑需安装 Node.js 22 或更新版本。组件和插件分开解压。首次安装另需下载约 2.50 GB 的模型，建议预留 4 GB。资料推理在本机完成，无需云端 API 密钥。</p>
            <p><a className={s.quiet} href={'/downloads/' + companion.sha256.slice(0, 12).toLowerCase() + '/' + companion.filename}>下载 Windows 本机 AI 组件</a></p>
            <p style={{overflowWrap:'anywhere'}}>组件 SHA-256 <code>{companion.sha256}</code></p>
            <p>在组件目录打开 PowerShell，先运行 <code>npm.cmd run ai:local:setup</code>，安装完成再执行 <code>npm.cmd run ai:local</code>。保留窗口。若显卡不支持，请使用 <code>npm.cmd run ai:local -- --cpu</code>。</p>
            <p>服务启动后，在插件「设置与安全 → AI 辅助」点击「连接本机模型」，核对扩展 ID 后允许连接。Windows 当前用户重启服务后可沿用连接。简历和字段匹配的结果都由你确认后采用。</p>
          </details>
          <details><summary>登录或权益显示异常时怎么办？</summary>
            <p>若显示“需要授权”，请在插件“设置与安全”中点“重新授权并刷新”。核对浏览器列出的两个站点为 clerk.seekoffer.com.cn 和 migration.seekoffer.com.cn，再决定是否允许。未授权时云端状态未知，本机填写仍然可用。</p>
            <p>保持插件设置页打开。在同一浏览器打开<a className={s.quiet} href="https://accounts.seekoffer.com.cn/sign-in" target="_blank" rel="noopener noreferrer">寻鹿账号中心</a>，完成验证后回到插件重试。在<a className={s.quiet} href="/me/membership/">我的会员</a>和插件分别刷新，核对两个账号核对码。若不一致，先不要备份。</p>
          </details>
          <details><summary>怎样安全备份和恢复？</summary>
            <p>先导出本机档案，再在“设置与安全”中输入独立的保险箱口令。请自行保管，遗失后无法解密。点击备份按钮，完成后点“刷新状态”核对更新时间。</p>
            <p>恢复单份备份时，先选中要替换的本机档案，其他档案保留。完整备份会替换全部档案和设置。请核对确认提示，恢复后如果发现不对，可撤销本次恢复。</p>
          </details>
          <Link className={s.quiet} href="/privacy/">查看插件数据处理说明 →</Link>
          <SupportNote />
        </aside>
      </div>
    </div></SiteShell>
  );
}
