import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export interface LightboxImage {
  src: string;
  alt?: string;
}

type Props = {
  image: LightboxImage | null;
  onClose: () => void;
};

export default function ImageLightbox({ image, onClose }: Props) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!image) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        const close = closeButtonRef.current;
        const open = close?.parentElement?.querySelector('a');
        event.preventDefault();
        (document.activeElement === close ? open : close)?.focus();
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [image, onClose]);

  if (!image || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="image-lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={image.alt ? `图片预览：${image.alt}` : '图片预览'}
      onClick={onClose}
    >
      <div className="image-lightbox-stage" onClick={(event) => event.stopPropagation()}>
        <div className="image-lightbox-toolbar">
          <a
            className="image-lightbox-open"
            href={image.src}
            target="_blank"
            rel="noreferrer noopener"
          >
            查看原图
            <svg aria-hidden="true" viewBox="0 0 24 24" className="icon">
              <path d="M14 5h5v5M19 5l-8 8M17 13v5H5V6h5" />
            </svg>
          </a>
          <button
            ref={closeButtonRef}
            type="button"
            className="image-lightbox-close"
            aria-label="关闭图片预览"
            onClick={onClose}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="icon">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <figure className="image-lightbox-figure">
          <img src={image.src} alt={image.alt ?? ''} decoding="async" />
          {image.alt && <figcaption className="image-lightbox-caption">{image.alt}</figcaption>}
        </figure>
      </div>
    </div>,
    document.body,
  );
}
