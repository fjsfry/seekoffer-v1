'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpRight, Check, Copy, ChevronRight } from 'lucide-react';
import s from './autofill.module.css';

const browsers = { Chrome: 'chrome://extensions/', Edge: 'edge://extensions/' };
type Browser = keyof typeof browsers;
export function InstallSteps() {
  const [browser, setBrowser] = useState<Browser>('Chrome');
  const [feedback, setFeedback] = useState('');
  const address = browsers[browser];
  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setFeedback('已复制');
    } catch {
      setFeedback('请手动复制地址');
    }
  }
  return (
    <section id="workflow" className={s.steps} aria-labelledby="install-title">
      <div className={s.head}>
        <h2 id="install-title">三步安装</h2>
        <div role="group" aria-label="选择安装浏览器" className={s.switcher}>
          {(Object.keys(browsers) as Browser[]).map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={name === browser}
              onClick={() => {
                setBrowser(name);
                setFeedback('');
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <Link href="/guide/fill-assistant/">
          安装指南
          <ChevronRight size={16} />
        </Link>
      </div>
      <ol className={s.columns}>
        <li>
          <h3>
            <b>1</b>
            <span>解压安装包</span>
          </h3>
          <p>
            解压后保留含 <code>manifest.json</code> 的目录。
          </p>
        </li>
        <li>
          <h3>
            <b>2</b>
            <span>打开扩展管理页</span>
          </h3>
          <p>粘贴到 {browser} 地址栏，按回车。</p>
          <div className={s.address}>
            <code>{address}</code>
            <button type="button" onClick={copyAddress} aria-label="复制扩展管理页地址">
              {feedback === '已复制' ? <Check size={16} /> : <Copy size={16} />}
              <span aria-live="polite">{feedback || '复制'}</span>
            </button>
          </div>
        </li>
        <li>
          <h3>
            <b>3</b>
            <span>加载寻鹿闪填</span>
          </h3>
          <p>开启“开发者模式”，点击“加载已解压的扩展程序”，选中第一步的文件夹。</p>
          <a href="/guide/fill-assistant/practice.html">
            打开练习表
            <ArrowUpRight size={16} />
          </a>
        </li>
      </ol>
    </section>
  );
}
