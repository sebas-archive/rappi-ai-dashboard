/** Marca propia de "Rappi Ops": insignia coral con un pin de tienda. No reproduce el logotipo oficial. */
export default function Logo({ size = 36 }: { size?: number }) {
  return (
    <span
      className="relative grid shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#ff6a47] to-[#ff2d0a] shadow-[0_0_24px_-4px_rgba(255,68,31,0.7)]"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
        <path d="M8.8 10.2h6.4M9.5 10.2v2.4h5v-2.4" />
      </svg>
    </span>
  );
}
