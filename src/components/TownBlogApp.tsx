import { lazy, memo, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ElementType } from 'react';
import type { SceneAnchor, TownPostSummary, TownSceneHandle } from './TownScene';
import type { SearchEntry, TownCameraPose, TownSceneProps, TownTarget } from '../scene/brick-town/types';
import type { ArticleSection } from '../lib/markdown';
import TownLoading from './TownLoading';
import SidebarImage from './SidebarImage';
import { requestTownFonts } from '../lib/town-fonts';
import { loadTownLayout, primeTownLayout } from '../lib/town-layout-client';
import { updatePageMeta } from './page-meta';
import { useTownNavigation, type MainSurface, type TownNavigation } from './useTownNavigation';
import { useNewPostIds } from './useNewPostIds';
import { useTownExploration } from './useTownExploration';
import { useColorMode } from './useColorMode';
import AboutView from './AboutView';
import ArchiveView from './ArchiveView';
import { commentConfig } from '../config/comments';
import { showReferenceArrival } from './article-reference-arrival';
import { createTownMapModel } from '../data/town-map';
import TownChronicleCard from './TownChronicleCard';
import TownStageOverlays from './TownStageOverlays';
import { usePageViews } from './useViewCounts';
import { friendLinks, siteConfig, type FriendLink } from '../config/site';
import type { TownLayout } from '../data/town-layout';
import {
  buildAutoTourRoutes,
  getRelatedPostIds,
  type TownTourRoute,
} from '../data/town-relations';
import { getSeasonForDate, SEASON_ORDER, SEASON_PROFILES, type Season } from '../data/town-seasons';

type SidebarPanel = 'profile' | 'list' | 'categories' | 'category-posts' | 'tags' | 'tag-posts' | 'friends';

type ColorMode = 'day' | 'night';
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const ARTICLE_HEADING_TAGS: Record<number, ElementType> = { 1: 'h2', 2: 'h3', 3: 'h4', 4: 'h5', 5: 'h6', 6: 'h6' };
const BVID_RE = /^BV[0-9A-Za-z]{10,}$/;
type TownMapModel = ReturnType<typeof createTownMapModel>;
const ArticleComments = lazy(() => import('./ArticleComments'));

type Props = {
  posts: TownPostSummary[];
  layout?: TownLayout;
  initialSurface?: MainSurface;
  initialPostId?: string;
  initialPostContent?: ArticleSection[];
};

const TownScene = lazy(async () => {
  // Fetch the large Babylon runtime in parallel with the React scene wrapper,
  // avoiding a second network waterfall after the wrapper mounts.
  const [component] = await Promise.all([
    import('./TownScene'),
    import('../scene/brick-town/runtime'),
  ]);
  return component;
});

type TownStageProps = TownSceneProps & {
  sceneRef: React.RefObject<TownSceneHandle | null>;
  sortedPosts: TownPostSummary[];
  tours: readonly TownTourRoute[];
  activeTourId?: string;
  hoveredPostId?: string;
  hoveredPost?: TownPostSummary;
  hoverAnchor?: SceneAnchor;
  touchPost?: TownPostSummary;
  touchPlaceId?: string;
  chronicleOpen?: boolean;
  onSelectTour: (tourId?: string) => void;
  onNextTourStop: () => void;
  onHoverPost: (id?: string) => void;
  onPrefetch: (id: string) => void;
  onOpenArticle: (id: string) => void;
  onCloseTouchPreview: () => void;
  onSceneReady: () => void;
  onSceneError: () => void;
};

function TownStage({ sceneRef, sortedPosts, tours, activeTourId, hoveredPostId, hoveredPost, hoverAnchor, touchPost, touchPlaceId, chronicleOpen, onSelectTour, onNextTourStop, onHoverPost, onPrefetch, onOpenArticle, onCloseTouchPreview, onSceneReady, onSceneError, ...sceneProps }: TownStageProps) {
  const [settled, setSettled] = useState(false);
  const settle = () => {
    setSettled(true);
    onSceneReady();
    document.documentElement.dataset.siteReady = 'true';
    void requestTownFonts();
  };
  return <div className="town-stage-wrap">
    <Suspense fallback={null}>
      <TownScene
        {...sceneProps}
        sceneRef={sceneRef}
        onLoadingStart={() => setSettled(false)}
        onFirstFrame={settle}
        onInitializationError={() => { settle(); onSceneError(); }}
      />
    </Suspense>
    <TownLoading ready={settled} reducedMotion={sceneProps.reducedMotion} />
    {sceneProps.active !== false && (
      <TownStageOverlays
        posts={sortedPosts}
        tours={tours}
        activeTourId={activeTourId}
        readPostIds={sceneProps.readPostIds}
        hoveredPostId={hoveredPostId}
        onSelectTour={onSelectTour}
        onNextTourStop={onNextTourStop}
        onHoverPost={onHoverPost}
        onPrefetch={onPrefetch}
        onOpenArticle={onOpenArticle}
        hiddenByOverlay={Boolean(touchPost || touchPlaceId || chronicleOpen)}
        ready={settled}
      />
    )}
    {sceneProps.active !== false && <TownTooltip post={hoveredPost} anchor={hoverAnchor} />}
    {sceneProps.active !== false && (touchPost || touchPlaceId) && <div className="town-touch-preview" role="region" aria-label="建筑简介预览">
      <button className="touch-preview-close" aria-label="关闭建筑预览" onClick={onCloseTouchPreview}>{icon('close')}</button>
      {touchPost ? <>
      <div className="tooltip-meta"><span>{touchPost.category}</span><span>{touchPost.readingTime} 分钟</span></div>
      <strong>{touchPost.title}</strong><p>{touchPost.description}</p>
      {touchPost.tags.length > 0 && <div className="tooltip-tags">{touchPost.tags.slice(0, 3).map((tag) => <span key={tag}>#{tag}</span>)}</div>}
      <a className="touch-preview-read" href={`/posts/${encodeURIComponent(touchPost.id)}/`} onClick={(event) => handleInternalClick(event, () => { sceneProps.onTownExplored?.(); sceneProps.onSelectTarget({ kind: 'post', id: touchPost.id }); })}>阅读文章 {icon('arrow')}</a>
      </> : <>
      <PlaceSummary id={touchPlaceId!} layout={sceneProps.layout} />
      {touchPlaceId === 'chronicle' && <button type="button" className="touch-preview-read touch-preview-chronicle-btn" onClick={() => sceneProps.onSelectTarget({ kind: 'place', id: 'chronicle' })}>查看镇志 {icon('arrow')}</button>}
      </>}
    </div>}
  </div>;
}

const icon = (name: string) => {
  const paths: Record<string, string> = {
    home: 'M3 10.5 12 3l9 7.5M5.5 9.5V20h13V9.5M9 20v-5h6v5',
    archive: 'M4 5.5h16v3H4zM5.5 8.5V20h13V8.5M8 12h8M8 15.5h6',
    category: 'M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z',
    tag: 'M5 5h6l8 8-6 6-8-8V5zM8 8.5h.01',
    friends: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM16.5 12a2.5 2.5 0 1 0 0-5M3.5 19c.3-3 2.1-4.5 4.5-4.5s4.2 1.5 4.5 4.5M14 15c2.5-.2 4.1 1.1 4.5 4',
    search: 'm20 20-4.6-4.6M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z',
    sun: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z',
    moon: 'M20 15.5A8 8 0 0 1 8.5 4 8 8 0 1 0 20 15.5Z',
    flower: 'M12 8c-4-7-9-1-4 2-7 2-3 9 2 5 0 7 8 6 6 0 7 2 8-6 2-6 4-6-3-9-6-1ZM12 15v6M8 20h4M10.5 11.5h3',
    leaf: 'M20 4C10 3 4 8 5 15c.5 4 5 5 8 3 5-3 6-9 7-14ZM4 21l10-11M9 16l-1-5M12 13h5',
    snow: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9 4.5l3 3 3-3M9 19.5l3-3 3 3M4.5 11l4-1-1-4M16.5 18l-1-4 4-1M4.5 13l4 1-1 4M16.5 6l-1 4 4 1',
    link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
    download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    arrow: 'M5 12h13M13 7l5 5-5 5',
    back: 'M19 12H6M11 6l-6 6 6 6',
    close: 'M6 6l12 12M18 6 6 18',
    menu: 'M4 7h16M4 12h16M4 17h16',
    toc: 'M5 6.5h.01M5 12h.01M5 17.5h.01M10 6.5h10M10 12h10M10 17.5h10',
    external: 'M14 5h5v5M19 5l-8 8M17 13v5H5V6h5',
    chevron: 'm9 6 6 6-6 6',
    sidebar: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13ZM9.5 4v16',
    route: 'M5 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM19 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM7 16c4 0 2-10 10-10',
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="icon"><path d={paths[name] ?? paths.home} /></svg>;
};

const handleInternalClick = (event: React.MouseEvent<HTMLAnchorElement>, action: () => void) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  action();
};

const formatDate = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1].slice(2)}-${match[2]}-${match[3]}`;
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return `${String(date.getFullYear()).slice(-2)}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const getScore = (post: TownPostSummary, query: string, searchText = '') => {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  let score = 0;
  if (post.title.toLowerCase().includes(needle)) score += 100;
  if (post.category.toLowerCase().includes(needle)) score += 44;
  if (post.tags.join(' ').toLowerCase().includes(needle)) score += 34;
  if (post.series?.toLowerCase().includes(needle)) score += 30;
  if (post.description.toLowerCase().includes(needle)) score += 15;
  if (searchText.toLowerCase().includes(needle)) score += 8;
  return score;
};

export default function TownBlogApp({ posts, layout, initialSurface = 'town', initialPostId, initialPostContent }: Props) {
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>('.app-shell');
    if (!shell || !document.documentElement.classList.contains('has-site-entry')) return;
    shell.inert = true;
    return () => { shell.inert = false; };
  }, []);
  useEffect(() => {
    if (initialSurface !== 'town') document.documentElement.dataset.siteReady = 'true';
  }, [initialSurface]);
  const [resolvedLayout, setResolvedLayout] = useState<TownLayout | undefined>(() => {
    primeTownLayout(layout);
    return layout;
  });
  const [layoutError, setLayoutError] = useState(false);
  const [layoutRetry, setLayoutRetry] = useState(0);
  useEffect(() => {
    if (layout) {
      primeTownLayout(layout);
      setResolvedLayout(layout);
      setLayoutError(false);
    }
  }, [layout]);
  const initialPost = initialPostId ? posts.find((post) => post.id === initialPostId) : undefined;
  const [contentById, setContentById] = useState<Record<string, ArticleSection[]>>(() =>
    initialPostId && initialPostContent ? { [initialPostId]: initialPostContent } : {},
  );
  const [contentErrors, setContentErrors] = useState<Record<string, true>>({});
  const contentCache = useRef(contentById);
  const contentRequests = useRef(new Map<string, Promise<ArticleSection[]>>());
  const townSceneRef = useRef<TownSceneHandle | null>(null);
  const preFocusCameraRef = useRef<TownCameraPose | undefined>(undefined);
  const pendingArticle = useRef<{ id: string; camera?: TownCameraPose } | undefined>(undefined);
  const pendingPlace = useRef<{ id: string; camera?: TownCameraPose; restoreView?: () => void } | undefined>(undefined);
  const getTownCamera = useCallback(() => pendingArticle.current?.camera ?? pendingPlace.current?.camera ?? townSceneRef.current?.getCameraPose(), []);
  const [blockedFriend, setBlockedFriend] = useState<FriendLink>();
  const [highDefinition, setHighDefinition] = useState(false);
  const [chronicleOpen, setChronicleOpen] = useState(false);
  const [activeTourId, setActiveTourId] = useState<string>();
  const tourStopCursorRef = useRef(-1);
  const chronicleRestoreView = useRef<(() => void) | undefined>(undefined);
  const chronicleVisitTokenRef = useRef(0);
  const closeChronicle = useCallback((restoreCamera = true) => {
    chronicleVisitTokenRef.current += 1;
    setChronicleOpen(false);
    townSceneRef.current?.cancelFocus();
    const restore = chronicleRestoreView.current;
    chronicleRestoreView.current = undefined;
    if (restoreCamera) restore?.();
  }, []);

  const loadArticle = useCallback((id: string): Promise<ArticleSection[]> => {
    if (contentCache.current[id]) return Promise.resolve(contentCache.current[id]);
    const existing = contentRequests.current.get(id);
    if (existing) return existing;
    setContentErrors((current) => {
      if (!current[id]) return current;
      const next = { ...current }; delete next[id]; return next;
    });
    const request = fetch(`/data/posts/${encodeURIComponent(id)}.json`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: unknown = await response.json();
        if (!Array.isArray(data)) throw new Error('Invalid article payload');
        return data as ArticleSection[];
      })
      .then((sections) => {
        contentCache.current = { ...contentCache.current, [id]: sections };
        setContentById(contentCache.current);
        return sections;
      })
      .catch((error) => { setContentErrors((current) => ({ ...current, [id]: true })); throw error; })
      .finally(() => { contentRequests.current.delete(id); });
    contentRequests.current.set(id, request);
    return request;
  }, []);
  const prefetchArticle = useCallback((id: string) => {
    if (!id || contentCache.current[id]) return;
    void loadArticle(id).catch(() => {});
  }, [loadArticle]);
  const [sidebarPanel, setSidebarPanel] = useState<SidebarPanel>('profile');
  const [hoveredTarget, setHoveredTarget] = useState<TownTarget>();
  const hoveredPostId = hoveredTarget?.kind === 'post' ? hoveredTarget.id : undefined;
  const hoveredPlaceId = hoveredTarget?.kind === 'place' ? hoveredTarget.id : undefined;
  const [hoverAnchor, setHoverAnchor] = useState<SceneAnchor>();
  const placeAnchor = hoverAnchor;
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>();
  const [activeTag, setActiveTag] = useState<string>();
  const [sidebarCategory, setSidebarCategory] = useState<string>();
  const [sidebarTag, setSidebarTag] = useState<string>();
  const [previewCategory, setPreviewCategory] = useState<string>();
  const [previewTag, setPreviewTag] = useState<string>();
  const { colorMode, toggleColorMode } = useColorMode();
  const [season, setSeason] = useState<Season>('summer');
  const [automaticSeason, setAutomaticSeason] = useState(true);
  const [calendarSeason, setCalendarSeason] = useState<Season>('summer');
  useEffect(() => {
    const sync = () => {
      const current=getSeasonForDate();
      setCalendarSeason(current);
      if(automaticSeason)setSeason(current);
    };
    sync();
    const timer=window.setInterval(sync,60_000);
    document.addEventListener('visibilitychange',sync);
    return () => { window.clearInterval(timer);document.removeEventListener('visibilitychange',sync); };
  }, [automaticSeason]);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResultIndex, setSearchResultIndex] = useState(0);
  const [searchEntries, setSearchEntries] = useState<SearchEntry[]>();
  const [searchIndexStatus, setSearchIndexStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [searchRetry, setSearchRetry] = useState(0);
  const searchIndexRequested = useRef(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem('town:sidebar-collapsed') === 'true') setSidebarCollapsed(true);
    } catch { /* ignore storage errors */ }
  }, []);
  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((current) => {
      const next = !current;
      try { window.localStorage.setItem('town:sidebar-collapsed', String(next)); } catch { /* ignore */ }
      return next;
    });
  };
  const [touchTarget, setTouchTarget] = useState<TownTarget>();
  const touchPostId = touchTarget?.kind === 'post' ? touchTarget.id : undefined;
  const touchPlaceId = touchTarget?.kind === 'place' ? touchTarget.id : undefined;
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchIme = useRef({ composing: false, endedAt: -Infinity });
  const mainSurfaceRef = useRef<HTMLDivElement>(null);
  const { navigation, navigate: navigateTo } = useTownNavigation(posts, mainSurfaceRef, getTownCamera, initialSurface, initialPost?.id);
  const { surface, postId: selectedPostId } = navigation;
  const previousSurfaceRef = useRef<MainSurface>(surface);
  useEffect(() => {
    if (surface === 'town' && previousSurfaceRef.current !== 'town') {
      const restorePose = navigation.restore?.camera ?? preFocusCameraRef.current;
      townSceneRef.current?.setCameraPose(restorePose);
      preFocusCameraRef.current = undefined;
    }
    previousSurfaceRef.current = surface;
  }, [navigation.restore?.camera, navigation.revision, surface]);
  const [hasEnteredTown, setHasEnteredTown] = useState(() => initialSurface === 'town');
  useEffect(() => {
    if (surface === 'town' && resolvedLayout) setHasEnteredTown(true);
  }, [resolvedLayout, surface]);
  useEffect(() => {
    if (resolvedLayout) return;
    let cancelled = false;
    const fetchLayout = () => {
      setLayoutError(false);
      void loadTownLayout()
        .then((loaded) => { if (!cancelled) { setResolvedLayout(loaded); setLayoutError(false); } })
        .catch(() => { if (!cancelled) setLayoutError(true); });
    };
    if (surface === 'town' || surface === 'article') {
      fetchLayout();
      return () => { cancelled = true; };
    }
    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(fetchLayout, { timeout: 2400 });
      return () => { cancelled = true; window.cancelIdleCallback(idleId); };
    }
    const timer = globalThis.setTimeout(fetchLayout, 1200);
    return () => { cancelled = true; globalThis.clearTimeout(timer); };
  }, [layoutRetry, resolvedLayout, surface]);
  useEffect(() => {
    if (!hoveredPostId) return;
    const timer = window.setTimeout(() => prefetchArticle(hoveredPostId), 80);
    return () => window.clearTimeout(timer);
  }, [hoveredPostId, prefetchArticle]);
  const viewPath = surface === 'article' && selectedPostId ? `/posts/${encodeURIComponent(selectedPostId)}/` : surface === 'archive' ? '/posts/' : surface === 'about' ? '/about/' : '/';
  const viewSnapshot = usePageViews(viewPath);
  useEffect(() => {
    if (surface !== 'town') void requestTownFonts();
  }, [surface]);

  const postMap = useMemo(() => new Map(posts.map((post) => [post.id, post])), [posts]);
  const sortedPosts = useMemo(() => [...posts].sort((a, b) => +new Date(b.date) - +new Date(a.date)), [posts]);
  const searchTextByPost = useMemo(() => new Map((searchEntries ?? []).map((entry) => [entry.id, entry.searchText])), [searchEntries]);
  const searchScores = useMemo(() => new Map(sortedPosts.map(post => [post.id, getScore(post, query, searchTextByPost.get(post.id))])), [sortedPosts, query, searchTextByPost]);
  const categories = useMemo(() => [...new Set(posts.map((post) => post.category))], [posts]);
  const tags = useMemo(() => [...new Set(posts.flatMap((post) => post.tags))], [posts]);
  const filteredPosts = useMemo(() => sortedPosts.filter((post) => {
    const matchesQuery = !query.trim() || (searchScores.get(post.id) ?? 0) > 0;
    const matchesCategory = !activeCategory || post.category === activeCategory;
    const matchesTag = !activeTag || post.tags.includes(activeTag);
    return matchesQuery && matchesCategory && matchesTag;
  }), [activeCategory, activeTag, query, searchScores, sortedPosts]);
  const searchResults = useMemo(() => filteredPosts
    .map((post) => ({ post, score: searchScores.get(post.id) ?? 0 }))
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((result) => result.post), [filteredPosts, searchScores]);
  const selectedPost = selectedPostId ? postMap.get(selectedPostId) : undefined;
  const selectedSections = selectedPostId ? contentById[selectedPostId] : undefined;
  useEffect(() => {
    if (surface !== 'article' || !selectedPostId || contentById[selectedPostId] || contentErrors[selectedPostId]) return;
    void loadArticle(selectedPostId).catch(() => {});
  }, [contentById, contentErrors, loadArticle, selectedPostId, surface]);
  useEffect(() => {
    if (!(searchOpen || query.trim()) || searchEntries || searchIndexRequested.current) return;
    searchIndexRequested.current = true;
    setSearchIndexStatus('loading');
    fetch('/data/search-index.json')
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: unknown = await response.json();
        if (!Array.isArray(data)) throw new Error('Invalid search payload');
        return data as SearchEntry[];
      })
      .then((entries) => { setSearchEntries(entries); setSearchIndexStatus('idle'); })
      .catch(() => {
        // Summary fields still provide a usable search; allow a later retry.
        searchIndexRequested.current = false;
        setSearchIndexStatus('error');
      });
  }, [query, searchEntries, searchOpen, searchRetry]);
  useEffect(() => {
    updatePageMeta(surface, selectedPost);
  }, [selectedPost, surface]);
  const { newPostIds, readPostIds } = useNewPostIds(posts, surface === 'article' && selectedSections ? selectedPost?.id : undefined);
  const { showGuide, markExplored } = useTownExploration();
  const guidePostId = showGuide ? sortedPosts[0]?.id : undefined;
  const hoveredPost = hoveredPostId ? postMap.get(hoveredPostId) : undefined;
  const touchPost = touchPostId ? postMap.get(touchPostId) : undefined;
  const sidebarModal = isMobile && mobileSidebarOpen;
  const highlightCategory = previewCategory ?? activeCategory;
  const highlightTag = previewTag ?? activeTag;
  const tourRoutes = useMemo(() => buildAutoTourRoutes(posts), [posts]);
  const activeTour = useMemo(
    () => (activeTourId ? tourRoutes.find((route) => route.id === activeTourId) : undefined),
    [activeTourId, tourRoutes],
  );
  const selectTour = useCallback((tourId?: string) => {
    setActiveTourId(tourId);
    tourStopCursorRef.current = -1;
    if (!tourId) return;
    const chosen = tourRoutes.find((route) => route.id === tourId);
    const firstId = chosen?.postIds.find((id) => postMap.has(id));
    if (firstId && resolvedLayout) {
      const plot = resolvedLayout.plots.find((p) => p.postId === firstId || p.seriesPostIds?.includes(firstId));
      if (plot && townSceneRef.current) {
        tourStopCursorRef.current = 0;
        townSceneRef.current.panToPoint(plot.x, plot.z, 1.8);
      }
    }
  }, [postMap, resolvedLayout, tourRoutes]);
  const goToNextTourStop = useCallback(() => {
    if (!activeTour) return;
    const validStops = activeTour.postIds.filter((id) => postMap.has(id));
    if (!validStops.length) return;
    const readSet = new Set(readPostIds);
    let nextIdx = -1;
    for (let step = 1; step <= validStops.length; step++) {
      const idx = (tourStopCursorRef.current + step + validStops.length) % validStops.length;
      if (!readSet.has(validStops[idx])) {
        nextIdx = idx;
        break;
      }
    }
    if (nextIdx < 0) nextIdx = (tourStopCursorRef.current + 1) % validStops.length;
    tourStopCursorRef.current = nextIdx;
    const stopId = validStops[nextIdx];
    prefetchArticle(stopId);
    setHoveredTarget({ kind: 'post', id: stopId });
    setHoverAnchor(undefined);
    const plot = resolvedLayout?.plots.find((p) => p.postId === stopId || p.seriesPostIds?.includes(stopId));
    if (plot) townSceneRef.current?.panToPoint(plot.x, plot.z, 1.9);
  }, [activeTour, postMap, prefetchArticle, readPostIds, resolvedLayout]);
  const activeSceneTarget = touchTarget ?? hoveredTarget;
  const arcSource = !activeTour && activeSceneTarget?.kind === 'post' ? activeSceneTarget : undefined;
  const relatedPostIds = useMemo(() => arcSource ? getRelatedPostIds(arcSource.id, posts) : undefined, [arcSource, posts]);
  const matchingPostIds = useMemo(() => {
    if (activeTour) return activeTour.postIds;
    if (!query.trim() && !highlightCategory && !highlightTag) return undefined;
    return sortedPosts.filter(post =>
      (!query.trim() || (searchScores.get(post.id) ?? 0) > 0) &&
      (!highlightCategory || post.category === highlightCategory) &&
      (!highlightTag || post.tags.includes(highlightTag)),
    ).map(post => post.id);
  }, [activeTour, query, highlightCategory, highlightTag, sortedPosts, searchScores]);
  const sidebarPosts = sidebarPanel === 'category-posts' ? sortedPosts.filter((post) => post.category === sidebarCategory) : sidebarPanel === 'tag-posts' ? sortedPosts.filter((post) => sidebarTag && post.tags.includes(sidebarTag)) : sortedPosts;

  useEffect(() => {
    const media = window.matchMedia('(max-width: 720px)');
    const update = () => {
      setIsMobile(media.matches);
      if (!media.matches) setMobileSidebarOpen(false);
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!isMobile || !searchOpen) return;
    const dismissSearch = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.topnav-center, .mobile-search-toggle')) return;
      setSearchOpen(false);
      inputRef.current?.blur();
    };
    document.addEventListener('pointerdown', dismissSearch);
    return () => document.removeEventListener('pointerdown', dismissSearch);
  }, [isMobile, searchOpen]);

  useEffect(() => {
    if (!sidebarModal) return;
    const sidebar = sidebarRef.current;
    if (!sidebar) return;
    sidebar.querySelector<HTMLButtonElement>('.mobile-sidebar-close')?.focus();
    // Keep keyboard focus in the mobile modal; off-canvas controls and the
    // background are inert so assistive technology cannot enter hidden UI.
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const controls = Array.from(sidebar.querySelectorAll<HTMLElement>('button, a[href], input, [tabindex="0"]'))
        .filter((element) => element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    };
    document.addEventListener('keydown', trapFocus);
    return () => {
      document.removeEventListener('keydown', trapFocus);
      menuButtonRef.current?.focus({ preventScroll: true });
    };
  }, [sidebarModal]);

  useEffect(() => {
    const motionMedia=window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion=()=>setReducedMotion(motionMedia.matches);
    syncMotion();motionMedia.addEventListener('change',syncMotion);
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (sidebarRef.current?.getAttribute('aria-modal') === 'true') return;
        setSearchOpen(true);
        window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
      }
      if (event.key === 'Escape') {
        pendingArticle.current = undefined;
        pendingPlace.current = undefined;
        setActiveTourId(undefined);
        closeChronicle(true);
        setSearchOpen(false);
        inputRef.current?.blur();
        setHoveredTarget(undefined);
        setHoverAnchor(undefined);
        setMobileSidebarOpen(false);
        setTouchTarget(undefined);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown);motionMedia.removeEventListener('change',syncMotion); };
  }, []);

  useEffect(() => {
    pendingArticle.current = undefined;
    townSceneRef.current?.cancelFocus();
    setMobileSidebarOpen(false);
    setTouchTarget(undefined);
    setSearchOpen(false);
    inputRef.current?.blur();
    setPreviewCategory(undefined);
    setPreviewTag(undefined);
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
    closeChronicle(false);
    if (navigation.surface !== 'town') pendingPlace.current = undefined;
  }, [closeChronicle, navigation]);

  const cancelPlace = () => { pendingPlace.current = undefined; setBlockedFriend(undefined); };
  const finishPlace = () => {
    const entry = pendingPlace.current;
    if (!entry) return;
    const { id, restoreView } = entry;
    if (id === 'about') navigateTo('about');
    else {
      const friend = friendLinks.find(friend => `friend:${friend.id}` === id);
      if (friend) {
        const target = window.open(friend.url, '_blank');
        if (target) target.opener = null;
        else setBlockedFriend(friend);
        restoreView?.();
      }
    }
    pendingPlace.current = undefined;
  };
  const focusPlace = () => {
    const entry = pendingPlace.current;
    if (entry && !townSceneRef.current?.focusPlace(entry.id, finishPlace, cancelPlace)) finishPlace();
  };
  const openChronicle = () => {
    chronicleVisitTokenRef.current += 1;
    const visitToken = chronicleVisitTokenRef.current;
    cancelPlace();
    pendingArticle.current = undefined;
    setMobileSidebarOpen(false);
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
    setTouchTarget(undefined);
    const fromTown = surface === 'town' && window.location.pathname === '/';
    if (fromTown && !chronicleRestoreView.current) {
      const camera = getTownCamera();
      if (camera) chronicleRestoreView.current = townSceneRef.current?.captureReturnView(camera);
    }
    const reveal = () => {
      if (visitToken !== chronicleVisitTokenRef.current) return;
      setChronicleOpen(true);
    };
    if (!fromTown || reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      reveal();
      return;
    }
    mainSurfaceRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    const started = townSceneRef.current?.focusPlace(
      'chronicle',
      reveal,
      () => {
        if (visitToken !== chronicleVisitTokenRef.current) return;
        setChronicleOpen(false);
        chronicleRestoreView.current = undefined;
      },
      1.95,
    );
    if (!started) reveal();
  };
  const selectPlace = (id: string) => {
    if (id === 'about' && surface === 'about') { setMobileSidebarOpen(false); return; }
    if (id === 'chronicle') {
      openChronicle();
      return;
    }
    if (id !== 'about' && !friendLinks.some(friend => `friend:${friend.id}` === id)) return;
    const fromTown = surface === 'town' && window.location.pathname === '/';
    const camera = fromTown ? getTownCamera() : undefined;
    if (fromTown && id === 'about' && camera) preFocusCameraRef.current = camera;
    const restoreView = camera && id !== 'about' ? pendingPlace.current?.restoreView ?? townSceneRef.current?.captureReturnView(camera) : undefined;
    const entry = { id, camera, restoreView };
    pendingArticle.current = undefined;
    townSceneRef.current?.cancelFocus();
    pendingPlace.current = entry;
    setBlockedFriend(undefined);
    setMobileSidebarOpen(false);
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
    if (!fromTown || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { finishPlace(); return; }
    mainSurfaceRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    window.requestAnimationFrame(() => { if (pendingPlace.current === entry) focusPlace(); });
  };

  const navigate = (nextSurface: MainSurface, postId?: string) => {
    navigateTo(nextSurface, postId);
    cancelPlace();
    townSceneRef.current?.cancelFocus();
    setMobileSidebarOpen(false);
    setTouchTarget(undefined);
    setSearchOpen(false);
    inputRef.current?.blur();
    pendingArticle.current = undefined;
  };

  const openArticle = (id: string) => {
    // History changes before React commits; a late click must not restart a departing town.
    const fromTown = surface === 'town' && window.location.pathname === '/';
    const camera = fromTown ? getTownCamera() : undefined;
    if (fromTown && camera) preFocusCameraRef.current = camera;
    const entry = { id, camera };
    cancelPlace();
    closeChronicle(false);
    void loadArticle(id).catch(() => {});
    setPreviewCategory(undefined);
    setPreviewTag(undefined);
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
    setMobileSidebarOpen(false);
    setTouchTarget(undefined);
    setSearchOpen(false);
    inputRef.current?.blur();
    pendingArticle.current = entry;
    const enter = () => { if (pendingArticle.current === entry) navigate('article', id); };
    if (fromTown && !window.matchMedia('(prefers-reduced-motion: reduce)').matches && townSceneRef.current?.focusPost(id, enter)) return;
    enter();
  };

  useEffect(() => {
    if (!reducedMotion) return;
    const place = pendingPlace.current;
    if (place) {
      townSceneRef.current?.cancelFocus();
      pendingPlace.current = place;
      finishPlace();
    }
    else if (pendingArticle.current) navigate('article', pendingArticle.current.id);
  }, [reducedMotion]);

  const chooseCategory = (category?: string) => {
    setPreviewCategory(undefined);
    setPreviewTag(undefined);
    setTouchTarget(undefined);
    setActiveCategory(category);
    setActiveTag(undefined);
    setSidebarCategory(category);
    setSidebarTag(undefined);
    setSidebarPanel(category ? 'category-posts' : 'categories');
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
  };
  const chooseTag = (tag?: string) => {
    setPreviewCategory(undefined);
    setPreviewTag(undefined);
    setTouchTarget(undefined);
    setActiveTag(tag);
    setActiveCategory(undefined);
    setSidebarTag(tag);
    setSidebarCategory(undefined);
    setSidebarPanel(tag ? 'tag-posts' : 'tags');
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
  };
  const clearFilters = () => {
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
    setTouchTarget(undefined);
    setPreviewCategory(undefined);
    setPreviewTag(undefined);
    setQuery('');
    setActiveCategory(undefined);
    setActiveTag(undefined);
    setSidebarCategory(undefined);
    setSidebarTag(undefined);
    setSearchOpen(false);
  };
  const onHoverTarget = (target?: TownTarget, anchor?: SceneAnchor) => {
    setHoveredTarget(target);
    setHoverAnchor(anchor);
    setTouchTarget(undefined);
    if (!target) {
      setPreviewCategory(undefined);
      setPreviewTag(undefined);
    }
  };
  const onSidebarPostHover = (id?: string) => {
    setHoveredTarget(id ? { kind: 'post', id } : undefined);
    setHoverAnchor(undefined);
  };
  const onCategoryPreview = (category?: string) => {
    setPreviewCategory(category);
    setPreviewTag(undefined);
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
  };
  const onTagPreview = (tag?: string) => {
    setPreviewTag(tag);
    setPreviewCategory(undefined);
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
  };
  const onResolveTargetAnchor = (target: TownTarget, anchor: SceneAnchor) => {
    if (hoveredTarget?.kind === target.kind && hoveredTarget.id === target.id) setHoverAnchor(anchor);
  };
  const openExplore = (panel: 'categories' | 'tags' | 'friends') => {
    setTouchTarget(undefined);
    setPreviewCategory(undefined);
    setPreviewTag(undefined);
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
    if (panel === 'categories') setSidebarPanel(sidebarCategory ? 'category-posts' : 'categories');
    if (panel === 'tags') setSidebarPanel(sidebarTag ? 'tag-posts' : 'tags');
    if (panel === 'friends') setSidebarPanel('friends');
  };
  const selectSceneTarget = (target: TownTarget, pointerType?: string) => {
    if (pointerType === 'touch' && (touchTarget?.kind !== target.kind || touchTarget.id !== target.id)) {
      setTouchTarget(target);
      setHoveredTarget(undefined);
      setHoverAnchor(undefined);
      return;
    }
    setTouchTarget(undefined);
    if (target.kind === 'post') { markExplored(); openArticle(target.id); }
    else selectPlace(target.id);
  };
  const openMobileSidebar = () => {
    setHoveredTarget(undefined);
    setHoverAnchor(undefined);
    setTouchTarget(undefined);
    setPreviewCategory(undefined);
    setPreviewTag(undefined);
    setSearchOpen(false);
    inputRef.current?.blur();
    setMobileSidebarOpen(true);
  };

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // Safari may send a plain Enter just after the candidate-selection composition ends.
    const imeKey = (event.nativeEvent as { keyCode: number }).keyCode === 229;
    if (searchIme.current.composing || event.nativeEvent.isComposing || imeKey || (event.key === 'Enter' && performance.now() - searchIme.current.endedAt < 250)) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const index = Math.min(searchResultIndex + 1, Math.max(0, searchResults.length - 1));
      setSearchResultIndex(index);
      onSidebarPostHover(searchResults[index]?.id);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const index = Math.max(0, searchResultIndex - 1);
      setSearchResultIndex(index);
      onSidebarPostHover(searchResults[index]?.id);
    } else if (event.key === 'Enter' && searchResults[searchResultIndex]) {
      openArticle(searchResults[searchResultIndex].id);
      setSearchOpen(false);
    }
  };

  return (
    <div className={`app-shell ${colorMode === 'night' ? 'mode-night' : ''} ${sidebarModal ? 'has-mobile-sidebar' : ''} ${!isMobile && sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
      {sidebarModal && <button className="mobile-sidebar-backdrop" type="button" tabIndex={-1} aria-label="关闭侧边栏" onClick={() => setMobileSidebarOpen(false)} />}
      <aside id="site-sidebar" ref={sidebarRef} role={sidebarModal ? 'dialog' : undefined} aria-modal={sidebarModal ? true : undefined} inert={(isMobile && !mobileSidebarOpen) || (!isMobile && sidebarCollapsed)} className={`sidebar ${mobileSidebarOpen ? 'is-mobile-open' : ''}`} aria-label={`${siteConfig.title} 侧边栏`}>
        <div className="sidebar-scroll">
          <div className="sidebar-fixed-head">
            <div className="brand-block"><div className="brand-mark brand-image"><SidebarImage src={siteConfig.logo} alt="" mobileOpen={mobileSidebarOpen} /></div><div><div className="brand-name">{siteConfig.title}</div><div className="brand-subtitle">{siteConfig.tagline}</div></div><button className="mobile-sidebar-close" type="button" aria-label="关闭侧边栏" onClick={() => setMobileSidebarOpen(false)}>{icon('close')}</button></div>
            <div className="sidebar-rule" />
            <nav className="desktop-sidebar-nav" aria-label="侧边栏入口">
              <button className={`nav-item ${sidebarPanel === 'profile' ? 'is-active' : ''}`} onClick={() => { setSidebarPanel('profile'); setActiveCategory(undefined); setActiveTag(undefined); setSidebarCategory(undefined); setSidebarTag(undefined); }}>{icon('home')}<span>名片</span></button>
              <button className={`nav-item ${sidebarPanel === 'list' ? 'is-active' : ''}`} onClick={() => { setSidebarPanel('list'); }}>{icon('archive')}<span>列表</span><span className="nav-count">{String(posts.length).padStart(2, '0')}</span></button>
              <button className={`nav-item ${sidebarPanel === 'categories' || sidebarPanel === 'category-posts' ? 'is-active' : ''}`} onClick={() => openExplore('categories')}>{icon('category')}<span>分类</span><span className="nav-count">{String(categories.length).padStart(2, '0')}</span></button>
              <button className={`nav-item ${sidebarPanel === 'tags' || sidebarPanel === 'tag-posts' ? 'is-active' : ''}`} onClick={() => openExplore('tags')}>{icon('tag')}<span>标签</span><span className="nav-count">{String(tags.length).padStart(2, '0')}</span></button>
              <button className={`nav-item ${sidebarPanel === 'friends' ? 'is-active' : ''}`} onClick={() => openExplore('friends')}>{icon('friends')}<span>友邻</span><span className="nav-count">{String(friendLinks.length).padStart(2, '0')}</span></button>
            </nav>
            <div className="mobile-sidebar-nav">
              <nav className="primary-nav">
                <a className={`nav-item ${surface === 'town' && sidebarPanel === 'profile' ? 'is-active' : ''}`} href="/" onClick={(event) => handleInternalClick(event, () => navigate('town'))}>{icon('home')}<span>小镇</span></a>
                <a className={`nav-item ${surface === 'archive' ? 'is-active' : ''}`} href="/posts/" onClick={(event) => handleInternalClick(event, () => { setQuery(''); setActiveCategory(undefined); setActiveTag(undefined); navigate('archive'); })}>{icon('archive')}<span>档案</span></a>
                <a className={`nav-item ${surface === 'about' ? 'is-active' : ''}`} href="/about/" onClick={(event) => handleInternalClick(event, () => selectPlace('about'))}>{icon('home')}<span>关于</span></a>
              </nav>
              <div className="sidebar-section-label">探索</div>
              <nav className="secondary-nav">
                <button className={`nav-item ${sidebarPanel === 'profile' ? 'is-active' : ''}`} onClick={() => { setSidebarPanel('profile'); setActiveCategory(undefined); setActiveTag(undefined); setSidebarCategory(undefined); setSidebarTag(undefined); }}>{icon('home')}<span>名片</span></button>
                <button className={`nav-item ${sidebarPanel === 'categories' || sidebarPanel === 'category-posts' ? 'is-active' : ''}`} onClick={() => openExplore('categories')}>{icon('category')}<span>分类</span><span className="nav-count">{String(categories.length).padStart(2, '0')}</span></button>
                <button className={`nav-item ${sidebarPanel === 'tags' || sidebarPanel === 'tag-posts' ? 'is-active' : ''}`} onClick={() => openExplore('tags')}>{icon('tag')}<span>标签</span><span className="nav-count">{String(tags.length).padStart(2, '0')}</span></button>
                <button className={`nav-item ${sidebarPanel === 'friends' ? 'is-active' : ''}`} onClick={() => openExplore('friends')}>{icon('friends')}<span>友邻</span><span className="nav-count">{String(friendLinks.length).padStart(2, '0')}</span></button>
              </nav>
            </div>
          </div>
          <div className={`sidebar-content-scroll ${sidebarPanel === 'profile' ? 'is-profile' : ''}`}>
            <SidebarContent onHoverPlace={(id, anchor) => { setHoveredTarget(id ? { kind: 'place', id } : undefined); setHoverAnchor(anchor); }} onSelectPlace={selectPlace} mobileOpen={mobileSidebarOpen} panel={sidebarPanel} posts={sidebarPosts} categories={categories} tags={tags} activeCategory={sidebarCategory} activeTag={sidebarTag} hoveredPostId={hoveredPostId} onHover={onSidebarPostHover} onPrefetch={prefetchArticle} onCategoryPreview={onCategoryPreview} onTagPreview={onTagPreview} onCategory={chooseCategory} onTag={chooseTag} onOpenArticle={openArticle} onBack={() => { setPreviewCategory(undefined); setPreviewTag(undefined); setSidebarPanel(sidebarCategory ? 'categories' : sidebarTag ? 'tags' : 'profile'); setSidebarCategory(undefined); setSidebarTag(undefined); setActiveCategory(undefined); setActiveTag(undefined); }} />
          </div>
        </div>
        <div className="sidebar-footer">
          <div className="sidebar-footer-main"><span>{siteConfig.copyright} <a className="sidebar-rss-link" href="/rss.xml" aria-label="订阅 RSS">RSS</a></span></div>
          <div className="sidebar-powered">Powered by <a className="sidebar-powered-link" href="https://github.com/BURIBURI-ZAEMON1/Blog-Town" target="_blank" rel="noreferrer noopener">Blog-Town</a></div>
        </div>
      </aside>
      <button className={`desktop-sidebar-toggle ${sidebarCollapsed ? 'is-collapsed' : ''}`} type="button" aria-label={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'} aria-expanded={!sidebarCollapsed} aria-controls="site-sidebar" title={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'} onClick={toggleSidebarCollapsed}>{icon('chevron')}</button>

      <main className="main-surface" inert={sidebarModal}>
        <header className={`topnav ${searchOpen ? 'is-search-open' : ''}`}>
          <div className="town-nav-start">
            <button ref={menuButtonRef} className="mobile-sidebar-toggle" type="button" aria-label={mobileSidebarOpen ? '关闭侧边栏' : '打开侧边栏'} aria-expanded={mobileSidebarOpen} aria-controls="site-sidebar" onClick={openMobileSidebar}>{icon(mobileSidebarOpen ? 'close' : 'menu')}</button>
          </div>
          <a className="top-wordmark" href="https://github.com/BURIBURI-ZAEMON1/Blog-Town" target="_blank" rel="noreferrer noopener" aria-label="Blog Town GitHub 仓库"><span>Blog</span> <strong>Town</strong>{icon('external')}</a>
          <nav className="desktop-top-links" aria-label="主导航"><a className={`topnav-link ${surface === 'town' ? 'is-active' : ''}`} href="/" onClick={(event) => handleInternalClick(event, () => navigate('town'))}><span>小镇</span></a><a className={`topnav-link ${surface === 'archive' ? 'is-active' : ''}`} href="/posts/" onClick={(event) => handleInternalClick(event, () => { setQuery(''); setActiveCategory(undefined); setActiveTag(undefined); navigate('archive'); })}><span>档案</span></a><a className={`topnav-link ${surface === 'about' ? 'is-active' : ''}`} href="/about/" onClick={(event) => handleInternalClick(event, () => selectPlace('about'))}><span>关于</span></a></nav>
          <div className="topnav-center" id="topnav-search"><div className="top-search"><span>{icon('search')}</span><input ref={inputRef} value={query} onChange={(event) => { setQuery(event.target.value); setHoveredTarget(undefined); setHoverAnchor(undefined); setTouchTarget(undefined); setSearchOpen(true); setSearchResultIndex(0); }} onFocus={() => setSearchOpen(true)} onCompositionStart={() => { searchIme.current.composing = true; }} onCompositionEnd={() => { searchIme.current.composing = false; searchIme.current.endedAt = performance.now(); }} onKeyDown={onSearchKeyDown} placeholder="寻找一篇笔记…" aria-label="搜索文章" /><kbd>⌘ K</kbd>{searchOpen && query && <SearchDropdown results={searchResults} activeIndex={searchResultIndex} onHover={onSidebarPostHover} onPrefetch={prefetchArticle} onOpen={openArticle} onArchive={() => { setSearchOpen(false); navigate('archive'); }} status={searchIndexStatus} onRetry={() => { searchIndexRequested.current = false; setSearchIndexStatus('idle'); setSearchRetry((value) => value + 1); }} />}</div></div>
          <div className="topnav-actions">
            {surface === 'town' && <button type="button" className="mode-button town-quality" aria-pressed={highDefinition} aria-label="高清模式" title={highDefinition ? '切换到标准画质' : '切换到高清画质'} onClick={() => setHighDefinition(value => !value)}>
              <svg className="icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M12 17v3m-4 0h8" /></svg>
              {highDefinition ? '高清' : '标准'}
            </button>}
            <button className="mobile-search-toggle" aria-controls="topnav-search" aria-label={searchOpen ? '关闭搜索' : '打开搜索'} aria-expanded={searchOpen} onClick={() => { if (searchOpen) { setSearchOpen(false); inputRef.current?.blur(); } else { setSearchOpen(true); window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true })); } }}>{icon(searchOpen ? 'close' : 'search')}</button><button className="mode-button" onClick={toggleColorMode} aria-label="切换昼夜模式">{colorMode === 'day' ? icon('moon') : icon('sun')}<span>{colorMode === 'day' ? '夜间' : '日间'}</span></button><label className="season-control" title={SEASON_PROFILES[season].description}>
            <span className="visually-hidden">小镇季节</span>{icon(SEASON_PROFILES[season].glyph)}
            <select aria-label="小镇季节" value={automaticSeason ? 'auto' : season} onChange={(event) => {
              const value=event.target.value;
              setAutomaticSeason(value==='auto');
              setSeason(value==='auto' ? calendarSeason : value as Season);
            }}>
              <option value="auto">当季 · {SEASON_PROFILES[calendarSeason].label}</option>
              {SEASON_ORDER.map(value=><option key={value} value={value}>{SEASON_PROFILES[value].label}季</option>)}
            </select>{icon('chevron')}
          </label></div>
        </header>

        <div className="main-scroll" ref={mainSurfaceRef}>
        {(surface === 'town' || (!isMobile && hasEnteredTown)) && <section className="town-home" hidden={surface !== 'town'} aria-hidden={surface !== 'town' ? true : undefined}>
          <h1 className="visually-hidden">{siteConfig.title} — {siteConfig.tagline}</h1>
          {resolvedLayout ? (
            <TownStage active={surface === 'town'} initialCamera={navigation.restore?.camera} onSceneError={finishPlace} onSceneReady={focusPlace} target={touchTarget ?? hoveredTarget} matchingPostIds={matchingPostIds} arcSource={arcSource} relatedPostIds={relatedPostIds} tourPostIds={activeTour?.postIds} readPostIds={readPostIds} autoChatterEnabled={siteConfig.autoChatterEnabled} highDefinition={highDefinition} onHoverTarget={onHoverTarget} onResolveTargetAnchor={onResolveTargetAnchor} onSelectTarget={selectSceneTarget} sceneRef={townSceneRef} posts={posts} sortedPosts={sortedPosts} tours={tourRoutes} activeTourId={activeTour?.id} hoveredPostId={hoveredPostId} chronicleOpen={chronicleOpen} onSelectTour={selectTour} onNextTourStop={goToNextTourStop} onHoverPost={onSidebarPostHover} onPrefetch={prefetchArticle} onOpenArticle={openArticle} layout={resolvedLayout} newPostIds={newPostIds} guidePostId={guidePostId} onTownExplored={markExplored} season={season} colorMode={colorMode} reducedMotion={reducedMotion} hoveredPost={hoveredPost} hoverAnchor={hoverAnchor} touchPost={touchPost} touchPlaceId={touchPlaceId} onCloseTouchPreview={() => setTouchTarget(undefined)} />
          ) : layoutError ? (
            <EmptyView title="小镇地图暂时无法载入" copy="地图布局请求失败，请重试或前往档案页阅读。" action="重新载入地图" onAction={() => { setLayoutError(false); setLayoutRetry((value) => value + 1); }} />
          ) : (
            <div className="town-stage-wrap"><TownLoading ready={false} reducedMotion={reducedMotion} /></div>
          )}

          <p className="mobile-town-hint">点击建筑预览，再次点击或选择「阅读文章」打开；单指任意方向拖动小镇，双指捏合缩放。在小镇外滑动可浏览页面。</p>
          <div className="town-mobile-support">
            <div className="town-caption"><span><i className="caption-dot" /> {siteConfig.title} · {SEASON_PROFILES[season].label}季小镇</span><span>建筑即文章 / {resolvedLayout?.plots.length ?? 0} buildings / {posts.length} article floors</span><span className="caption-spacer" /><a href="/posts/" onClick={(event) => handleInternalClick(event, () => navigate('archive'))}>打开完整档案 {icon('arrow')}</a></div>
            <RecentPosts posts={filteredPosts.slice(0, 5)} hasFilter={Boolean(query || activeCategory || activeTag)} onOpen={openArticle} onPrefetch={prefetchArticle} onClear={clearFilters} />
          </div>
        </section>}
        {surface === 'about' && <AboutView posts={posts} totals={viewSnapshot?.totals} />}
        {surface === 'archive' && <ArchiveView posts={filteredPosts} totalCount={posts.length} query={query} activeCategory={activeCategory} activeTag={activeTag} onOpen={openArticle} onPrefetch={prefetchArticle} onChooseCategory={chooseCategory} onChooseTag={chooseTag} onClearFilters={clearFilters} />}
        {surface === 'article' && selectedPost && selectedSections && <ArticleView readerCount={viewSnapshot?.readers} colorMode={colorMode} navigation={navigation} post={selectedPost} sections={selectedSections} layout={resolvedLayout} scrollRoot={mainSurfaceRef} onOpen={openArticle} onPrefetch={prefetchArticle} seriesPosts={selectedPost.series ? sortedPosts.filter((post) => post.series === selectedPost.series).sort((a, b) => (a.seriesIndex ?? 0) - (b.seriesIndex ?? 0)) : []} />}
        {surface === 'article' && selectedPost && !selectedSections && <ArticleLoading post={selectedPost} error={Boolean(contentErrors[selectedPost.id])} onRetry={() => { void loadArticle(selectedPost.id).catch(() => {}); }} />}
        {surface === 'article' && !selectedPost && <EmptyView title="还没有选择文章" copy="从小镇或侧边栏打开一篇笔记吧。" action="回到小镇" onAction={() => navigate('town')} />}
        </div>
      </main>
      {blockedFriend && <div className="friend-visit-fallback" role="status"><span>浏览器拦截了新标签页。</span><a href={blockedFriend.url} target="_blank" rel="noreferrer noopener" onClick={() => setBlockedFriend(undefined)}>访问{blockedFriend.nickname}{icon('external')}</a><button type="button" aria-label="关闭跳转提示" onClick={() => setBlockedFriend(undefined)}>{icon('close')}</button></div>}
      {surface === 'town' && <PlaceTooltip id={hoveredPlaceId} anchor={placeAnchor} layout={resolvedLayout} />}
      {surface === 'town' && chronicleOpen && <TownChronicleCard posts={posts} readPostIds={readPostIds} totals={viewSnapshot?.totals} onPrefetch={prefetchArticle} onOpenPost={(postId) => { markExplored(); openArticle(postId); }} onClose={() => closeChronicle(true)} />}
    </div>
  );
}

function SidebarContent({ onHoverPlace, onSelectPlace, mobileOpen, panel, posts, categories, tags, activeCategory, activeTag, hoveredPostId, onHover, onPrefetch, onCategoryPreview, onTagPreview, onCategory, onTag, onOpenArticle, onBack }: { onHoverPlace: (id?: string, anchor?: SceneAnchor) => void; onSelectPlace: (id: string) => void; mobileOpen: boolean; panel: SidebarPanel; posts: TownPostSummary[]; categories: string[]; tags: string[]; activeCategory?: string; activeTag?: string; hoveredPostId?: string; onHover: (id?: string) => void; onPrefetch: (id: string) => void; onCategoryPreview: (value?: string) => void; onTagPreview: (value?: string) => void; onCategory: (value?: string) => void; onTag: (value?: string) => void; onOpenArticle: (id: string) => void; onBack: () => void }) {
  if (panel === 'categories' || panel === 'category-posts') return <div className="sidebar-panel"><SidebarPanelHeader title={panel === 'category-posts' ? activeCategory ?? '分类文章' : '分类'} eyebrow="CATEGORIES" onBack={panel === 'category-posts' ? onBack : undefined} />{panel === 'categories' ? <div className="sidebar-taxonomy">{categories.map((category) => <button key={category} className={activeCategory === category ? 'is-selected' : ''} onPointerEnter={(event) => { if (event.pointerType === 'mouse') onCategoryPreview(category); }} onPointerLeave={(event) => { if (event.pointerType === 'mouse') onCategoryPreview(undefined); }} onFocus={() => onCategoryPreview(category)} onBlur={() => onCategoryPreview(undefined)} onClick={() => onCategory(category)}><span>{category}</span><b>{posts.filter((post) => post.category === category).length}</b></button>)}</div> : <SidebarPostList posts={posts} hoveredPostId={hoveredPostId} onHover={onHover} onPrefetch={onPrefetch} onOpenArticle={onOpenArticle} />}</div>;
  if (panel === 'tags' || panel === 'tag-posts') return <div className="sidebar-panel"><SidebarPanelHeader title={panel === 'tag-posts' ? `#${activeTag ?? '标签'}` : '标签'} eyebrow="TAGS" onBack={panel === 'tag-posts' ? onBack : undefined} />{panel === 'tags' ? <div className="sidebar-tags">{tags.map((tag) => <button key={tag} className={activeTag === tag ? 'is-selected' : ''} onPointerEnter={(event) => { if (event.pointerType === 'mouse') onTagPreview(tag); }} onPointerLeave={(event) => { if (event.pointerType === 'mouse') onTagPreview(undefined); }} onFocus={() => onTagPreview(tag)} onBlur={() => onTagPreview(undefined)} onClick={() => onTag(tag)}>#{tag}</button>)}</div> : <SidebarPostList posts={posts} hoveredPostId={hoveredPostId} onHover={onHover} onPrefetch={onPrefetch} onOpenArticle={onOpenArticle} />}</div>;
  if (panel === 'friends') return <div className="sidebar-panel"><SidebarPanelHeader title="友邻" eyebrow="FRIEND LINKS" />{friendLinks.length ? <div className="friends-list">{friendLinks.map((friend) => <a className="friend-row" onPointerEnter={(event) => { if (event.pointerType === 'mouse') onHoverPlace(`friend:${friend.id}`, { x: event.clientX, y: event.clientY }); }} onPointerLeave={() => onHoverPlace(undefined)} onFocus={(event) => { const rect = event.currentTarget.getBoundingClientRect(); onHoverPlace(`friend:${friend.id}`, { x: rect.right, y: rect.top }); }} onBlur={() => onHoverPlace(undefined)} onClick={(event) => handleInternalClick(event, () => onSelectPlace(`friend:${friend.id}`))} href={friend.url} target="_blank" rel="noreferrer noopener" key={friend.id}><span className="friend-avatar"><img src={friend.avatar} alt="" loading="lazy" /></span><span><strong>{friend.nickname}</strong>{friend.description && <small>{friend.description}</small>}</span>{icon('external')}</a>)}</div> : <div className="sidebar-empty">还没有友邻，等一封新信。</div>}</div>;
  if (panel === 'list') return <div className="sidebar-panel list-panel"><SidebarPanelHeader title="文章列表" eyebrow="ALL NOTES" /><SidebarPostList posts={posts} hoveredPostId={hoveredPostId} onHover={onHover} onPrefetch={onPrefetch} onOpenArticle={onOpenArticle} /></div>;
  return <div className="profile-panel"><a className="profile-avatar-link" href="/about/" aria-label={`关于${siteConfig.profile.name}`} onPointerEnter={(event) => { if (event.pointerType === 'mouse') onHoverPlace('about', { x: event.clientX, y: event.clientY }); }} onPointerLeave={() => onHoverPlace(undefined)} onFocus={(event) => { const rect = event.currentTarget.getBoundingClientRect(); onHoverPlace('about', { x: rect.right, y: rect.top }); }} onBlur={() => onHoverPlace(undefined)} onClick={(event) => handleInternalClick(event, () => onSelectPlace('about'))}><SidebarImage className="profile-avatar" src={siteConfig.profile.avatar} alt="" mobileOpen={mobileOpen} /></a><span className="panel-eyebrow">ABOUT ME</span><h2>{siteConfig.profile.name}</h2><strong className="profile-headline">{siteConfig.profile.headline}</strong><p>{siteConfig.profile.bio}</p>{siteConfig.profile.links.length > 0 && <div className="profile-links">{siteConfig.profile.links.map((link) => <a key={link.id} href={link.url} aria-label={link.label} title={link.label} target={link.url.startsWith('http') ? '_blank' : undefined} rel={link.url.startsWith('http') ? 'noreferrer noopener' : undefined}><img className="profile-link-logo" src={link.logo} alt="" loading="lazy" /><span className="visually-hidden">{link.label}</span></a>)}</div>}</div>;
}

function SidebarPanelHeader({ title, eyebrow, onBack }: { title: string; eyebrow: string; onBack?: () => void }) { return <div className="sidebar-panel-header">{onBack && <button onClick={onBack} aria-label="返回面板">{icon('back')}</button>}<div><span>{eyebrow}</span><strong>{title}</strong></div></div>; }
function SidebarPostList({ posts, hoveredPostId, onHover, onPrefetch, onOpenArticle }: { posts: TownPostSummary[]; hoveredPostId?: string; onHover: (id?: string) => void; onPrefetch: (id: string) => void; onOpenArticle: (id: string) => void }) { return <div className="sidebar-posts">{posts.map((post, index) => <a key={post.id} href={`/posts/${encodeURIComponent(post.id)}/`} className={`sidebar-post ${hoveredPostId === post.id ? 'is-hovered' : ''}`} onPointerEnter={(event) => { onPrefetch(post.id); if (event.pointerType === 'mouse') onHover(post.id); }} onPointerLeave={(event) => { if (event.pointerType === 'mouse') onHover(undefined); }} onFocus={() => { onPrefetch(post.id); onHover(post.id); }} onBlur={() => onHover(undefined)} onClick={(event) => handleInternalClick(event, () => onOpenArticle(post.id))}><span className="sidebar-post-index">{String(index + 1).padStart(2, '0')}</span><span><strong>{post.title}</strong><small>{post.category} · {formatDate(post.date)}</small></span>{icon('chevron')}</a>)}</div>; }

function SearchDropdown({ results, activeIndex, onHover, onPrefetch, onOpen, onArchive, status, onRetry }: { results: TownPostSummary[]; activeIndex: number; onHover: (id?: string) => void; onPrefetch: (id: string) => void; onOpen: (id: string) => void; onArchive: () => void; status: 'idle' | 'loading' | 'error'; onRetry: () => void }) { return <div className="search-dropdown"><span className="dropdown-label">SEARCHING THE TOWN · {status === 'loading' ? '…' : results.length}</span>{status === 'loading' ? <div className="empty-search" role="status" aria-live="polite">正在搜索全文…</div> : status === 'error' ? <div className="empty-search" role="alert">全文搜索暂时不可用。<button type="button" onClick={onRetry}>重新载入</button></div> : results.length ? results.map((post, index) => <a key={post.id} href={`/posts/${encodeURIComponent(post.id)}/`} className={`search-result ${index === activeIndex ? 'is-highlighted' : ''}`} onPointerEnter={(event) => { onPrefetch(post.id); if (event.pointerType === 'mouse') onHover(post.id); }} onPointerLeave={(event) => { if (event.pointerType === 'mouse') onHover(undefined); }} onFocus={() => { onPrefetch(post.id); onHover(post.id); }} onBlur={() => onHover(undefined)} onClick={(event) => handleInternalClick(event, () => onOpen(post.id))}><span className="search-result-index">0{index + 1}</span><span><strong>{post.title}</strong><small>{post.category} · {post.readingTime} min</small></span>{icon('arrow')}</a>) : <div className="empty-search">没有找到相关笔记。</div>}{status === 'idle' && results.length > 0 && <a className="dropdown-full" href="/posts/" onClick={(event) => handleInternalClick(event, onArchive)}>查看全部结果 {icon('arrow')}</a>}</div>; }

function PlaceTooltip({ id, anchor, layout }: { id?: string; anchor?: SceneAnchor; layout?: TownLayout }) {
  if (!id || !anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return null;
  return <div className="town-tooltip town-post-preview town-place-tooltip" role="status" ref={previewPosition(anchor, id.startsWith('friend:'))}><PlaceSummary id={id} layout={layout} /></div>;
}

function PlaceSummary({ id, layout }: { id: string; layout?: TownLayout }) {
  const friend = friendLinks.find(friend => `friend:${friend.id}` === id);
  const feature = layout?.features?.find(feature => feature.id === id);
  if (!friend && !feature) return null;
  return friend ? <><div className="place-tooltip-heading"><img src={friend.avatar} alt="" /><strong>{friend.nickname}</strong></div>{friend.description && <p>{friend.description}</p>}</> : <><strong>{feature!.title}</strong><p>{feature!.summary}</p></>;
}

function previewPosition(anchor: SceneAnchor, below: boolean) {
  return (card: HTMLDivElement | null) => {
    if (!card) return;
    const { width, height } = card.getBoundingClientRect();
    const maxLeft = window.innerWidth - width - 12;
    const maxTop = window.innerHeight - height - 12;
    const fitsBelow = below && anchor.y + 24 <= maxTop;
    const side = anchor.x + 16 <= maxLeft ? anchor.x + 16 : anchor.x - width - 16;
    const left = fitsBelow ? anchor.x - width / 2 : side;
    const top = fitsBelow ? anchor.y + 24 : anchor.y - height / 2;
    card.style.left = Math.max(12, Math.min(left, maxLeft)) + 'px';
    card.style.top = Math.max(12, Math.min(top, maxTop)) + 'px';
  };
}

function TownTooltip({ post, anchor }: { post?: TownPostSummary; anchor?: SceneAnchor }) {
  if (!post || !anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return null;
  return <div className="town-tooltip town-post-preview" ref={previewPosition(anchor, true)}>
    <div className="tooltip-meta"><span>{post.category}</span><span>{post.readingTime} 分钟</span></div>
    <strong>{post.title}</strong>
    <p>{post.description}</p>
    {post.tags.length > 0 && <div className="tooltip-tags">{post.tags.slice(0, 3).map((tag) => <span key={tag}>#{tag}</span>)}</div>}
  </div>;
}

function RecentPosts({ posts, hasFilter, onOpen, onPrefetch, onClear }: { posts: TownPostSummary[]; hasFilter: boolean; onOpen: (id: string) => void; onPrefetch: (id: string) => void; onClear: () => void }) { return <section className="recent-posts"><header><div><span className="section-eyebrow">RECENT NOTES</span><h2>{hasFilter ? '当前筛选下的最近笔记' : '最近更新文章'}</h2></div><span className="recent-count">{String(posts.length).padStart(2, '0')} / notes</span></header>{posts.length ? <div className="recent-grid">{posts.map((post) => <a key={post.id} className="recent-card" href={`/posts/${encodeURIComponent(post.id)}/`} onPointerEnter={() => onPrefetch(post.id)} onFocus={() => onPrefetch(post.id)} onClick={(event) => handleInternalClick(event, () => onOpen(post.id))}><span className="card-top"><span>{post.category}</span><span>{formatDate(post.date)}</span></span><strong>{post.title}</strong><p>{post.description}</p><span className="card-bottom">{post.tags[0] ? <><span>#{post.tags[0]}</span><i /></> : null}<span>{post.wordCount.toLocaleString()} 字</span><i /><span>约 {post.readingTime} 分钟</span>{icon('arrow')}</span></a>)}</div> : <EmptyView title="这条路暂时没有笔记" copy="换一个筛选条件，或者回到地图看看别的房子。" action="清除筛选" onAction={onClear} />}</section>; }

const ArticleSectionContent = memo(function ArticleSectionContent({ html }: { html: string }) {
  return <div className="article-section-content" dangerouslySetInnerHTML={{ __html: html }} />;
});

type ArticleHeading = NonNullable<ArticleSection['heading']>;

function ArticleView({ readerCount, post, sections, layout, seriesPosts, scrollRoot, onOpen, onPrefetch, navigation, colorMode }: { readerCount?: number; colorMode: ColorMode; navigation: TownNavigation; post: TownPostSummary; sections: ArticleSection[]; layout?: TownLayout; seriesPosts: TownPostSummary[]; scrollRoot: React.RefObject<HTMLElement | null>; onOpen: (id: string) => void; onPrefetch: (id: string) => void }) {
  const headings = useMemo(() => sections.flatMap((section) => section.heading ? [section.heading] : []), [sections]);
  const townMap = useMemo(() => (layout ? createTownMapModel(layout, post.id) : undefined), [layout, post.id]);
  const seriesIndex = seriesPosts.findIndex((item) => item.id === post.id);
  const previousSeriesPost = seriesIndex > 0 ? seriesPosts[seriesIndex - 1] : undefined;
  const nextSeriesPost = seriesIndex >= 0 && seriesIndex < seriesPosts.length - 1 ? seriesPosts[seriesIndex + 1] : undefined;
  const headingKey = useMemo(() => headings.map((heading) => heading.id).join('|'), [headings]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [activeHeadingId, setActiveHeadingId] = useState<string | undefined>(headings[0]?.id);
  const [readingProgress, setReadingProgress] = useState(0);
  const collapsedEmbeds = useRef(new Set<string>());
  const previousPostId = useRef<string | undefined>(undefined);
  useIsomorphicLayoutEffect(() => {
    const changedPost = previousPostId.current !== post.id;
    previousPostId.current = post.id;
    if (navigation.restore || changedPost) {
      setCollapsed(Object.fromEntries((navigation.restore?.collapsed ?? []).map((id) => [id, true])));
      collapsedEmbeds.current = new Set(navigation.restore?.embeds ?? []);
    } else if (navigation.hash) setCollapsed({});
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
      try { target = navigation.hash ? document.getElementById(decodeURIComponent(navigation.hash.slice(1))) : null; } catch { /* Malformed fragments fall back to the article start. */ }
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
    return () => { window.cancelAnimationFrame(frame); clearArrival?.(); };
  }, [navigation, post.id, scrollRoot]);
  useIsomorphicLayoutEffect(() => {
    const article = document.querySelector<HTMLElement>('.article-page');
    if (!article) return;
    article.querySelectorAll<HTMLElement>('[data-embed-key]').forEach((container) => {
      const key = container.dataset.embedKey;
      const collapsed = Boolean(key && collapsedEmbeds.current.has(key));
      container.classList.toggle('is-collapsed', collapsed);
      container.querySelector<HTMLElement>(':scope > .embed-note-summary, :scope > .embed-file-summary')?.setAttribute('aria-expanded', String(!collapsed));
    });
  });
  useEffect(() => {
    const root = scrollRoot.current;
    const article = document.querySelector<HTMLElement>('.article-page');
    if (!root || !article) return;
    let restoreFrame: number | undefined;
    const getSummary = (event: Event) => {
      const target = event.target as Element | null;
      return target?.closest<HTMLElement>('.article-embed-note > .embed-note-summary, .article-file-embed > .embed-file-summary');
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
      const collapsed = container.classList.toggle('is-collapsed');
      const key = container.dataset.embedKey;
      if (key) {
        if (collapsed) collapsedEmbeds.current.add(key);
        else collapsedEmbeds.current.delete(key);
      }
      summary.setAttribute('aria-expanded', String(!collapsed));
      root.style.overflowAnchor = 'none';
      const restore = () => {
        const currentSummaryTop = summary.getBoundingClientRect().top;
        const anchorDelta = currentSummaryTop - summaryTop;
        root.scrollTop = Math.max(0, root.scrollTop + anchorDelta);
        // Keep the original position when the new document height allows it;
        // otherwise the browser's maximum is the only valid scroll position.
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
      const target = event.target as Element | null;
      const videoTrigger = target?.closest<HTMLButtonElement>('.article-video-trigger');
      if (videoTrigger) {
        const embed = videoTrigger.closest<HTMLElement>('.article-video-embed[data-video-provider="bilibili"][data-bvid]');
        if (embed && embed.dataset.videoLoaded !== 'true') {
          const bvid = (embed.dataset.bvid ?? '').trim();
          if (BVID_RE.test(bvid)) {
            event.preventDefault();
            const title = embed.dataset.videoTitle || `哔哩哔哩视频 ${bvid}`;
            const frame = document.createElement('div');
            frame.className = 'article-video-frame';
            const iframe = document.createElement('iframe');
            iframe.src = `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&high_quality=1&danmaku=0`;
            iframe.title = title;
            iframe.allow = 'autoplay; fullscreen; picture-in-picture';
            iframe.allowFullscreen = true;
            iframe.loading = 'lazy';
            iframe.referrerPolicy = 'no-referrer';
            frame.append(iframe);
            embed.dataset.videoLoaded = 'true';
            videoTrigger.replaceWith(frame);
          }
        }
        return;
      }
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
  useEffect(() => {
    const root = scrollRoot.current;
    if (!root) return;
    let frame: number | undefined;
    const updateReadingState = () => {
      frame = undefined;
      const body = root.querySelector('.article-body');
      const rootTop = root.getBoundingClientRect().top;
      // Comments and series links are outside the article's reading range.
      const readingEnd = Math.max(0, body ? root.scrollTop + body.getBoundingClientRect().bottom - rootTop - root.clientHeight : root.scrollHeight - root.clientHeight);
      const progress = readingEnd === 0 ? Number(root.scrollTop > 0) : Math.min(1, Math.max(0, root.scrollTop / readingEnd));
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
      setActiveHeadingId((current) => current === next ? current : next);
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
        while (collapsedLevels.length && collapsedLevels[collapsedLevels.length - 1] >= level) collapsedLevels.pop();
      }
      const hidden = collapsedLevels.length > 0;
      if (section.heading && collapsed[section.heading.id]) collapsedLevels.push(section.heading.level);
      return hidden;
    });
  }, [collapsed, sections]);

  // Keep the comment anchor available during lazy loading for sign-in return links.
  return <section className="article-page"><div className="article-layout"><article><span className="section-eyebrow">FIELD NOTE · {formatDate(post.date).toUpperCase()}</span><h1>{post.title}</h1><p className="article-dek">{post.description}</p><div className="article-meta"><span>{post.category}</span><span>·</span><span>{post.readingTime} 分钟阅读</span><span>·</span><span>{post.wordCount} 字</span>{post.series && <><span>·</span><span>{post.series} / {(post.seriesIndex ?? 0) + 1}</span></>}{readerCount !== undefined && <><span>·</span><span className="article-readers">{readerCount.toLocaleString()} 人看过</span></>}</div>{seriesPosts.length > 1 && <SeriesDrawer posts={seriesPosts} selectedPostId={post.id} onOpenArticle={onOpen} />}{post.cover && <figure className="article-cover"><img src={post.cover} alt={post.coverAlt ?? post.title} /></figure>}<div className="article-body">{sections.map((section, index) => {
    const ancestorHidden = hiddenSections[index];
    const ownCollapsed = section.heading ? Boolean(collapsed[section.heading.id]) : false;
    const Heading = section.heading ? ARTICLE_HEADING_TAGS[Math.min(section.heading.level, 6)] : undefined;
    return <section className={`article-section ${ancestorHidden ? 'is-hidden' : ''}`} key={section.heading?.id ?? `preamble-${index}`}>{section.heading && Heading && <div className={`article-heading-row level-${section.heading.level}`}><Heading id={section.heading.id} {...(section.heading.html ? { dangerouslySetInnerHTML: { __html: section.heading.html } } : { children: section.heading.text })} /><span className="heading-level-marker" aria-hidden="true">{'#'.repeat(section.heading.level)}</span><button className="heading-toggle" aria-label={ownCollapsed ? `展开 ${section.heading.text}` : `收起 ${section.heading.text}`} aria-expanded={!ownCollapsed} onClick={() => setCollapsed((state) => ({ ...state, [section.heading!.id]: !state[section.heading!.id] }))} /></div>}{!ancestorHidden && !ownCollapsed && section.html && <ArticleSectionContent html={section.html} />}</section>;
  })}</div>
    <ArticleShare key={`share-${post.id}`} post={post} sections={sections} />
    {(previousSeriesPost || nextSeriesPost) && (
      <nav className="series-neighbor-grid" aria-label={`继续阅读 · ${post.series}`}>
        {[previousSeriesPost, nextSeriesPost].map((item, index) => item && (
          <a key={item.id} rel={index === 0 ? 'prev' : 'next'} href={`/posts/${encodeURIComponent(item.id)}/`}
            onPointerEnter={() => onPrefetch(item.id)} onFocus={() => onPrefetch(item.id)}
            onClick={(event) => handleInternalClick(event, () => onOpen(item.id))}>
            <small>{index === 0 ? <>{icon('back')}上一篇</> : <>下一篇{icon('arrow')}</>}</small>
            <strong>{item.title}</strong>
          </a>
        ))}
      </nav>
    )}
    {commentConfig.enabled && <Suspense fallback={<section id="article-comments" className="article-comments" aria-label="正在加载评论" />}><ArticleComments key={post.id} postId={post.id} title={post.title} colorMode={colorMode} scrollRoot={scrollRoot} /></Suspense>}</article><aside className="article-aside">{townMap && <><span className="aside-eyebrow">ON THE MAP</span><MiniTownMap post={post} map={townMap} /></>}{headings.length > 0 && <ArticleContents headings={headings} activeHeadingId={activeHeadingId} readingProgress={readingProgress} />}</aside></div></section>;
}

function ArticleShare({ post, sections }: { post: TownPostSummary; sections: ArticleSection[] }) {
  const [imageState, setImageState] = useState<'idle' | 'saving' | 'error'>('idle');
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  const id = encodeURIComponent(post.id);
  const url = new URL(`/posts/${id}/`, siteConfig.siteUrl).href;
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = window.setTimeout(() => setStatus('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function saveImage() {
    setImageState('saving');
    try {
      const { articleImage } = await import('../lib/article-image');
      const blob = await articleImage(post, sections, url);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${post.id}-article.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setImageState('idle');
    } catch (error) {
      console.error('Article image export failed', error);
      setImageState('error');
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  }

  return <section className="article-share" aria-label="分享这篇文章">
    <button type="button" onClick={copyLink}>
      {icon('link')}<span aria-live="polite">{status === 'copied' ? '已复制链接' : '复制链接'}</span>
    </button>
    <button type="button" disabled={imageState === 'saving'} onClick={saveImage}>
      {icon('download')}<span aria-live="polite">{imageState === 'saving' ? '正在生成长图…' : '保存文章长图'}</span>
    </button>
    {imageState === 'error' && <span role="alert">长图生成失败，请检查正文图片是否可加载后重试。</span>}
    {status === 'manual' && <label>请手动复制链接<input readOnly value={url} onFocus={event => event.currentTarget.select()} /></label>}
  </section>;
}

function SeriesDrawer({ posts, selectedPostId, onOpenArticle }: { posts: TownPostSummary[]; selectedPostId: string; onOpenArticle: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return <div className={`series-drawer ${open ? 'is-open' : ''}`}>
    <button className="series-drawer-toggle" type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      <span><small>文章系列</small><strong>此篇文章属于「{posts[0]?.series}」</strong></span><span className="series-drawer-count">{posts.length} 篇 {icon('chevron')}</span>
    </button>
    <div className="series-drawer-list"><div>{posts.map((item, index) => <a key={item.id} href={`/posts/${encodeURIComponent(item.id)}/`} className={item.id === selectedPostId ? 'is-current' : ''} onClick={(event) => handleInternalClick(event, () => onOpenArticle(item.id))}><b>{String(index + 1).padStart(2, '0')}</b><span>{item.title}</span>{item.id === selectedPostId && <em>正在阅读</em>}</a>)}</div></div>
  </div>;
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

  return <div className={`article-contents-block ${mobileOpen ? 'is-mobile-open' : ''}`}>
    <div id={contentsId} className="article-contents-shell">
      <nav ref={viewportRef} className="article-contents-viewport" aria-label="文章目录">
        <div className="article-contents-list">{headings.map((heading) => <button ref={(element) => { if (element) buttonRefs.current.set(heading.id, element); else buttonRefs.current.delete(heading.id); }} key={heading.id} aria-current={heading.id === activeHeadingId ? 'location' : undefined} className={`toc-level-${heading.level} ${heading.id === activeHeadingId ? 'is-active' : ''}`} onClick={() => jumpTo(heading.id)}><span className="toc-node" aria-hidden="true" /><span className="toc-label">{heading.text}</span></button>)}</div>
      </nav>
    </div>
    <button type="button" className="reading-progress" aria-label={`${mobileOpen ? '关闭' : '打开'}文章目录，阅读进度 ${readingProgress}%`} aria-expanded={mobileOpen} aria-controls={contentsId} onClick={toggleMobileContents}>
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle className="reading-progress-track" cx="24" cy="24" r="19" /><circle className="reading-progress-value" cx="24" cy="24" r="19" pathLength="100" style={{ strokeDashoffset: 100 - readingProgress }} /></svg>
      <span className="reading-progress-directory-icon" aria-hidden="true">{icon('toc')}</span>
      <span><strong>{readingProgress}</strong><small>%</small></span>
      <em>阅读进度</em>
    </button>
  </div>;
}


function MiniTownMap({ post, map }: { post: TownPostSummary; map: TownMapModel }) {
  const path = (points: { x: number; z: number }[]) => points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.z}`).join(' ');
  const polygonFor = (building: typeof map.buildings[number]) => building.points?.map((point) => `${point.x},${point.z}`).join(' ') ?? '';
  return <div className="article-location" aria-label={`文章建筑在小镇中的位置：${post.title}`}>
    <div className="article-location-header"><span>ARTICLE LOCATION</span><span>{post.series ? `FLOOR ${String((post.seriesIndex ?? 0) + 1).padStart(2, '0')}` : 'PLOT 01'}</span></div>
    <div className="article-location-map">
      <svg className="pixel-town-map" viewBox={`${map.bounds.minX} ${map.bounds.minZ} ${map.bounds.maxX - map.bounds.minX} ${map.bounds.maxZ - map.bounds.minZ}`} preserveAspectRatio="none" shapeRendering="crispEdges" role="img" aria-hidden="true">
        <rect className="mini-map-ground" x={map.bounds.minX} y={map.bounds.minZ} width={map.bounds.maxX - map.bounds.minX} height={map.bounds.maxZ - map.bounds.minZ} />
        <path className="mini-map-water" d={path(map.river.points)} style={{ strokeWidth: map.river.width }} />
        {map.roads.map((road, index) => <path className="mini-map-road" d={path(road.points)} style={{ strokeWidth: road.width }} key={`road-${index}`} />)}
        <path className="mini-map-road mini-map-center-ring" d={path(map.centerRing.points)} style={{ strokeWidth: map.centerRing.width }} />
        {map.centerConnectors.map((connector, index) => <path className="mini-map-road mini-map-center-connector" d={path(connector.points)} style={{ strokeWidth: connector.width }} key={`connector-${index}`} />)}
        {map.buildings.map((building) => <polygon className={`mini-map-building ${building === map.selected ? 'is-selected' : ''}`} key={building.id} points={polygonFor(building)} />)}
        {map.selected && <><circle className="mini-map-marker-halo" cx={map.selected.x} cy={map.selected.z} r="4.3" /><circle className="mini-map-marker" cx={map.selected.x} cy={map.selected.z} r="1.8" /></>}
      </svg>
    </div>
    <div className="article-location-caption"><span className="article-location-pin" aria-hidden="true" /><span><small>文章建筑</small><strong>{post.title}</strong></span></div>
  </div>;
}

function EmptyView({ title, copy, action, onAction }: { title: string; copy: string; action: string; onAction: () => void }) { return <div className="empty-view"><h2>{title}</h2><p>{copy}</p><button onClick={onAction}>{action} {icon('arrow')}</button></div>; }

function ArticleLoading({ post, error, onRetry }: { post: TownPostSummary; error: boolean; onRetry: () => void }) {
  return <div className="empty-view" role="status" aria-live="polite">
    <h2>{error ? '文章暂时无法载入' : `正在打开「${post.title}」`}</h2>
    <p>{error ? '正文请求失败，请检查网络后重试。' : '正在载入正文…'}</p>
    {error && <button onClick={onRetry}>重新载入 {icon('arrow')}</button>}
  </div>;
}
