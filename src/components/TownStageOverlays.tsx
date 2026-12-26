import { useEffect, useMemo, useRef, useState } from 'react';
import type { TownPostSummary } from '../scene/brick-town/types';
import type { TownTourRoute } from '../data/town-relations';

export type TownStageOverlaysProps = {
  posts: TownPostSummary[];
  tours: readonly TownTourRoute[];
  activeTourId?: string;
  readPostIds?: readonly string[];
  hoveredPostId?: string;
  onSelectTour: (tourId?: string) => void;
  onNextTourStop: () => void;
  onHoverPost: (id?: string) => void;
  onPrefetch: (id: string) => void;
  onOpenArticle: (id: string) => void;
  hiddenByOverlay?: boolean;
  ready: boolean;
};

const formatDate = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const handleInternalClick = (event: React.MouseEvent<HTMLAnchorElement>, action: () => void) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  action();
};

const OverlayIcon = ({ d }: { d: string }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className="icon">
    <path d={d} />
  </svg>
);

export default function TownStageOverlays({
  posts,
  tours,
  activeTourId,
  readPostIds = [],
  hoveredPostId,
  onSelectTour,
  onNextTourStop,
  onHoverPost,
  onPrefetch,
  onOpenArticle,
  hiddenByOverlay = false,
  ready,
}: TownStageOverlaysProps) {
  const [tourMenuOpen, setTourMenuOpen] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);
  const tourRef = useRef<HTMLDivElement>(null);

  const readSet = useMemo(() => new Set(readPostIds), [readPostIds]);
  const validPostIds = useMemo(() => new Set(posts.map((post) => post.id)), [posts]);

  const availableTours = useMemo(
    () =>
      tours
        .map((route) => {
          const validStops = route.postIds.filter((id) => validPostIds.has(id));
          const readCount = validStops.filter((id) => readSet.has(id)).length;
          return { route, total: validStops.length, readCount };
        })
        .filter((entry) => entry.total > 0),
    [readSet, tours, validPostIds],
  );

  const activeTourEntry = useMemo(
    () => (activeTourId ? availableTours.find((entry) => entry.route.id === activeTourId) : undefined),
    [activeTourId, availableTours],
  );

  const latestPosts = useMemo(() => posts.slice(0, 5), [posts]);

  useEffect(() => {
    if (!tourMenuOpen && !recentOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (tourMenuOpen) setTourMenuOpen(false);
        if (recentOpen) {
          setRecentOpen(false);
          onHoverPost(undefined);
        }
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!tourMenuOpen) return;
      const target = event.target;
      if (target instanceof Node && tourRef.current?.contains(target)) return;
      setTourMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [onHoverPost, recentOpen, tourMenuOpen]);

  if (!availableTours.length && !latestPosts.length) return null;

  return (
    <div
      className={`town-stage-overlays ${ready ? 'is-ready' : ''} ${hiddenByOverlay ? 'is-obscured' : ''}`}
      inert={!ready}
      aria-label="主题路线与最近更新"
    >
      {/* Top-Left: Thematic Tour Routes Menu & Active Route Bar */}
      {availableTours.length > 0 && (
        <div ref={tourRef} className="town-tour-overlay" role="region" aria-label="主题漫游路线">
          <div className="town-tour-trigger-row">
            <button
              type="button"
              className={`town-overlay-pill ${activeTourEntry || tourMenuOpen ? 'is-active' : ''}`}
              aria-expanded={tourMenuOpen}
              aria-haspopup="menu"
              onClick={() => setTourMenuOpen((open) => !open)}
            >
              <OverlayIcon d="M5 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM19 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM7 16c4 0 2-10 10-10" />
              <span>主题路线</span>
              {activeTourEntry && (
                <b>
                  {activeTourEntry.readCount}/{activeTourEntry.total}
                </b>
              )}
            </button>

            {activeTourEntry && (
              <div className="town-tour-bar" role="status" aria-label={`当前路线：${activeTourEntry.route.label}`}>
                <span className="town-tour-bar-dot" aria-hidden="true" />
                <strong className="town-tour-bar-title">{activeTourEntry.route.label}</strong>
                <span className="town-tour-bar-progress">
                  已读 {activeTourEntry.readCount}/{activeTourEntry.total}
                </span>
                <button type="button" className="town-tour-next" onClick={onNextTourStop}>
                  下一站 →
                </button>
                <button
                  type="button"
                  className="town-tour-exit"
                  aria-label="退出路线"
                  title="退出路线"
                  onClick={() => onSelectTour(undefined)}
                >
                  <OverlayIcon d="M6 6l12 12M18 6 6 18" />
                </button>
              </div>
            )}
          </div>

          {tourMenuOpen && (
            <div className="town-tour-menu" role="menu" aria-label="选择主题路线">
              <div className="town-tour-menu-head">
                <span>选择主题路线</span>
                {activeTourEntry && (
                  <button
                    type="button"
                    className="town-tour-clear"
                    onClick={() => {
                      onSelectTour(undefined);
                      setTourMenuOpen(false);
                    }}
                  >
                    退出路线
                  </button>
                )}
              </div>
              {availableTours.map(({ route, total, readCount }) => {
                const isSelected = route.id === activeTourId;
                return (
                  <button
                    key={route.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isSelected}
                    className={`town-tour-item ${isSelected ? 'is-active' : ''}`}
                    onClick={() => {
                      onSelectTour(isSelected ? undefined : route.id);
                      setTourMenuOpen(false);
                    }}
                  >
                    <span className="town-tour-item-top">
                      <strong>{route.label}</strong>
                      <b>
                        {readCount}/{total}
                      </b>
                    </span>
                    <span className="town-tour-item-desc">{route.description}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Bottom-Left: Desktop Collapsible Recent Updates Peek Drawer */}
      {latestPosts.length > 0 && (
        <div className={`town-recent-drawer ${recentOpen ? 'is-open' : ''}`} role="region" aria-label="最近更新文章">
          {recentOpen && (
            <div className="town-recent-card" id="town-recent-drawer-panel">
              <div className="town-recent-head">
                <span>最近更新文章</span>
                <button
                  type="button"
                  className="town-recent-close"
                  aria-label="收起最近更新文章"
                  onClick={() => {
                    setRecentOpen(false);
                    onHoverPost(undefined);
                  }}
                >
                  <OverlayIcon d="m6 9 6 6 6-6" />
                </button>
              </div>
              <div className="town-recent-list">
                {latestPosts.map((post) => (
                  <a
                    key={post.id}
                    href={`/posts/${encodeURIComponent(post.id)}/`}
                    className={`town-recent-row ${hoveredPostId === post.id ? 'is-hovered' : ''}`}
                    onPointerEnter={(event) => {
                      onPrefetch(post.id);
                      if (event.pointerType === 'mouse') onHoverPost(post.id);
                    }}
                    onPointerLeave={(event) => {
                      if (event.pointerType === 'mouse') onHoverPost(undefined);
                    }}
                    onFocus={() => {
                      onPrefetch(post.id);
                      onHoverPost(post.id);
                    }}
                    onBlur={() => onHoverPost(undefined)}
                    onClick={(event) => handleInternalClick(event, () => onOpenArticle(post.id))}
                  >
                    <strong>{post.title}</strong>
                    <span className="town-recent-meta">
                      <span>{formatDate(post.date)}</span>
                      <i aria-hidden="true" />
                      <span>{post.category}</span>
                      <i aria-hidden="true" />
                      <span>{post.wordCount.toLocaleString()} 字</span>
                    </span>
                  </a>
                ))}
              </div>
            </div>
          )}
          <button
            type="button"
            className={`town-overlay-pill town-recent-toggle ${recentOpen ? 'is-active' : ''}`}
            aria-expanded={recentOpen}
            aria-controls="town-recent-drawer-panel"
            onClick={() => {
              setRecentOpen((open) => {
                if (open) onHoverPost(undefined);
                return !open;
              });
            }}
          >
            <span className="town-recent-dot" aria-hidden="true" />
            <span>最近更新 · {latestPosts.length} 篇</span>
            <OverlayIcon d={recentOpen ? 'm6 9 6 6 6-6' : 'm18 15-6-6-6 6'} />
          </button>
        </div>
      )}
    </div>
  );
}
