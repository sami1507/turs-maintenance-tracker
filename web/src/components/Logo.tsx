/** The Turs gear ("turs" is Arabic for cog). Original artwork, drawn in code. */
export function Gear({ className }: { className?: string }) {
  const teeth = Array.from({ length: 8 }, (_, i) => i * 45);
  return (
    <svg className={className} viewBox="0 0 64 64" fill="currentColor" aria-hidden="true">
      <g transform="translate(32 32)">
        {teeth.map((angle) => (
          <rect key={angle} x="-5.5" y="-30" width="11" height="14" rx="1.5" transform={`rotate(${angle})`} />
        ))}
        <path
          fillRule="evenodd"
          d="M0-21a21 21 0 1 0 0 42 21 21 0 0 0 0-42Zm0 13a8 8 0 1 1 0 16 8 8 0 0 1 0-16Z"
        />
      </g>
    </svg>
  );
}

export function Brand({ sub = true }: { sub?: boolean }) {
  return (
    <>
      <Gear className="brand__mark" />
      <span>
        <span className="brand__name">TURS · تُرس</span>
        {sub && <span className="brand__sub">Maintenance desk</span>}
      </span>
    </>
  );
}
