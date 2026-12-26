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
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node || !image) return;
    node.showModal();
    return () => node.close();
  }, [image]);

  if (!image || typeof document === 'undefined') return null;

  return createPortal(
    <dialog ref={dialog} onCancel={onClose}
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
            autoFocus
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
    </dialog>,
    document.body,
  );
}
