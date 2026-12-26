/**
 * The app's name as a sticker: white lettering and a lightning bolt sharing one
 * thick magenta outline. Drawn twice, outline first, so the letters' outlines
 * merge into a single shape instead of cutting into each other.
 */
export default function Wordmark() {
  const art = (
    <g transform="rotate(-6 280 95)">
      <text x="34" y="106" fontSize="106">Dance Moves</text>
      <path d="M22 162 L276 126 L260 145 L548 116 L292 175 L308 153 Z" />
    </g>
  );
  return (
    <svg className="wordmark" viewBox="0 0 570 200" role="img" aria-label="Dance Moves">
      <g className="wordmark-outline">{art}</g>
      <g className="wordmark-fill">{art}</g>
    </svg>
  );
}
