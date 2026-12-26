import type { Metadata } from 'next';
import Image from 'next/image';
import icon from './icon-128.png';
import { InstallSteps } from './install-steps';
import Link from 'next/link';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  ShieldCheck,
  HardDrive,
  MousePointerClick,
  LockKeyhole
} from 'lucide-react';
import { FILL_ASSISTANT_CANDIDATE, FILL_ASSISTANT_DOWNLOAD_HREF } from '@/lib/fill-assistant-download';
import { SiteShell } from '@/components/site-shell';
import { buildPageMetadata, jsonLdScript } from '@/lib/seo';
import s from './autofill.module.css';

export const metadata: Metadata = buildPageMetadata({
  title: '寻鹿闪填｜保研报名页信息填充助手',
  description:
    '在 Chrome 或 Edge 中整理保研申请档案，核对并勾选需要填入的字段。默认保留已有内容，不自动提交。',
  path: '/resources/xunlu-autofill'
});

const productJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: '寻鹿闪填',
  applicationCategory: 'BrowserApplication',
  operatingSystem: 'Chrome 116+; Microsoft Edge',
  softwareVersion: FILL_ASSISTANT_CANDIDATE.version,
  description: '保研报名表填充助手。核对后填入选中的字段，不自动提交。',
  isAccessibleForFree: true
};

const safety = [
  [
    HardDrive,
    '档案默认保存在本机',
    '登录后可免费加密备份当前一份档案。只有主动备份时才上传加密档案，口令由你保管。'
  ],
  [
    LockKeyhole,
    '敏感信息单独授权',
    '证件号、学号和详细地址每次使用都要授权。插件不读取密码、验证码或附件内容。'
  ],
  [
    MousePointerClick,
    '由你核对和提交',
    '默认保留已有内容。插件只填入你确认的字段，不会替你保存、进入下一步或提交报名。'
  ]
] as const;
const questions = [
  [
    '所有学校的报名系统都能用吗？',
    '不保证全部兼容。点击插件后，它会识别当前页面可见的输入框、下拉框、单选和日期等控件。遇到未知站点、匹配不确定或遗漏的必填项，请手动填写。'
  ],
  [
    '填错了可以撤销吗？',
    '可以在当前页面撤销本轮填入。刷新或跳转后无法跨页撤销。请自行登录、填写验证码、上传附件和选择志愿，提交前再逐项核对。'
  ],
  [
    '怎么把工作台的申请信息传给插件？',
    <>
      打开工作台中的申请项目，选择“用寻鹿闪填准备报名”，再点击浏览器工具栏中的插件图标，核对后传入。
      <Link href="/guide/fill-assistant/#transfer">查看操作说明</Link>
    </>
  ],
  [
    '更换电脑或更新插件时，怎样保留档案？',
    '先分别导出档案和申请清单。更新时将新版解压到原安装目录，在扩展管理页重新加载，切勿先卸载。卸载会清除本地数据。每个账号仅保留最新一份云备份，删除备份不影响主站申请。'
  ]
] as const;

export default function AutofillPage() {
  return (
    <SiteShell compact>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdScript(productJsonLd)} />
      <div className={s.page}>
        <div className={s.firstScreen}>
          <nav className={s.links} aria-label="闪填快捷导航">
            <Link href="/resources/">
              <ArrowLeft size={17} aria-hidden="true" />
              返回资源库
            </Link>
            <a href="#security">
              <ShieldCheck size={17} aria-hidden="true" />
              本机存储 · 不自动提交
              <ChevronRight size={15} aria-hidden="true" />
            </a>
          </nav>
          <section className={s.hero} aria-labelledby="fill-title">
            <div className={s.intro}>
              <div className={s.identity}>
                <Image src={icon} width={72} height={72} alt="" priority />
                <h1 id="fill-title">
                  寻鹿<span>闪填</span>
                </h1>
              </div>
              <p className={s.desc}>保研报名，一次建档，多校复用</p>
              <div className={s.actions}>
                <a
                  className={s.download}
                  href={FILL_ASSISTANT_DOWNLOAD_HREF}
                  download={FILL_ASSISTANT_CANDIDATE.filename}
                  aria-label="免费下载扩展 ZIP"
                >
                  <Download size={22} />
                  免费下载扩展
                </a>
                <a href="#workflow">
                  安装步骤
                  <ChevronDown size={17} />
                </a>
              </div>
              <p className={s.version}>
                桌面版 Chrome 116+ / Edge <span>ZIP · v{FILL_ASSISTANT_CANDIDATE.version} 候选版</span>
              </p>
            </div>
            <svg className={s.flight} viewBox="0 0 300 72" fill="none" aria-hidden="true" focusable="false">
              <path
                d="M5 54C61 69 131 45 121 23C115 9 91 19 102 38C122 72 196 64 258 26"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeDasharray="4 6"
                strokeLinecap="round"
              />
              <g stroke="#337970" strokeWidth="1.4" strokeLinejoin="round">
                <path d="M245 17 294 3 275 42 264 28 257 35 258 24Z" fill="white" />
                <path d="M258 24 294 3 264 28 257 35Z" fill="#83c6b4" />
                <path d="M264 28 294 3 275 42Z" fill="#c4e8dd" />
              </g>
            </svg>
          </section>
          <InstallSteps />
        </div>
        <section className={s.security} id="security" aria-labelledby="security-title">
          <div className={s.head}>
            <h2 id="security-title">安全与隐私</h2>
            <Link href="/privacy/">
              隐私政策
              <ChevronRight size={16} />
            </Link>
          </div>
          <div className={s.columns}>
            {safety.map(([Icon, title, body]) => (
              <div key={title}>
                <h3>
                  <Icon size={21} />
                  {title}
                </h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </section>
        <section className={s.help}>
          <div>
            <h2>常见问题</h2>
            <a href="mailto:seekoffer@qq.com">
              反馈兼容问题
              <ChevronRight size={16} />
            </a>
          </div>
          <div>
            {questions.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <ChevronDown size={18} />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </SiteShell>
  );
}
