import { memo, useState } from 'react';

// The local catalogue publishes paired 240px and 600px WebPs. Do not rewrite
// other providers, and fall back to the original if an import lacks a thumbnail.
export const MenuImage = memo(function MenuImage({ src, alt, className, wide, priority, hideOnError }: {
  src: string; alt: string; className?: string; wide?: boolean; priority?: boolean; hideOnError?: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  const thumbnail = src.replace(/^\/img\/l\/([ds]\/[^/?#]+\.webp)(?=[?#]|$)/, '/img/$1');
  const useSmall = thumbnail !== src && failed !== thumbnail && failed !== src;
  if (failed === src && hideOnError) return null;
  const image = <img className={className} alt={alt} loading={priority ? 'eager' : 'lazy'} decoding="async"
    src={failed === src ? '/food/fallback.svg' : useSmall ? thumbnail : src}
    onError={event => {
      const current = event.currentTarget.currentSrc;
      const missingThumbnail = useSmall && (!current || current === new URL(thumbnail, document.baseURI).href);
      setFailed(missingThumbnail ? thumbnail : src);
    }} />;
  return wide && useSmall ? <picture>
    <source media="(min-width: 721px)" srcSet={src} />{image}
  </picture> : image;
});
