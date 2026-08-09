import { useEffect, useState } from "react";

type MetadataArtworkProps = {
  src?: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
};

export function MetadataArtwork({
  src,
  fallbackSrc,
  alt,
  className = "",
}: MetadataArtworkProps) {
  const [candidate, setCandidate] = useState(src || fallbackSrc || "");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setCandidate(src || fallbackSrc || "");
    setFailed(false);
  }, [src, fallbackSrc]);

  const handleError = () => {
    if (candidate === src && fallbackSrc && fallbackSrc !== src) {
      setCandidate(fallbackSrc);
      return;
    }

    setFailed(true);
  };

  return (
    <span
      className={`grid shrink-0 place-items-center overflow-hidden rounded-[7px] border border-[var(--border)] bg-[var(--surface2)] text-center text-[8px] leading-[1.1] text-[var(--muted)] ${className}`}
    >
      {candidate && !failed ? (
        <img
          className="block h-full w-full object-cover"
          src={candidate}
          alt={alt}
          onError={handleError}
        />
      ) : (
        <span aria-hidden="true">No poster</span>
      )}
    </span>
  );
}
