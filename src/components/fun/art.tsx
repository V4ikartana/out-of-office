/**
 * Original illustrations for the brand voice (D-053): drawn here as SVG in the concept-board palette,
 * so they're crisp, tiny and need no image hosting. Decorative only (aria-hidden): every screen still
 * says everything in words. No film or TV imagery, no people (BR-UX-02, D-040).
 */
type ArtProps = { className?: string };

const GOLD = "var(--gold)";

/** Home hero: a reading lamp over a lime couch with a bucket of popcorn and a plant. */
export function CouchScene({ className = "" }: ArtProps) {
  return (
    <svg viewBox="0 0 180 120" aria-hidden="true" className={className}>
      <defs>
        <radialGradient id="cs-floor" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#c6ff00" stopOpacity="0.3" />
          <stop offset="1" stopColor="#c6ff00" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="cs-beam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe9a8" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ffe9a8" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="cs-back" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b5e24a" />
          <stop offset="1" stopColor="#6f9420" />
        </linearGradient>
        <linearGradient id="cs-seat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9cc838" />
          <stop offset="1" stopColor="#58761a" />
        </linearGradient>
      </defs>
      <ellipse cx="108" cy="110" rx="78" ry="9" fill="url(#cs-floor)" />
      {/* lamp */}
      <path className="flicker" d="M66 24 L112 100 L52 100 Z" fill="url(#cs-beam)" />
      <path d="M58 107 V34 Q58 16 74 14" stroke="#3a3f46" strokeWidth="3" fill="none" strokeLinecap="round" />
      <ellipse cx="58" cy="108" rx="10" ry="2.6" fill="#2a2f35" />
      <path d="M64 8 h22 l6 14 h-34 z" fill="#2f343b" />
      <ellipse className="flicker" cx="75" cy="22" rx="16" ry="2.6" fill="#ffe9a8" />
      {/* plant */}
      <path d="M24 92 Q18 70 30 62 Q30 78 28 92" fill="#5d8a2a" />
      <path d="M30 92 Q34 66 48 64 Q40 78 34 92" fill="#7bb032" />
      <path d="M27 92 Q22 80 12 78 Q18 88 25 93" fill="#4c7522" />
      <path d="M20 92 h18 l-3 16 h-12 z" fill="#3a3f46" />
      {/* couch */}
      <rect x="80" y="54" width="88" height="34" rx="13" fill="url(#cs-back)" />
      <path d="M124 58 v26" stroke="#5f8219" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
      <rect x="74" y="78" width="100" height="20" rx="9" fill="url(#cs-seat)" />
      <rect x="68" y="66" width="18" height="34" rx="9" fill="#86b02c" />
      <rect x="162" y="66" width="18" height="34" rx="9" fill="#86b02c" />
      <path d="M80 100 v7 M168 100 v7" stroke="#2a2f35" strokeWidth="4" strokeLinecap="round" />
      {/* popcorn */}
      <path d="M134 60 h22 l-3 22 h-16 z" fill="#f4f1e8" />
      <path d="M139 60 l1.2 22 M146 60 v22 M152 60 l-1.2 22" stroke="#e2483d" strokeWidth="3" />
      <g fill={GOLD}>
        <circle cx="137" cy="58" r="4" />
        <circle cx="144" cy="55" r="4.5" />
        <circle cx="151" cy="57" r="4" />
        <circle cx="140" cy="53" r="3.5" />
        <circle cx="148" cy="51" r="3.5" />
      </g>
      <circle className="hop" cx="158" cy="50" r="3" fill={GOLD} />
    </svg>
  );
}

/** The Unpaid Intern: an original little robot with a lime visor. Blinks, bobs, means well. */
/** Hand-drawn thumbs-up doodle for "all clear" moments. */
/** Laptop sticker for the Cost Centre: a SQL joke about expenses working from home. */
/** A striped popcorn bucket for Mandatory Downtime. */
