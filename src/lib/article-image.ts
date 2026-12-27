import type { ArticleSection } from './markdown';
import type { TownPostSummary } from '../scene/brick-town/types';
import { siteConfig } from '../config/site';
import markdown from '../styles/markdown.css?inline';
import imageStyles from '../styles/article-image.css?inline';

async function inlineImage(image: HTMLImageElement) {
  // SVG images cannot load external resources when drawn to a canvas.
  const response = await fetch(image.src, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Image HTTP ${response.status}`);
  const file = await response.blob();
  image.src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  image.loading = 'eager';
  await image.decode();
}

export async function articleImage(post: TownPostSummary, sections: ArticleSection[], url: string) {
  // Use the full sanitized sections. Collapsing a heading unmounts its content in the reader.
  const sheet = document.createElement('div');
  sheet.className = 'article-image';
  sheet.lang = siteConfig.language;
  const style = document.createElement('style');
  style.textContent = markdown + imageStyles;
  const header = document.createElement('header');
  const author = document.createElement('strong');
  author.textContent = siteConfig.profile.name;
  header.append(author, post.date.slice(0, 10), ' · ', post.category);
  const title = document.createElement('h1');
  title.textContent = post.title;
  sheet.append(style, header, title);
  for (const { heading, html } of sections) {
    if (heading) {
      const h = document.createElement('h' + Math.min(6, heading.level + 1));
      if (heading.html) h.innerHTML = heading.html;
      else h.textContent = heading.text;
      sheet.append(h);
    }
    const content = document.createElement('div');
    content.className = 'article-section-content';
    content.innerHTML = html;
    sheet.append(content);
  }
  const footer = document.createElement('footer');
  footer.textContent = `${siteConfig.title} · ${url}`;
  sheet.append(footer);
  sheet.querySelectorAll('details').forEach(detail => { detail.open = true; });
  sheet.querySelectorAll('.is-collapsed').forEach(node => node.classList.remove('is-collapsed'));
  sheet.querySelectorAll('audio, video, object').forEach(node => node.replaceWith(node.textContent || node.getAttribute('aria-label') || '附件'));

  const width = 760;
  const frame = document.createElement('iframe');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:1px;border:0;visibility:hidden`;
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.sandbox.add('allow-same-origin');
  document.body.append(frame);
  try {
    const body = frame.contentDocument!.body;
    body.style.margin = '0';
    body.append(sheet);
    await Promise.all([...sheet.querySelectorAll('img')].map(inlineImage));
    const height = Math.ceil(sheet.getBoundingClientRect().height);
    // Stay within mobile canvas area and dimension limits without cropping the last section.
    const scale = Math.min(2, Math.sqrt(16_000_000 / (width * height)), 30000 / height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(width * scale);
    canvas.height = Math.floor(height * scale);
    const html = new XMLSerializer().serializeToString(sheet);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="${width}" height="${height}">${html}</foreignObject></svg>`;
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await image.decode();
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png');
    });
  } finally {
    frame.remove();
  }
}
