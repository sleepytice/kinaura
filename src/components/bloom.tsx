/** Kinaura "Bloom" mark: three overlapping circles (patient, physio, AI). */
export function Bloom({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden>
      <g transform="rotate(15 20 20)">
        <circle cx="20" cy="13" r="10" fill="#F08A6C" fillOpacity="0.9" />
        <circle cx="13.5" cy="24" r="10" fill="#F7C35A" fillOpacity="0.9" />
        <circle cx="26.5" cy="24" r="10" fill="#6FB89E" fillOpacity="0.9" />
      </g>
    </svg>
  );
}

export function Wordmark({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 font-medium tracking-tight ${dark ? "text-white" : "text-ink"}`}>
      <Bloom size={22} />
      <span className="text-lg">kinaura</span>
    </span>
  );
}
