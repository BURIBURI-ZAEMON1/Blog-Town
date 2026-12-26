import { useEffect, useRef, useState, type RefObject } from 'react';
import { SEASON_PROFILES } from '../data/town-seasons';
import type { ChatterBubbleItem, TownSceneProps } from '../scene/brick-town/types';
import type { mountBrickTown } from '../scene/brick-town/runtime';
import TownPostNotices from './TownPostNotices';
import TownChatterBubbles from './TownChatterBubbles';
import type { PostNoticeFrame } from '../data/town-post-notices';
export type { TownPost, TownPostSummary, TownPostContent, SceneAnchor } from '../scene/brick-town/types';
export type TownSceneHandle = Pick<ReturnType<typeof mountBrickTown>, 'getCameraPose' | 'setCameraPose' | 'captureReturnView' | 'focusPost' | 'focusPlace' | 'cancelFocus' | 'setPaused' | 'panToPoint'>;

type TownSceneLifecycleProps = TownSceneProps & {
  active?: boolean;
  sceneRef?: RefObject<TownSceneHandle | null>;
  onLoadingStart?: () => void;
  onFirstFrame?: (loadingMs: number) => void;
  onInitializationError?: () => void;
};

export default function TownScene(props: TownSceneLifecycleProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<ReturnType<typeof mountBrickTown> | undefined>(undefined);
  const latest = useRef(props); latest.current = props;
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  const [noticeFrame, setNoticeFrame] = useState<PostNoticeFrame>();
  const layout = props.layout;
  const active = props.active ?? true;
  const [hasActivated, setHasActivated] = useState(active);
  const [chatterItems, setChatterItems] = useState<ChatterBubbleItem[]>([]);
  useEffect(() => {
    if (active) setHasActivated(true);
  }, [active]);
  useEffect(() => {
    if (!layout || !hasActivated) return;
    let cancelled = false;
    const loadingStartedAt = performance.now();
    const canvas = canvasRef.current; if (!canvas) return;
    setError(false); setReady(false); setNoticeFrame(undefined); setChatterItems([]);
    latest.current.onLoadingStart?.();
    import('../scene/brick-town/runtime').then(({ mountBrickTown }) => {
      if (cancelled) return;
      const runtime = mountBrickTown(canvas, layout, latest.current, () => ({ ...latest.current, onResolveNewPostAnchors: setNoticeFrame, onChatterFrame: setChatterItems }), () => {
        if (cancelled) return;
        const loadingMs = Math.round(performance.now() - loadingStartedAt);
        canvas.dataset.loadingMs = String(loadingMs);
        setReady(true);
        latest.current.onFirstFrame?.(loadingMs);
      });
      runtimeRef.current = runtime;
      if (latest.current.active === false) runtime.setPaused(true);
      if (latest.current.sceneRef) latest.current.sceneRef.current = runtime;
    }).catch((initializationError) => { if (!cancelled) { console.error('Brick town initialization failed', initializationError); setError(true); latest.current.onInitializationError?.(); } });
    return () => { cancelled = true; if (latest.current.sceneRef) latest.current.sceneRef.current = null; runtimeRef.current?.dispose(); runtimeRef.current = undefined; };
  }, [hasActivated, layout, props.posts]);
  useEffect(() => { runtimeRef.current?.setPaused(!active); }, [active, ready]);
  useEffect(() => {
    runtimeRef.current?.update(props);
  }, [
    props.season,
    props.colorMode,
    props.reducedMotion,
    props.target,
    props.matchingPostIds,
    props.newPostIds,
    props.guidePostId,
    props.arcSource,
    props.relatedPostIds,
    props.tourPostIds,
    props.readPostIds,
    props.autoChatterEnabled,
    props.highDefinition,
    props.posts,
    ready,
  ]);
  if (!layout) return null;
  return <div className="town-canvas-host brick-town-host" data-testid="town-canvas">
    <canvas ref={canvasRef} aria-label={`${SEASON_PROFILES[props.season].label}季积木小镇：桌面使用鼠标滚轮缩放，手机双指捏合缩放；点击建筑阅读文章，点击友邻小屋访问网站，点击中心风车查看关于，点击镇志迎客碑查看小镇志；拖动移动地图`} />
    {ready && noticeFrame && <TownPostNotices posts={props.posts} newPostIds={props.newPostIds} frame={noticeFrame} reducedMotion={props.reducedMotion} onOpen={(id) => { latest.current.onTownExplored?.(); latest.current.onSelectTarget({ kind: 'post', id }); }} />}
    {ready && active && !props.reducedMotion && chatterItems.length > 0 && <TownChatterBubbles items={chatterItems} onOpenPost={(id) => { latest.current.onTownExplored?.(); latest.current.onSelectTarget({ kind: 'post', id }); }} />}
    {error && <div className="brick-loading" role="status">当前设备无法绘制小镇，请通过顶部档案入口阅读。</div>}
  </div>;
}
