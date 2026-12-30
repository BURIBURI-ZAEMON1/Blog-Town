import { readdirSync } from 'node:fs';
import { basename, extname, posix, resolve } from 'node:path';
import { escapeHtml } from './markdown-rich';
import { parseMarkdownSource, findContentTarget, type MarkdownSource } from './markdown-source';

export interface EmbedDocument {
  key: string;
  title: string;
  markdown: string;
  href: string;
  assetDirectory?: string;
}
export type EmbedResource =
  | { kind: 'file'; url: string; name: string; extension: string }
  | { kind: 'video'; provider: 'bilibili'; bvid: string }
  | { kind: 'document'; document: EmbedDocument; target?: { kind: 'heading' | 'block'; id: string; label: string; fragment: string } }
  | { kind: 'missing'; message: string };
export interface MarkdownResources {
  resolveEmbed: (reference: string, documentKey?: string) => EmbedResource;
}

// Index only public assets and explicitly supplied published articles. Vault
// paths, symlinks, draft posts, and files outside public are never read.
export function createMarkdownResources(publicDirectory: string, documents: EmbedDocument[] = []): MarkdownResources {
  const files = new Set<string>();
  const scan = (directory: string, prefix = '') => {
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      if (item.name.startsWith('.')) continue;
      const relative = posix.join(prefix, item.name);
      if (item.isDirectory()) scan(resolve(directory, item.name), relative);
      else if (item.isFile()) files.add(relative);
    }
  };
  scan(publicDirectory);
  const documentByKey = new Map(documents.map((document) => [document.key, document]));
  const sources = new Map<string, MarkdownSource>();
  const documentResource = (document: EmbedDocument, suffix: string): EmbedResource => {
    if (!suffix) return { kind: 'document', document };
    if (!suffix.startsWith('#') || suffix.length === 1) return missing(`无效的内容引用：${document.title}${suffix}`);
    let source = sources.get(document.key);
    if (!source) { source = parseMarkdownSource(document.markdown); sources.set(document.key, source); }
    let fragment: string;
    try { fragment = decodeURIComponent(suffix.slice(1)); } catch { return missing(`内容引用编码有误：${suffix}`); }
    const target = findContentTarget(source, fragment);
    return target ? { kind: 'document', document, target: { kind: target.kind, id: target.id, label: target.label, fragment } }
      : missing(`找不到标题或块，或块标识重复：${document.title}${suffix}`);
  };
  const missing = (message: string): EmbedResource => ({ kind: 'missing', message });
  const file = (path: string, suffix = ''): EmbedResource => ({
    kind: 'file', url: `/${path.split('/').map(encodeURIComponent).join('/')}${suffix}`,
    name: basename(path), extension: extname(path).slice(1).toLowerCase(),
  });
  return {
    resolveEmbed(reference, documentKey) {
      const trimmedReference = reference.trim();
      const bilibiliMatch = /^bilibili:(.+)$/i.exec(trimmedReference);
      if (bilibiliMatch) {
        const bvid = bilibiliMatch[1].trim();
        if (!/^BV[0-9A-Za-z]{10,}$/.test(bvid)) {
          return missing(`无效的哔哩哔哩视频编号：${reference}`);
        }
        return { kind: 'video', provider: 'bilibili', bvid };
      }
      let decoded: string;
      try { decoded = decodeURI(trimmedReference).replaceAll('\\', '/'); }
      catch { return missing(`文件路径编码有误：${reference}`); }
      if (/^https?:\/\//i.test(decoded)) {
        try {
          const url = new URL(reference.trim());
          return { kind: 'file', url: url.href, name: basename(decodeURI(url.pathname)), extension: extname(url.pathname).slice(1).toLowerCase() };
        } catch { return missing(`文件地址有误：${reference}`); }
      }
      if (!decoded || /[\u0000-\u001f\u007f]/.test(decoded) || /^[a-z][\w+.-]*:/i.test(decoded) || decoded.startsWith('//')) {
        return missing(`不支持的文件地址：${reference}`);
      }
      const fragmentAt = decoded.search(/[?#]/);
      const path = (fragmentAt < 0 ? decoded : decoded.slice(0, fragmentAt)).replace(/^\/(?:public\/)?|^public\//, '').replace(/^\.\//, '');
      const suffix = fragmentAt < 0 ? '' : decoded.slice(fragmentAt);
      const rawFragmentAt = reference.trim().search(/[?#]/);
      const documentSuffix = rawFragmentAt < 0 ? suffix : reference.trim().slice(rawFragmentAt);
      const owner = documentKey ? documentByKey.get(documentKey) : undefined;
      if (!path && suffix.startsWith('#') && owner) return documentResource(owner, documentSuffix);
      if (!path || path.split('/').includes('..')) return missing(`不支持的文件路径：${reference}`);
      const isRoot = decoded.startsWith('/') || decoded.startsWith('public/');
      if (!isRoot && owner?.assetDirectory) {
        const relative = posix.join(owner.assetDirectory.replace(/^\//, ''), path);
        if (files.has(relative)) return file(relative, suffix);
      }
      if (files.has(path)) return file(path, suffix);

      // Content references resolve only to explicitly published articles.
      // Exact content paths win; short names/titles must be unambiguous.
      const noteName = path.replace(/\.md$/i, '');
      if (!isRoot && (!extname(path) || /\.md$/i.test(path))) {
        const relativeKey = owner ? posix.join(posix.dirname(owner.key), noteName) : noteName;
        const exact = documentByKey.get(relativeKey) ?? documentByKey.get(noteName);
        const matches = exact ? [exact] : documents.filter((document) => basename(document.key) === noteName || document.title === noteName);
        if (matches.length > 1) return missing(`文章名称不唯一，请填写完整路径：${reference}`);
        if (matches.length === 1) {
          return documentResource(matches[0], documentSuffix);
        }
      }
      if (!isRoot) {
        const matches = [...files].filter((candidate) => candidate.endsWith(`/${path}`));
        if (matches.length === 1) return file(matches[0], suffix);
        if (matches.length > 1) return missing(`文件名称不唯一，请填写完整路径：${reference}`);
      }
      return missing(`找不到文件或已发布文章：${reference}`);
    },
  };
}

export function renderFileEmbed(resource: Extract<EmbedResource, { kind: 'file' }>, label: string, inline: boolean, embedKey = '') {
  const url = escapeHtml(resource.url);
  const dimensions = /^(\d{1,4})(?:x(\d{1,4}))?$/.exec(label);
  const width = dimensions && Number(dimensions[1]) > 0 ? Number(dimensions[1]) : undefined;
  const height = dimensions?.[2] && Number(dimensions[2]) > 0 ? Number(dimensions[2]) : undefined;
  const name = escapeHtml(dimensions ? resource.name : label || resource.name);
  const attrs = `${width ? ` width="${width}"` : ''}${height ? ` height="${height}"` : ''}`;
  const wrap = (content: string) => inline ? content : `<div class="article-embed article-file-embed"${embedKey ? ` data-embed-key="${escapeHtml(embedKey)}"` : ''} role="group"><div class="embed-file-summary" role="button" tabindex="0" aria-expanded="true">${name}<span class="embed-note-toggle" aria-hidden="true"></span></div><div class="article-embed-body">${content}</div></div>`;
  if (/^(png|jpe?g|gif|webp|avif|svg|bmp)$/.test(resource.extension)) {
    const image = `<img class="article-embed-image" src="${url}" alt="${name}"${attrs} loading="lazy" decoding="async" />`;
    return inline ? image : wrap(`<figure>${image}</figure>`);
  }
  if (/^(mp3|wav|ogg|m4a|aac|flac|opus)$/.test(resource.extension)) {
    return wrap(`<audio class="article-embed-audio" controls preload="metadata" src="${url}" aria-label="${name}"><a href="${url}">收听 ${name}</a></audio>`);
  }
  if (/^(mp4|webm|mov|m4v|ogv)$/.test(resource.extension)) {
    return wrap(`<video class="article-embed-video" controls preload="metadata" playsinline src="${url}" aria-label="${name}"${attrs}><a href="${url}">观看 ${name}</a></video>`);
  }
  const link = `<a class="article-embed-file" href="${url}" target="_blank" rel="noreferrer noopener">${name}<span class="external-link-icon" aria-hidden="true"></span></a>`;
  if (resource.extension === 'pdf' && !inline) {
    return wrap(`<object class="article-embed-pdf" data="${url}" type="application/pdf" aria-label="${name}">${link}</object><figcaption>${link}</figcaption>`);
  }
  return inline ? link : wrap(link);
}

export function renderVideoEmbed(
  resource: Extract<EmbedResource, { kind: 'video' }>,
  label: string,
  poster?: string,
) {
  const bvid = escapeHtml(resource.bvid);
  const title = escapeHtml(label || `哔哩哔哩视频 ${resource.bvid}`);
  const originHref = `https://www.bilibili.com/video/${encodeURIComponent(resource.bvid)}`;
  const safePoster = poster && (/^https?:\/\//i.test(poster) || poster.startsWith('/')) ? escapeHtml(poster) : undefined;
  const posterHtml = safePoster
    ? `<img class="article-video-poster" src="${safePoster}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
    : '';
  return `<div class="article-embed article-video-embed${safePoster ? ' has-poster' : ''}" data-video-provider="bilibili" data-bvid="${bvid}" data-video-title="${title}"><button type="button" class="article-video-trigger" aria-label="播放哔哩哔哩视频：${title}">${posterHtml}<span class="article-video-scrim" aria-hidden="true"></span><span class="article-video-play" aria-hidden="true"><svg viewBox="0 0 24 24" class="icon"><path d="M8 6.5v11l9.5-5.5L8 6.5Z" fill="currentColor" stroke="none" /></svg></span><span class="article-video-cta">点击加载播放</span></button><div class="article-video-bar"><span class="article-video-badge">BILIBILI</span><strong class="article-video-title">${title}</strong><a class="article-video-origin" href="${originHref}" target="_blank" rel="noreferrer noopener">去 B站原站观看 ↗</a></div></div>`;
}

type BilibiliVideoMeta = { title?: string; poster?: string };
const bilibiliMetaCache = new Map<string, Promise<BilibiliVideoMeta | undefined>>();

export function resolveBilibiliMeta(bvid: string): Promise<BilibiliVideoMeta | undefined> {
  const cached = bilibiliMetaCache.get(bvid);
  if (cached) return cached;
  const task = (async (): Promise<BilibiliVideoMeta | undefined> => {
    try {
      const response = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, {
        headers: {
          'user-agent': 'Mozilla/5.0 (compatible; BlogTown/1.0)',
          referer: 'https://www.bilibili.com/',
        },
        signal: AbortSignal.timeout(2500),
      });
      if (!response.ok) return undefined;
      const payload = (await response.json()) as { code?: number; data?: { title?: string; pic?: string } };
      if (payload.code !== 0 || !payload.data) return undefined;
      const rawPic = typeof payload.data.pic === 'string' ? payload.data.pic.trim() : '';
      const poster = rawPic ? rawPic.replace(/^http:\/\//i, 'https://') : undefined;
      const title = typeof payload.data.title === 'string' && payload.data.title.trim() ? payload.data.title.trim() : undefined;
      return poster || title ? { title, poster } : undefined;
    } catch {
      return undefined;
    }
  })();
  bilibiliMetaCache.set(bvid, task);
  return task;
}
