import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';

interface EditorialImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  aspectClass?: string;
  fallbackLabel?: string;
}

export function EditorialImage({
  src,
  alt,
  className = '',
  aspectClass = 'aspect-[16/9]',
  fallbackLabel,
}: EditorialImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`relative flex flex-col items-center justify-center bg-[#EDE7D9] dark:bg-[#1E2722] text-[#65765D] dark:text-[#AFA38A] overflow-hidden ${aspectClass} ${className}`}
        role="img"
        aria-label={alt || fallbackLabel || 'Ilustração editorial'}
      >
        <BookOpen className="w-8 h-8 opacity-60 stroke-[1.35]" />
        {fallbackLabel && (
          <span className="mt-2 font-display text-sm tracking-wide text-[#293D31]/80 dark:text-[#EDE8DC]/80 px-4 text-center">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#EDE7D9] dark:bg-[#1E2722] ${aspectClass} ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}
