/** The logo mark inline: a coral square with two cream quote marks. `breathing` pulses the quotes; `entering` writes them in. */

import './ask.css';

const QUOTE = 'M0 2.1875C0 1.6073.2724 1.0509.7572.6407 1.242.2305 1.8996 0 2.5853 0H4.3088C4.9945 0 5.652.2305 6.1369.6407 6.6217 1.0509 6.8941 1.6073 6.8941 2.1875V2.9167C6.8941 7.2917 5.1464 10.2083.8618 10.2083 4.3088 7.3193 3.4471 5.8333 3.4471 5.8333H2.5853C1.8996 5.8333 1.242 5.6029.7572 5.1927.2724 4.7824 0 4.226 0 3.6458V2.1875Z';

export function QwohterMark({ size = 22, breathing = false, entering = false, className }: { size?: number; breathing?: boolean; entering?: boolean; className?: string }) {
  return (
    <svg width={size} height={(size * 23.75) / 26.9898} viewBox="0 0 26.9898 23.75" aria-hidden="true" className={className}>
      <rect width="26.9898" height="23.75" rx="6.25" fill="#EE6C4D" className={entering ? 'ask-mark-in' : undefined} />
      {[5.244, 15.5851].map((x, i) => (
        <g key={x} transform={`translate(${x} 7.3959)`}>
          <path
            d={QUOTE}
            fill="#F7F2E9"
            stroke="#F7F2E9"
            strokeWidth="1.5625"
            strokeLinejoin="round"
            className={breathing ? 'ask-breathe' : entering ? 'ask-quote-in' : undefined}
            style={breathing ? { animationDelay: `${i * 200}ms` } : entering ? { animationDelay: `${220 + i * 120}ms` } : undefined}
          />
        </g>
      ))}
    </svg>
  );
}
