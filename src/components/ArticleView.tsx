import { lazy, memo, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ElementType, RefObject } from 'react';
import type { TownPostSummary } from '../scene/brick-town/types';
import type { ArticleSection } from '../lib/markdown';
import type { TownLayout } from '../data/town-layout';
import { createTownMapModel } from '../data/town-map';
import { commentConfig } from '../config/comments';
import { siteConfig } from '../config/site';
import { showReferenceArrival } from './article-reference-arrival';
import type { TownNavigation } from './useTownNavigation';
import type { LightboxImage } from './ImageLightbox';

type ColorMode = 'day' | 'night';
type TownMapModel = ReturnType<typeof createTownMapModel>;
type ArticleHeading = NonNullable<ArticleSection['heading']>;

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const ARTICLE_HEADING_TAGS: Record<number, ElementType> = { 1: 'h2', 2: 'h3', 3: 'h4', 4: 'h5', 5: 'h6', 6: 'h6' };

const ArticleComments = lazy(() => import('./ArticleComments'));

const handleInternalClick = (event: React.MouseEvent<HTMLAnchorElement>, action: () => void) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  action();
};

const formatFullDate = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const copyTextToClipboard = async (text: string) => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.select();
  const execCopy: unknown = Reflect.get(document, 'execCommand');
  try {
    if (typeof execCopy !== 'function' || !Reflect.apply(execCopy, document, ['copy'])) throw new Error('Copy failed');
  } finally {
    textarea.remove();
  }
};

const triggerDownload = (href: string, filename: string) => {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
};

// Native details/media state belongs to this DOM subtree. Unrelated reading,
// hover, or theme updates must not write the authored HTML back into it.
const ArticleSectionContent = memo(function ArticleSectionContent({ html }: { html: string }) {
  return <div className="article-section-content" dangerouslySetInnerHTML={{ __html: html }} />;
});

export type ArticleViewProps = {
  readerCount?: number;
  colorMode: ColorMode;
  navigation: TownNavigation;
  post: TownPostSummary;
  sections: ArticleSection[];
  layout?: TownLayout;
  seriesPosts: TownPostSummary[];
  scrollRoot: RefObject<HTMLElement | null>;
  onOpen: (id: string) => void;
  onPrefetch?: (id: string) => void;
  onOpenImage?: (image: LightboxImage) => void;
};

export default function ArticleView({
  readerCount,
  post,
  sections,
  layout,
  seriesPosts,
  scrollRoot,
  onOpen,
  onPrefetch,
  onOpenImage,
  navigation,
  colorMode,
}: ArticleViewProps) {
  const headings = useMemo(() => sections.flatMap((section) => (section.heading ? [section.heading] : [])), [sections]);
  const townMap = useMemo(() => (layout ? createTownMapModel(layout, post.id) : undefined), [layout, post.id]);
  const seriesIndex = seriesPosts.findIndex((item) => item.id === post.id);
  const previousSeriesPost = seriesIndex > 0 ? seriesPosts[seriesIndex - 1] : undefined;
  const nextSeriesPost = seriesIndex >= 0 && seriesIndex < seriesPosts.length - 1 ? seriesPosts[seriesIndex + 1] : undefined;
  const headingKey = useMemo(() => headings.map((heading) => heading.id).join('|'), [headings]);

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [activeHeadingId, setActiveHeadingId] = useState<string | undefined>(headings[0]?.id);
  const [readingProgress, setReadingProgress] = useState(0);
  const [wideReading, setWideReading] = useState(false);
  const [readingSize, setReadingSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [copiedHeadingId, setCopiedHeadingId] = useState<string | null>(null);
  const [shareCardState, setShareCardState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [shareLinkCopied, setShareLinkCopied] = useState(false);

  const collapsedEmbeds = useRef(new Set<string>());
  const previousPostId = useRef<string | undefined>(undefined);
  const articleCardRef = useRef<HTMLElement>(null);
  const headingCopyTimerRef = useRef<number | undefined>(undefined);
  const shareCardTimerRef = useRef<number | undefined>(undefined);
  const shareLinkTimerRef = useRef<number | undefined>(undefined);
  const pendingBlobRevokesRef = useRef(new Set<{ url: string; timer: number }>());
  const activePostIdRef = useRef(post.id);
  activePostIdRef.current = post.id;

  useEffect(() => {
    try {
      if (window.localStorage.getItem('town:wide-reading') === 'true') setWideReading(true);
      const savedSize = window.localStorage.getItem('town:reading-size');
      if (savedSize === 'sm' || savedSize === 'md' || savedSize === 'lg') setReadingSize(savedSize);
    } catch {
      /* ignore storage errors */
    }
  }, []);

  useEffect(() => {
    const pendingRevokes = pendingBlobRevokesRef.current;
    return () => {
      if (headingCopyTimerRef.current !== undefined) window.clearTimeout(headingCopyTimerRef.current);
      if (shareCardTimerRef.current !== undefined) window.clearTimeout(shareCardTimerRef.current);
      if (shareLinkTimerRef.current !== undefined) window.clearTimeout(shareLinkTimerRef.current);
      for (const entry of pendingRevokes) {
        window.clearTimeout(entry.timer);
        URL.revokeObjectURL(entry.url);
      }
      pendingRevokes.clear();
    };
  }, []);

  const handleSaveShareCard = async () => {
    if (shareCardState === 'saving') return;
    const targetPostId = post.id;
    const cardPath = `/og/posts/${encodeURIComponent(targetPostId)}.png`;
    setShareCardState('saving');
    try {
      const response = await fetch(cardPath);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      triggerDownload(objectUrl, `${targetPostId}-share-card.png`);
      const entry = { url: objectUrl, timer: 0 };
      entry.timer = window.setTimeout(() => {
        URL.revokeObjectURL(entry.url);
        pendingBlobRevokesRef.current.delete(entry);
      }, 1500);
      pendingBlobRevokesRef.current.add(entry);
      if (activePostIdRef.current !== targetPostId) return;
      setShareCardState('saved');
      if (shareCardTimerRef.current !== undefined) window.clearTimeout(shareCardTimerRef.current);
      shareCardTimerRef.current = window.setTimeout(() => {
        setShareCardState('idle');
        shareCardTimerRef.current = undefined;
      }, 2000);
    } catch {
      if (activePostIdRef.current !== targetPostId) return;
      const opened = window.open(cardPath, '_blank');
      if (opened) opened.opener = null;
      setShareCardState('idle');
    }
  };

  const handleCopyArticleLink = () => {
    const targetPostId = post.id;
    const canonicalUrl = new URL(`/posts/${encodeURIComponent(targetPostId)}/`, siteConfig.siteUrl).href;
    void copyTextToClipboard(canonicalUrl)
      .then(() => {
        if (activePostIdRef.current !== targetPostId) return;
        setShareLinkCopied(true);
        if (shareLinkTimerRef.current !== undefined) window.clearTimeout(shareLinkTimerRef.current);
        shareLinkTimerRef.current = window.setTimeout(() => {
          setShareLinkCopied(false);
          shareLinkTimerRef.current = undefined;
        }, 2000);
      })
      .catch(() => window.alert('复制失败，请手动复制链接。'));
  };

  const stepReadingSize = (delta: -1 | 1) => {
    const order: Array<'sm' | 'md' | 'lg'> = ['sm', 'md', 'lg'];
    setReadingSize((current) => {
      const next = order[Math.min(order.length - 1, Math.max(0, order.indexOf(current) + delta))];
      try {
        window.localStorage.setItem('town:reading-size', next);
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const copyHeadingLink = (headingId: string) => {
    const url = `${window.location.origin}${window.location.pathname}#${encodeURIComponent(headingId)}`;
    void copyTextToClipboard(url)
      .then(() => {
        setCopiedHeadingId(headingId);
        if (headingCopyTimerRef.current !== undefined) window.clearTimeout(headingCopyTimerRef.current);
        headingCopyTimerRef.current = window.setTimeout(() => {
          setCopiedHeadingId((current) => (current === headingId ? null : current));
          headingCopyTimerRef.current = undefined;
        }, 1600);
      })
      .catch(() => window.alert('复制失败，请手动复制链接。'));
  };

  const toggleWideReading = () => {
    setWideReading((current) => {
      const next = !current;
      try {
        window.localStorage.setItem('town:wide-reading', String(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  useIsomorphicLayoutEffect(() => {
    const changedPost = previousPostId.current !== post.id;
    previousPostId.current = post.id;
    if (changedPost) {
      setCopiedHeadingId(null);
      setShareCardState('idle');
      setShareLinkCopied(false);
    }
    if (navigation.restore || changedPost) {
      setCollapsed(Object.fromEntries((navigation.restore?.collapsed ?? []).map((id) => [id, true])));
      collapsedEmbeds.current = new Set(navigation.restore?.embeds ?? []);
    } else if (navigation.hash) {
      setCollapsed({});
    }
    setActiveHeadingId(headings[0]?.id);
    setReadingProgress(0);
    let clearArrival: (() => void) | undefined;
    const frame = window.requestAnimationFrame(() => {
      const root = scrollRoot.current;
      const article = root?.querySelector('.article-page');
      if (!root || !article) return;
      if (navigation.restore) {
        article.querySelectorAll('details').forEach((detail, index) => {
          const open = navigation.restore!.details[index];
          if (open !== undefined) detail.open = open;
        });
        root.scrollTo({ top: navigation.restore.scrollTop, behavior: 'instant' });
        return;
      }
      let target: HTMLElement | null = null;
      try {
        target = navigation.hash ? document.getElementById(decodeURIComponent(navigation.hash.slice(1))) : null;
      } catch {
        /* Malformed fragments fall back to the article start. */
      }
      if (!target || (!target.closest('.article-body') && target.id !== 'article-comments')) {
        root.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      for (let parent = target.parentElement; parent && parent !== root; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
        if (parent.classList.contains('is-collapsed')) {
          parent.classList.remove('is-collapsed');
          const key = parent.dataset.embedKey;
          if (key) collapsedEmbeds.current.delete(key);
          parent.querySelector(':scope > [aria-expanded]')?.setAttribute('aria-expanded', 'true');
        }
      }
      const top = root.scrollTop + target.getBoundingClientRect().top - root.getBoundingClientRect().top - 136;
      root.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
      const body = article.querySelector<HTMLElement>('.article-body');
      if (body?.contains(target)) clearArrival = showReferenceArrival(target, body, sections);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      clearArrival?.();
    };
  }, [navigation, post.id, scrollRoot]);

  useIsomorphicLayoutEffect(() => {
    const article = document.querySelector<HTMLElement>('.article-page');
    if (!article) return;
    article.querySelectorAll<HTMLElement>('[data-embed-key]').forEach((container) => {
      const key = container.dataset.embedKey;
      const isCollapsed = Boolean(key && collapsedEmbeds.current.has(key));
      container.classList.toggle('is-collapsed', isCollapsed);
      container
        .querySelector<HTMLElement>(':scope > .embed-note-summary, :scope > .embed-file-summary')
        ?.setAttribute('aria-expanded', String(!isCollapsed));
    });
  });

  // Preserve scroll position when expanding/collapsing embedded notes & files.
  useEffect(() => {
    const root = scrollRoot.current;
    const article = document.querySelector<HTMLElement>('.article-page');
    if (!root || !article) return;
    let restoreFrame: number | undefined;
    const getSummary = (event: Event) => {
      const target = event.target as Element | null;
      return target?.closest<HTMLElement>(
        '.article-embed-note > .embed-note-summary, .article-file-embed > .embed-file-summary',
      );
    };
    const toggleEmbed = (summary: HTMLElement, event: Event) => {
      if ((event.target as Element | null)?.closest('a')) return;
      const container = summary.parentElement;
      if (!container) return;
      event.preventDefault();
      event.stopPropagation();
      const rootTop = root.scrollTop;
      const summaryTop = summary.getBoundingClientRect().top;
      const aside = article.querySelector<HTMLElement>('.article-aside');
      const asideTop = aside?.scrollTop ?? 0;
      const previousAnchor = root.style.overflowAnchor;
      const nextCollapsed = container.classList.toggle('is-collapsed');
      const key = container.dataset.embedKey;
      if (key) {
        if (nextCollapsed) collapsedEmbeds.current.add(key);
        else collapsedEmbeds.current.delete(key);
      }
      summary.setAttribute('aria-expanded', String(!nextCollapsed));
      root.style.overflowAnchor = 'none';
      const restore = () => {
        const currentSummaryTop = summary.getBoundingClientRect().top;
        const anchorDelta = currentSummaryTop - summaryTop;
        root.scrollTop = Math.max(0, root.scrollTop + anchorDelta);
        if (Math.abs(anchorDelta) < 1) root.scrollTop = Math.min(rootTop, root.scrollHeight - root.clientHeight);
        if (aside) aside.scrollTop = asideTop;
      };
      restore();
      if (restoreFrame !== undefined) window.cancelAnimationFrame(restoreFrame);
      restoreFrame = window.requestAnimationFrame(() => {
        restore();
        restoreFrame = window.requestAnimationFrame(() => {
          restore();
          root.style.overflowAnchor = previousAnchor;
          restoreFrame = undefined;
        });
      });
    };
    const onClick = (event: MouseEvent) => {
      const summary = getSummary(event);
      if (summary) toggleEmbed(summary, event);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const summary = getSummary(event);
      if (summary) toggleEmbed(summary, event);
    };
    article.addEventListener('click', onClick, true);
    article.addEventListener('keydown', onKeyDown, true);
    return () => {
      article.removeEventListener('click', onClick, true);
      article.removeEventListener('keydown', onKeyDown, true);
      if (restoreFrame !== undefined) window.cancelAnimationFrame(restoreFrame);
    };
  }, [post.id, scrollRoot]);

  // Wrap every Shiki code block in a pinned header bar with copy & >35-line fold toggle.
  useEffect(() => {
    const card = articleCardRef.current;
    if (!card) return;
    const timers = new Set<number>();
    const blocks = card.querySelectorAll<HTMLPreElement>('.article-body pre.shiki');

    blocks.forEach((pre) => {
      let wrap = pre.parentElement?.classList.contains('code-block-wrap') ? pre.parentElement : null;
      if (!wrap && pre.parentNode) {
        wrap = document.createElement('div');
        wrap.className = 'code-block-wrap';
        pre.parentNode.insertBefore(wrap, pre);
        wrap.append(pre);
      }
      if (!wrap) return;

      if (pre.dataset.copyBound !== 'true' && !wrap.querySelector('.code-copy-btn')) {
        pre.dataset.copyBound = 'true';
        const bar = document.createElement('div');
        bar.className = 'code-block-bar';

        const lang = pre.dataset.language?.trim();
        const langLabel = document.createElement('span');
        langLabel.className = 'code-block-lang';
        langLabel.textContent = lang || 'CODE';

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'code-copy-btn';
        button.textContent = '复制';
        button.setAttribute('aria-label', '复制代码');
        button.addEventListener('click', () => {
          const code = pre.querySelector('code')?.textContent ?? pre.textContent ?? '';
          void copyTextToClipboard(code).then(() => {
            button.textContent = '已复制';
            button.classList.add('is-copied');
            const timer = window.setTimeout(() => {
              timers.delete(timer);
              button.textContent = '复制';
              button.classList.remove('is-copied');
            }, 1800);
            timers.add(timer);
          }).catch(() => {
            button.textContent = '复制失败';
            const timer = window.setTimeout(() => {
              timers.delete(timer);
              button.textContent = '复制';
            }, 1800);
            timers.add(timer);
          });
        });

        bar.append(langLabel, button);
        wrap.insertBefore(bar, pre);
      }

      if (pre.dataset.foldBound !== 'true') {
        pre.dataset.foldBound = 'true';
        const rawCode = pre.querySelector('code')?.textContent ?? pre.textContent ?? '';
        const lineCount = rawCode.replace(/\n$/, '').split('\n').length;
        if (lineCount > 35 && !wrap.querySelector('.code-fold-toggle')) {
          wrap.classList.add('is-collapsible', 'is-folded');
          const foldBtn = document.createElement('button');
          foldBtn.type = 'button';
          foldBtn.className = 'code-fold-toggle';
          foldBtn.textContent = `展开全部 ${lineCount} 行`;
          foldBtn.setAttribute('aria-expanded', 'false');
          foldBtn.addEventListener('click', () => {
            const folded = wrap.classList.toggle('is-folded');
            foldBtn.textContent = folded ? `展开全部 ${lineCount} 行` : '收起代码';
            foldBtn.setAttribute('aria-expanded', String(!folded));
          });
          wrap.append(foldBtn);
        }
      }
    });

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      card.querySelectorAll<HTMLButtonElement>('.code-copy-btn.is-copied').forEach((btn) => {
        btn.textContent = '复制';
        btn.classList.remove('is-copied');
      });
    };
  }, [collapsed, post.id, sections]);

  // Image Lightbox triggers for article & cover images.
  useEffect(() => {
    const card = articleCardRef.current;
    if (!card || !onOpenImage) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const img = target?.closest<HTMLImageElement>('.article-body img, .article-cover img');
      if (!img) return;
      if (img.closest('a[href]')) return;
      const src = img.currentSrc || img.src;
      if (!src) return;
      event.preventDefault();
      onOpenImage({ src, alt: img.alt || undefined });
    };
    const images = card.querySelectorAll<HTMLImageElement>('.article-body img, .article-cover img');
    for (const img of images) {
      if (img.closest('a, button')) continue;
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', '放大图片 ' + img.alt);
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLImageElement && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        event.target.click();
      }
    };
    card.addEventListener('keydown', onKey);
    card.addEventListener('click', onClick);
    return () => {
      card.removeEventListener('keydown', onKey);
      card.removeEventListener('click', onClick);
    };
  }, [onOpenImage, post.id]);

  // Track reading progress & active TOC heading.
  useEffect(() => {
    const root = scrollRoot.current;
    if (!root) return;
    let frame: number | undefined;
    const updateReadingState = () => {
      frame = undefined;
      const body = root.querySelector('.article-body');
      const rootTop = root.getBoundingClientRect().top;
      const readingEnd = Math.max(
        0,
        body
          ? root.scrollTop + body.getBoundingClientRect().bottom - rootTop - root.clientHeight
          : root.scrollHeight - root.clientHeight,
      );
      const progress =
        readingEnd === 0 ? Number(root.scrollTop > 0) : Math.min(1, Math.max(0, root.scrollTop / readingEnd));
      setReadingProgress(Math.round(progress * 100));
      if (!headings.length) return;
      const readingLine = rootTop + 118;
      const headingElements = headings.map((heading) => document.getElementById(heading.id));
      let next = headings[0]?.id;
      for (let index = 0; index < headings.length; index += 1) {
        const element = headingElements[index];
        if (!element || element.offsetParent === null) continue;
        if (element.getBoundingClientRect().top <= readingLine) next = headings[index].id;
        else break;
      }
      setActiveHeadingId((current) => (current === next ? current : next));
    };
    const requestUpdate = () => {
      if (frame === undefined) frame = window.requestAnimationFrame(updateReadingState);
    };
    updateReadingState();
    root.addEventListener('scroll', requestUpdate, { passive: true });
    window.addEventListener('resize', requestUpdate);
    const resizeObserver = new ResizeObserver(requestUpdate);
    const body = root.querySelector('.article-body');
    if (body) resizeObserver.observe(body);
    return () => {
      resizeObserver.disconnect();
      root.removeEventListener('scroll', requestUpdate);
      window.removeEventListener('resize', requestUpdate);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
    };
  }, [collapsed, headingKey, headings.length, post.id, scrollRoot]);

  const hiddenSections = useMemo(() => {
    const collapsedLevels: number[] = [];
    return sections.map((section) => {
      const level = section.heading?.level;
      if (level) {
        while (collapsedLevels.length && collapsedLevels[collapsedLevels.length - 1] >= level) {
          collapsedLevels.pop();
        }
      }
      const hidden = collapsedLevels.length > 0;
      if (section.heading && collapsed[section.heading.id]) collapsedLevels.push(section.heading.level);
      return hidden;
    });
  }, [collapsed, sections]);

  return (
    <section className="article-page">
      <div className={`article-layout ${wideReading ? 'is-wide-reading' : ''}`}>
        <article className="article-card" ref={articleCardRef} data-reading-size={readingSize}>
          <header className="article-header">
            <div className="article-header-top">
              <span className="section-eyebrow">FIELD NOTE · {formatFullDate(post.date)}</span>
              <div className="article-header-controls">
                <div className="reading-size-controls" role="group" aria-label="调整正文字号">
                  <button
                    type="button"
                    className="reading-size-btn"
                    aria-label="减小字号"
                    title="减小字号"
                    disabled={readingSize === 'sm'}
                    onClick={() => stepReadingSize(-1)}
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    className="reading-size-btn"
                    aria-label="增大字号"
                    title="增大字号"
                    disabled={readingSize === 'lg'}
                    onClick={() => stepReadingSize(1)}
                  >
                    A+
                  </button>
                </div>
                <button
                  type="button"
                  className={`wide-mode-toggle ${wideReading ? 'is-active' : ''}`}
                  aria-pressed={wideReading}
                  onClick={toggleWideReading}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="icon">
                    {wideReading ? (
                      <path d="M9 5v14M15 5v14M4 12h4M20 12h-4" />
                    ) : (
                      <path d="M4 6v12M20 6v12M8 12h8M13.5 9.5 16 12l-2.5 2.5M10.5 9.5 8 12l2.5 2.5" />
                    )}
                  </svg>
                  <span>{wideReading ? '标准宽度' : '宽屏阅读'}</span>
                </button>
              </div>
            </div>
            <h1>{post.title}</h1>
            {post.description && <p className="article-dek">{post.description}</p>}
            <div className="article-meta">
              <span className="article-meta-category">{post.category}</span>
              <span aria-hidden="true">·</span>
              <span>{post.wordCount.toLocaleString()} 字</span>
              <span aria-hidden="true">·</span>
              <span>约 {post.readingTime} 分钟阅读</span>
              {post.series && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {post.series} / {(post.seriesIndex ?? 0) + 1}
                  </span>
                </>
              )}
              {readerCount !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="article-readers">{readerCount.toLocaleString()} 人看过</span>
                </>
              )}
            </div>
            {post.tags.length > 0 && (
              <div className="article-tags-row" aria-label="标签">
                {post.tags.map((tag) => (
                  <span key={tag} className="article-tag-chip">
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </header>

          {seriesPosts.length > 1 && (
            <SeriesDrawer
              posts={seriesPosts}
              selectedPostId={post.id}
              onOpenArticle={onOpen}
              onPrefetch={onPrefetch}
            />
          )}

          {post.cover && (
            <figure className="article-cover">
              <img src={post.cover} alt={post.coverAlt ?? post.title} />
            </figure>
          )}

          <div className="article-body">
            {sections.map((section, index) => {
              const ancestorHidden = hiddenSections[index];
              const ownCollapsed = section.heading ? Boolean(collapsed[section.heading.id]) : false;
              const Heading = section.heading
                ? ARTICLE_HEADING_TAGS[Math.min(section.heading.level, 6)]
                : undefined;
              return (
                <section
                  className={`article-section ${ancestorHidden ? 'is-hidden' : ''}`}
                  key={section.heading?.id ?? `preamble-${index}`}
                >
                  {section.heading && Heading && (
                    <div className={`article-heading-row level-${section.heading.level}`}>
                      <Heading
                        id={section.heading.id}
                        {...(section.heading.html
                          ? { dangerouslySetInnerHTML: { __html: section.heading.html } }
                          : { children: section.heading.text })}
                      />
                      <button
                        type="button"
                        className={`heading-level-marker ${copiedHeadingId === section.heading.id ? 'is-copied' : ''}`}
                        aria-label={`复制「${section.heading.text}」链接`}
                        title="复制章节链接"
                        onClick={() => copyHeadingLink(section.heading!.id)}
                      >
                        {copiedHeadingId === section.heading.id ? '已复制 ✓' : '#'.repeat(section.heading.level)}
                      </button>
                      <button
                        type="button"
                        className="heading-toggle"
                        aria-label={ownCollapsed ? `展开 ${section.heading.text}` : `收起 ${section.heading.text}`}
                        aria-expanded={!ownCollapsed}
                        onClick={() =>
                          setCollapsed((state) => ({
                            ...state,
                            [section.heading!.id]: !state[section.heading!.id],
                          }))
                        }
                      />
                    </div>
                  )}
                  {!ancestorHidden && !ownCollapsed && section.html && (
                    <ArticleSectionContent html={section.html} />
                  )}
                </section>
              );
            })}
          </div>

          <div className="article-share-bar" role="region" aria-label="分享这篇文章">
            <div className="article-share-copy">
              <span className="article-share-eyebrow">SHARE NOTE</span>
              <p>喜欢这篇笔记？可以保存分享卡片或复制链接。</p>
            </div>
            <div className="article-share-actions">
              <button
                type="button"
                className={`article-share-btn is-primary ${shareCardState === 'saved' ? 'is-done' : ''}`}
                disabled={shareCardState === 'saving'}
                onClick={() => void handleSaveShareCard()}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="icon">
                  <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-9ZM8 15l2.8-3.2a1 1 0 0 1 1.5 0L15 15l1.6-1.8a1 1 0 0 1 1.5 0L20 15.5M9 9.5h.01" />
                </svg>
                <span>
                  {shareCardState === 'saving'
                    ? '正在保存…'
                    : shareCardState === 'saved'
                      ? '已保存卡片 ✓'
                      : '保存分享卡片'}
                </span>
              </button>
              <button
                type="button"
                className={`article-share-btn ${shareLinkCopied ? 'is-done' : ''}`}
                onClick={handleCopyArticleLink}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="icon">
                  <path d="M10 14a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1.5 1.5M14 10a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1.5-1.5" />
                </svg>
                <span>{shareLinkCopied ? '已复制链接 ✓' : '复制文章链接'}</span>
              </button>
            </div>
          </div>

          {(previousSeriesPost || nextSeriesPost) && (
            <div className="related-posts series-neighbors">
              <span>继续阅读 · {post.series}</span>
              <div className="series-neighbor-grid">
                {previousSeriesPost ? (
                  <a
                    href={`/posts/${encodeURIComponent(previousSeriesPost.id)}/`}
                    onPointerEnter={() => onPrefetch?.(previousSeriesPost.id)}
                    onFocus={() => onPrefetch?.(previousSeriesPost.id)}
                    onClick={(event) => handleInternalClick(event, () => onOpen(previousSeriesPost.id))}
                  >
                    <small>上一篇</small>
                    <strong>{previousSeriesPost.title}</strong>
                  </a>
                ) : (
                  <span />
                )}
                {nextSeriesPost ? (
                  <a
                    href={`/posts/${encodeURIComponent(nextSeriesPost.id)}/`}
                    onPointerEnter={() => onPrefetch?.(nextSeriesPost.id)}
                    onFocus={() => onPrefetch?.(nextSeriesPost.id)}
                    onClick={(event) => handleInternalClick(event, () => onOpen(nextSeriesPost.id))}
                  >
                    <small>下一篇</small>
                    <strong>{nextSeriesPost.title}</strong>
                  </a>
                ) : (
                  <span />
                )}
              </div>
            </div>
          )}

          {commentConfig.enabled && (
            <Suspense fallback={<section id="article-comments" className="article-comments" aria-label="正在加载评论" />}>
              <ArticleComments key={post.id} postId={post.id} title={post.title} colorMode={colorMode} scrollRoot={scrollRoot} />
            </Suspense>
          )}
        </article>

        <aside className="article-aside">
          {townMap && (
            <>
              <span className="aside-eyebrow">ON THE MAP</span>
              <MiniTownMap post={post} map={townMap} />
            </>
          )}
          {headings.length > 0 && (
            <ArticleContents headings={headings} activeHeadingId={activeHeadingId} readingProgress={readingProgress} />
          )}
        </aside>
      </div>
    </section>
  );
}

function SeriesDrawer({
  posts,
  selectedPostId,
  onOpenArticle,
  onPrefetch,
}: {
  posts: TownPostSummary[];
  selectedPostId: string;
  onOpenArticle: (id: string) => void;
  onPrefetch?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`series-drawer ${open ? 'is-open' : ''}`}>
      <button className="series-drawer-toggle" type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span>
          <small>文章系列</small>
          <strong>此篇文章属于「{posts[0]?.series}」</strong>
        </span>
        <span className="series-drawer-count">
          {posts.length} 篇
          <svg aria-hidden="true" viewBox="0 0 24 24" className="icon">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </span>
      </button>
      <div className="series-drawer-list">
        <div>
          {posts.map((item, index) => (
            <a
              key={item.id}
              href={`/posts/${encodeURIComponent(item.id)}/`}
              className={item.id === selectedPostId ? 'is-current' : ''}
              onPointerEnter={() => onPrefetch?.(item.id)}
              onFocus={() => onPrefetch?.(item.id)}
              onClick={(event) => handleInternalClick(event, () => onOpenArticle(item.id))}
            >
              <b>{String(index + 1).padStart(2, '0')}</b>
              <span>{item.title}</span>
              {item.id === selectedPostId && <em>正在阅读</em>}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

type ArticleContentsProps = { headings: ArticleHeading[]; activeHeadingId?: string; readingProgress: number };

function ArticleContents({ headings, activeHeadingId, readingProgress }: ArticleContentsProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef(new Map<string, HTMLButtonElement>());
  const contentsId = useId();
  const [mobileOpen, setMobileOpen] = useState(false);
  const jumpTo = (id: string) => {
    const element = document.getElementById(id);
    const root = document.querySelector<HTMLElement>('.main-scroll');
    if (element && root) {
      const rootTop = root.getBoundingClientRect().top;
      const target = root.scrollTop + element.getBoundingClientRect().top - rootTop - 104;
      const maxScroll = Math.max(0, root.scrollHeight - root.clientHeight);
      root.scrollTo({ top: Math.min(maxScroll, Math.max(0, target)), behavior: 'smooth' });
    }
    setMobileOpen(false);
  };

  useEffect(() => {
    const viewport = viewportRef.current;
    const button = activeHeadingId ? buttonRefs.current.get(activeHeadingId) : undefined;
    if (!viewport || !button) return;
    const target = button.offsetTop - viewport.clientHeight / 2 + button.offsetHeight / 2;
    viewport.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
  }, [activeHeadingId]);

  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [mobileOpen]);

  const toggleMobileContents = () => {
    if (window.matchMedia('(max-width: 720px)').matches) setMobileOpen((open) => !open);
  };

  return (
    <div className={`article-contents-block ${mobileOpen ? 'is-mobile-open' : ''}`}>
      <div id={contentsId} className="article-contents-shell">
        <nav ref={viewportRef} className="article-contents-viewport" aria-label="文章目录">
          <div className="article-contents-list">
            {headings.map((heading) => (
              <button
                ref={(element) => {
                  if (element) buttonRefs.current.set(heading.id, element);
                  else buttonRefs.current.delete(heading.id);
                }}
                key={heading.id}
                aria-current={heading.id === activeHeadingId ? 'location' : undefined}
                className={`toc-level-${heading.level} ${heading.id === activeHeadingId ? 'is-active' : ''}`}
                onClick={() => jumpTo(heading.id)}
              >
                <span className="toc-node" aria-hidden="true" />
                <span className="toc-label">{heading.text}</span>
              </button>
            ))}
          </div>
        </nav>
      </div>
      <button
        type="button"
        className="reading-progress"
        aria-label={`${mobileOpen ? '关闭' : '打开'}文章目录，阅读进度 ${readingProgress}%`}
        aria-expanded={mobileOpen}
        aria-controls={contentsId}
        onClick={toggleMobileContents}
      >
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <circle className="reading-progress-track" cx="24" cy="24" r="19" />
          <circle className="reading-progress-value" cx="24" cy="24" r="19" pathLength="100" style={{ strokeDashoffset: 100 - readingProgress }} />
        </svg>
        <span className="reading-progress-directory-icon" aria-hidden="true">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="icon">
            <path d="M5 6.5h.01M5 12h.01M5 17.5h.01M10 6.5h10M10 12h10M10 17.5h10" />
          </svg>
        </span>
        <span>
          <strong>{readingProgress}</strong>
          <small>%</small>
        </span>
        <em>阅读进度</em>
      </button>
    </div>
  );
}

function MiniTownMap({ post, map }: { post: TownPostSummary; map: TownMapModel }) {
  const path = (points: { x: number; z: number }[]) => points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.z}`).join(' ');
  const polygonFor = (building: typeof map.buildings[number]) => building.points?.map((point) => `${point.x},${point.z}`).join(' ') ?? '';
  return (
    <div className="article-location" aria-label={`文章建筑在小镇中的位置：${post.title}`}>
      <div className="article-location-header">
        <span>ARTICLE LOCATION</span>
        <span>{post.series ? `FLOOR ${String((post.seriesIndex ?? 0) + 1).padStart(2, '0')}` : 'PLOT 01'}</span>
      </div>
      <div className="article-location-map">
        <svg
          className="pixel-town-map"
          viewBox={`${map.bounds.minX} ${map.bounds.minZ} ${map.bounds.maxX - map.bounds.minX} ${map.bounds.maxZ - map.bounds.minZ}`}
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          role="img"
          aria-hidden="true"
        >
          <rect className="mini-map-ground" x={map.bounds.minX} y={map.bounds.minZ} width={map.bounds.maxX - map.bounds.minX} height={map.bounds.maxZ - map.bounds.minZ} />
          <path className="mini-map-water" d={path(map.river.points)} style={{ strokeWidth: map.river.width }} />
          {map.roads.map((road, index) => (
            <path className="mini-map-road" d={path(road.points)} style={{ strokeWidth: road.width }} key={`road-${index}`} />
          ))}
          <path className="mini-map-road mini-map-center-ring" d={path(map.centerRing.points)} style={{ strokeWidth: map.centerRing.width }} />
          {map.centerConnectors.map((connector, index) => (
            <path className="mini-map-road mini-map-center-connector" d={path(connector.points)} style={{ strokeWidth: connector.width }} key={`connector-${index}`} />
          ))}
          {map.buildings.map((building) => (
            <polygon className={`mini-map-building ${building === map.selected ? 'is-selected' : ''}`} key={building.id} points={polygonFor(building)} />
          ))}
          {map.selected && (
            <>
              <circle className="mini-map-marker-halo" cx={map.selected.x} cy={map.selected.z} r="4.3" />
              <circle className="mini-map-marker" cx={map.selected.x} cy={map.selected.z} r="1.8" />
            </>
          )}
        </svg>
      </div>
      <div className="article-location-caption">
        <span className="article-location-pin" aria-hidden="true" />
        <span>
          <small>文章建筑</small>
          <strong>{post.title}</strong>
        </span>
      </div>
    </div>
  );
}
