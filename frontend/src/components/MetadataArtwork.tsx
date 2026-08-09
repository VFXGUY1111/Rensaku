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
    <span className={`metadata-artwork ${className}`}>
      {candidate && !failed ? (
        <img src={candidate} alt={alt} onError={handleError} />
      ) : (
        <span aria-hidden="true">No poster</span>
      )}
    </span>
  );
}
