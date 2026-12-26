'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import { ChevronRight, Mail, ChevronDown, ReceiptText } from 'lucide-react';
import { SiteShell } from '@/components/site-shell';
import { SiteFooter } from '@/components/site-footer';
import { ProductGallery } from './gallery';
import { readResourceProduct, type ResourceProduct } from '@/lib/resource-commerce-client';
import { formatCny, resourceProductSeed } from '@/lib/resource-products';
import { kitMainImages, kitDetailImages, kitModules } from '@/lib/resource-product-media';
import s from './product.module.css';

const ProductCheckout = dynamic(() => import('./checkout'));
const ImageViewer = dynamic(() => import('./image-viewer'));
const sections = [
  { id: 'product-details', label: '商品详情' },
  { id: 'product-contents', label: '资料清单' },
  { id: 'product-guide', label: '购买须知' }
];
const faq = [
  ['付款后在哪里下载？', '支付确认后，在订单页打开百度网盘链接。再次下载时，可从“购买记录”找回订单。'],
  [
    '模板怎么选？可以修改吗？',
    '按最想展示的经历选模板，例如科研项目或竞赛成果。用 Word 或 PowerPoint 替换文字和图片，再按院校要求导出或打印。'
  ],
  [
    '购买后会收到纸质材料吗？',
    '资料包仅提供电子文件，不寄送实物，也不包含代写或一对一定制。请结合自己的真实经历改写。'
  ],
  [
    '证明材料可以直接提交吗？',
    '不能。模板用于核对信息。在读证明、成绩及排名证明请按学校要求办理，由相关部门审核出具。'
  ],
  [
    '已扣款，订单还显示待支付怎么办？',
    '请先打开购买记录，刷新订单状态，不要重复付款。如果状态仍未更新，请将订单编号和问题描述发给客服。售后按实际订单和站内服务说明处理。'
  ]
];

export function ResourceProductDetail({ slug }: { slug: string }) {
  const seed = resourceProductSeed(slug);
  const [product, setProduct] = useState<ResourceProduct>(() => ({
    id: seed.slug,
    slug: seed.slug,
    title: seed.title,
    summary: seed.summary,
    description: seed.description,
    coverUrl: null,
    amountCents: seed.amountCents,
    currency: 'CNY',
    version: 1,
    features: seed.features,
    files: [],
    fileCount: 0
  }));
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogNotice, setCatalogNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutMounted, setCheckoutMounted] = useState(false);
  const [detailPreview, setDetailPreview] = useState<number | null>(null);
  const [activeSection, setActiveSection] = useState('product-details');
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const purchaseTrigger = useRef<HTMLElement | null>(null);
  const imageTrigger = useRef<HTMLElement | null>(null);
  const detailsPanel = useRef<HTMLDivElement>(null);
  const purchaseRow = useRef<HTMLDivElement>(null);
  const [showNavPurchase, setShowNavPurchase] = useState(false);
  const [chapter, setChapter] = useState(0);
  const shouldScrollToPanel = useRef(false);
  const pricePending = seed.priceStatus === 'pending';
  const canPurchase = !catalogLoading && !catalogNotice && !pricePending;
  const priceLabel =
    catalogLoading || catalogNotice ? '—' : pricePending ? '即将上线' : formatCny(product.amountCents);

  useEffect(() => {
    setPortalTarget(document.body);
  }, []);

  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    void readResourceProduct(slug)
      .then((result) => {
        if (active) {
          setProduct(result.product);
          setCatalogNotice('');
        }
      })
      .catch(() => {
        if (active) setCatalogNotice('商品价格暂时无法确认，请重新读取后继续。');
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, revision]);

  useEffect(() => {
    const readHash = () => {
      const id = window.location.hash.slice(1);
      if (sections.some((section) => section.id === id)) {
        setActiveSection(id);
        requestAnimationFrame(() => detailsPanel.current?.scrollIntoView());
      }
    };
    readHash();
    window.addEventListener('hashchange', readHash);
    return () => window.removeEventListener('hashchange', readHash);
  }, []);

  useEffect(() => {
    if (!shouldScrollToPanel.current) return;
    shouldScrollToPanel.current = false;
    detailsPanel.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
  }, [activeSection]);

  useEffect(() => {
    const row = purchaseRow.current;
    if (!row) return;
    const observer = new IntersectionObserver(([entry]) => {
      setShowNavPurchase(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (activeSection !== 'product-details') return;
    const media = window.matchMedia('(min-width:1101px)');
    const images = kitDetailImages.map((image) => document.getElementById(image.id));
    const update = () => {
      if (!media.matches) return;
      const next = images.reduce(
        (current, el, i) =>
          el && el.getBoundingClientRect().top <= Math.max(200, window.innerHeight * 0.35) ? i : current,
        0
      );
      setChapter(next);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [activeSection]);

  function selectSection(id: string) {
    if (activeSection !== id) {
      shouldScrollToPanel.current = true;
      setActiveSection(id);
    } else detailsPanel.current?.scrollIntoView();
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search + '#' + id
    );
  }

  const openCheckout = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    purchaseTrigger.current = event.currentTarget;
    setCheckoutMounted(true);
    setCheckoutOpen(true);
  }, []);
  const buyLabel = pricePending
    ? '即将上线'
    : catalogLoading
      ? '正在确认价格…'
      : catalogNotice
        ? '等待价格确认'
        : '立即购买';

  return (
    <SiteShell
      footer={
        <div className={s.footerSpacing}>
          <SiteFooter />
        </div>
      }
    >
      <div className={s.page}>
        <nav className={s.breadcrumbs} aria-label="面包屑">
          <div>
            <Link href="/resources/">资源库</Link>
            <ChevronRight size={12} />
            <span>寻鹿保研资料包</span>
          </div>
          <Link href="/resources/purchases/">
            <ReceiptText size={16} />
            购买记录
          </Link>
        </nav>

        <section className={s.hero} aria-label={`电子资料 ${product.title}`}>
          <ProductGallery images={kitMainImages} />
          <div className={s.productInfo}>
            <h1 className={s.title} id="product-title">
              {product.title}
            </h1>
            <p className={s.subtitle}>夏令营、预推免与正式推免申请模板</p>
            <div className={s.priceBox}>
              <strong className={s.price} aria-live="polite">
                {priceLabel.startsWith('¥') ? (
                  <>
                    <small>¥</small>
                    {priceLabel.slice(1)}
                  </>
                ) : (
                  priceLabel
                )}
              </strong>
              <span>电子资料 · 一次性购买</span>
              <svg className={s.landscape} viewBox="0 0 320 108" fill="none" aria-hidden="true">
                <circle cx="241" cy="40" r="19" fill="#f2d395" />
                <path d="M25 110 Q107 93 145 64 T208 52 Q233 65 278 28 T340 25 V116Z" fill="#487865" />
                <path d="M52 110 Q114 73 160 80 T247 61 T331 48 V110Z" fill="#275e53" />
                <path d="M0 110 Q100 103 137 77 T205 68 Q240 83 270 69 T337 53 V110Z" fill="#194a43" />
                <g stroke="#ebce90" strokeWidth=".9">
                  <path d="M6 107 C108 102 129 41 199 66 S277 38 330 35" />
                  <path d="M104 110 Q141 75 210 89 T323 57" opacity=".75" />
                  <path d="M143 109 Q226 100 255 84 T333 79" opacity=".55" />
                  <path
                    d="M164 28q6 0 9 4q2-6 10-8m-1-6q4 0 6 3q2-4 7-5"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </g>
              </svg>
            </div>
            <div className={s.summary}>
              <div className={s.summaryTitle}>
                <h2>27 份模板与材料 + 3 份说明</h2>
                <button type="button" onClick={() => selectSection('product-contents')}>
                  查看清单
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>
              <p>个人陈述、简历、导师邮件、推荐信、英文自我介绍、面试 PPT、证明材料</p>
            </div>
            <dl className={s.specs}>
              <div>
                <dt>文件格式</dt>
                <dd>Word / PPT，可编辑、打印</dd>
              </div>
              <div>
                <dt>获取方式</dt>
                <dd>支付确认后，在订单页领取百度网盘链接</dd>
              </div>
            </dl>
            <div ref={purchaseRow} className={s.ctaRow}>
              <button className={s.buyButton} type="button" disabled={!canPurchase} onClick={openCheckout}>
                {buyLabel}
              </button>
              <a className={s.contactButton} href="mailto:seekoffer@qq.com">
                <Mail size={17} aria-hidden="true" />
                咨询客服
              </a>
            </div>
            {catalogNotice ? (
              <p className={s.catalogError} role="status">
                {catalogNotice}
                <button onClick={() => setRevision((value) => value + 1)}>重新读取</button>
              </p>
            ) : null}
          </div>
        </section>

        <div ref={detailsPanel} className={s.detailsPanel}>
          <div className={s.detailNav}>
            <div
              className={s.tabs}
              role="tablist"
              aria-label="商品信息"
              onKeyDown={(event) => {
                const current = sections.findIndex((section) => section.id === activeSection);
                const next =
                  event.key === 'ArrowRight'
                    ? (current + 1) % sections.length
                    : event.key === 'ArrowLeft'
                      ? (current + sections.length - 1) % sections.length
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? sections.length - 1
                          : -1;
                if (next < 0) return;
                event.preventDefault();
                selectSection(sections[next].id);
                document.getElementById('tab-' + sections[next].id)?.focus();
              }}
            >
              {sections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  role="tab"
                  id={'tab-' + section.id}
                  aria-controls={section.id}
                  aria-selected={activeSection === section.id}
                  tabIndex={activeSection === section.id ? 0 : -1}
                  onClick={() => selectSection(section.id)}
                >
                  {section.label}
                </button>
              ))}
            </div>
            {showNavPurchase && (
              <div className={s.navPurchase}>
                <strong>{priceLabel}</strong>
                <button className={s.buyButton} disabled={!canPurchase} onClick={openCheckout}>
                  {buyLabel}
                </button>
              </div>
            )}
          </div>

          <section
            id="product-details"
            role="tabpanel"
            aria-labelledby="tab-product-details"
            hidden={activeSection !== 'product-details'}
            className={s.detailSection}
          >
            <nav className={s.index} aria-label="详情图片目录">
              <strong>图文目录</strong>
              {kitDetailImages.map((image, index) => (
                <button
                  aria-current={chapter === index ? 'location' : undefined}
                  key={image.id}
                  onClick={() => document.getElementById(image.id)?.scrollIntoView({ block: 'start' })}
                >
                  <span>0{index + 1}</span>
                  {image.label}
                </button>
              ))}
            </nav>
            <div className={s.posters}>
              {kitDetailImages.map((image, index) => (
                <figure id={image.id} className={s.poster} key={image.id}>
                  <button
                    type="button"
                    aria-label={'查看详情大图：' + image.label}
                    onClick={(event) => {
                      imageTrigger.current = event.currentTarget;
                      setDetailPreview(index);
                    }}
                  >
                    <Image
                      src={image.src}
                      alt={image.alt}
                      width={image.width}
                      height={image.height}
                      loading="lazy"
                      sizes="(max-width: 767px) 100vw, 790px"
                    />
                  </button>
                </figure>
              ))}
            </div>
          </section>

          <section
            id="product-contents"
            role="tabpanel"
            aria-labelledby="tab-product-contents"
            hidden={activeSection !== 'product-contents'}
            className={s.contentSection}
          >
            <h2>资料清单</h2>
            <p className={s.panelSummary}>7 类申请材料，共 27 份</p>
            <table className={s.moduleTable}>
              <caption className="sr-only">保研资料包的七类模板与数量</caption>
              <thead>
                <tr>
                  <th scope="col">材料类型</th>
                  <th scope="col">数量</th>
                  <th scope="col">模板分类</th>
                  <th scope="col">格式</th>
                </tr>
              </thead>
              <tbody>
                {kitModules.map((module) => (
                  <tr key={module.name}>
                    <td>{module.name}</td>
                    <td>
                      {module.count} {module.unit}
                    </td>
                    <td>{module.description.replaceAll(' / ', '、')}</td>
                    <td>{module.format}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className={s.bonusNote}>
              <strong>另附 3 份说明</strong>
              <p>联系导师注意事项、推荐信注意事项、版权与使用说明。</p>
            </div>
          </section>

          <section
            id="product-guide"
            role="tabpanel"
            aria-labelledby="tab-product-guide"
            hidden={activeSection !== 'product-guide'}
            className={s.guideSection}
          >
            <h2>购买前常见问题</h2>
            <div className={s.faq}>
              {faq.map(([question, answer], index) => (
                <details key={question} open={index === 0}>
                  <summary>
                    {question}
                    <ChevronDown size={18} />
                  </summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
            <div className={s.supportLine}>
              <span>联系寻鹿客服</span>
              <a href="mailto:seekoffer@qq.com">seekoffer@qq.com</a>
              <span>咨询订单时请附上订单编号。</span>
            </div>
          </section>
        </div>
        {portalTarget
          ? createPortal(
              <div className={s.mobilePurchase}>
                <div>
                  <small>电子资料 · 一次性购买</small>
                  <strong>{priceLabel}</strong>
                </div>
                <a href="mailto:seekoffer@qq.com">
                  <Mail size={19} />
                  客服
                </a>
                <button className={s.buyButton} disabled={!canPurchase} onClick={openCheckout}>
                  {buyLabel}
                </button>
              </div>,
              portalTarget
            )
          : null}
        {checkoutMounted ? (
          <ProductCheckout
            product={product}
            catalogLoading={catalogLoading}
            catalogNotice={catalogNotice}
            pricePending={pricePending}
            open={checkoutOpen}
            onOpenChange={setCheckoutOpen}
            returnFocus={purchaseTrigger.current}
          />
        ) : null}
        {detailPreview !== null ? (
          <ImageViewer
            images={kitDetailImages}
            initialIndex={detailPreview}
            open
            onOpenChange={(open) => {
              if (!open) setDetailPreview(null);
            }}
            returnFocus={imageTrigger.current}
          />
        ) : null}
      </div>
    </SiteShell>
  );
}
