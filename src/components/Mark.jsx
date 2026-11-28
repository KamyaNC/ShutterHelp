// Logo mark: a person's head and shoulders inside viewfinder corners.
export default function Mark({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="mark">
      <path
        d="M3 9V3h6M23 3h6v6M29 23v6h-6M9 29H3v-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="13" r="4.5" fill="var(--color-accent)" />
      <path d="M8.5 25c1-4.2 4-6.5 7.5-6.5s6.5 2.3 7.5 6.5z" fill="var(--color-accent)" />
    </svg>
  );
}
