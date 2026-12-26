/**
 * A clock face in the display font. That font's "1" is about half as wide as its
 * other digits, so each digit gets a cell of its own or a running clock jitters.
 */
export default function Readout({ text, className }: { text: string; className: string }) {
  return (
    <span className={`readout ${className}`} role="timer" aria-label={text}>
      {[...text].map((c, i) => (
        <span key={i} aria-hidden className={/\d/.test(c) ? 'readout-digit' : undefined}>
          {c}
        </span>
      ))}
    </span>
  );
}
