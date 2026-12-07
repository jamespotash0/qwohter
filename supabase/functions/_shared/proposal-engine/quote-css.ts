// CSS for quote templates: a short list of what it may do, so nothing on a customer's document can be hidden by style.
// Text is always dark and backgrounds always light, so they contrast however rules combine.

const PX: Record<string, number> = { px: 1, pt: 4 / 3, em: 13, rem: 16, in: 96, cm: 37.8, mm: 3.78 };
/** Length in pixels, or null when it isn't a plain one. Percentages and bare numbers are read by their own rules. */
const px = (v: string): number | null => {
  const m = /^(\d*\.?\d+)(px|pt|em|rem|in|cm|mm)$/.exec(v);
  return m ? Number(m[1]) * PX[m[2]!]! : v === '0' ? 0 : null;
};
const pct = (v: string): number | null => (/^\d*\.?\d+%$/.test(v) ? parseFloat(v) : null);
const between = (n: number | null, low: number, high: number) => n !== null && n >= low && n <= high;

const NAMES: Record<string, string> = { black: '#000000', white: '#ffffff', navy: '#000080', maroon: '#800000', darkblue: '#00008b', darkgreen: '#006400', darkred: '#8b0000', dimgray: '#696969', dimgrey: '#696969', whitesmoke: '#f5f5f5' };
export function luminance(v: string): number | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(NAMES[v] ?? v)?.[1];
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(v);
  const parts = hex ? (hex.length === 3 ? [...hex].map((c) => parseInt(c + c, 16)) : [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))) : rgb?.slice(1).map(Number);
  if (!parts) return null;
  const [r, g, b] = parts.map((c) => { const x = Math.min(c, 255) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// At these limits the contrast is at least 3:1 between any allowed text and any allowed background.
const darkText = (v: string) => v === 'inherit' || between(luminance(v), 0, 0.2);
const lightBackground = (v: string) => /^(none|transparent|inherit)$/.test(v) || between(luminance(v), 0.7, 1);

const words = (v: string) => v.split(/\s+/);
const all = (test: (w: string) => boolean) => (v: string) => words(v).every(test);
const oneOf = (...list: string[]) => (v: string) => list.includes(v);
const spacing = all((w) => between(px(w), 0, 72) || between(pct(w), 0, 30));
const border = all((w) => between(px(w), 0, 8) || /^(none|solid|dashed|dotted|double|inherit)$/.test(w) || luminance(w) !== null || /^[a-z]+$/.test(w));
const breaks = oneOf('auto', 'avoid', 'always', 'page', 'avoid-page');
const onlyImg = (v: string, selector: string) => /\bimg$/.test(selector) && (v === 'auto' || between(px(v), 16, 300));

const RULES: [RegExp, (v: string, selector: string) => boolean][] = [
  [/^color$/, darkText],
  [/^background(-color)?$/, lightBackground],
  [/^font-size$/, (v) => /(px|pt|rem)$/.test(v) && between(px(v), 8, 60)],
  [/^font-family$/, (v) => /^[\w\s,'"-]+$/.test(v)],
  [/^font-weight$/, (v) => /^(normal|bold|[1-9]00)$/.test(v)],
  [/^font-style$/, oneOf('normal', 'italic')],
  [/^line-height$/, (v) => v === 'normal' || (/^\d*\.?\d+$/.test(v) && between(Number(v), 1, 3)) || between(pct(v), 100, 300)],
  [/^letter-spacing$/, (v) => v === 'normal' || between(px(v), 0, 5)],
  [/^text-align$/, oneOf('left', 'right', 'center', 'justify')],
  [/^text-transform$/, oneOf('none', 'uppercase', 'capitalize')],
  [/^text-decoration$/, oneOf('none', 'underline')],
  [/^vertical-align$/, oneOf('top', 'middle', 'bottom', 'baseline')],
  [/^white-space$/, oneOf('normal', 'pre-line')],
  [/^(margin|padding)(-(top|right|bottom|left))?$/, (v) => spacing(v.replace(/\bauto\b/g, '0'))],
  [/^border(-(top|right|bottom|left))?(-(width|style|color))?$/, border],
  [/^border-radius$/, all((w) => between(px(w), 0, 40))],
  [/^border-collapse$/, oneOf('collapse', 'separate')],
  [/^border-spacing$/, all((w) => between(px(w), 0, 20))],
  // Below a few characters a column breaks words apart; above the page it runs off it.
  [/^(width|max-width)$/, (v) => v === 'auto' || v === 'none' || between(px(v), 30, 760) || between(pct(v), 5, 100)],
  [/^(height|max-height)$/, onlyImg],
  [/^display$/, oneOf('block', 'inline', 'inline-block')],
  [/^box-sizing$/, oneOf('border-box', 'content-box')],
  [/^list-style(-type)?$/, all(oneOf('none', 'disc', 'circle', 'square', 'decimal', 'inside', 'outside'))],
  [/^(page-break|break)-(before|after|inside)$/, breaks],
];

// Things people only write to make text disappear. These go back to the model; the rest is quietly dropped.
const zero = (v: string) => /^(0+(\.0*)?|\.0+)[a-z%]*$/.test(v);
const HIDES: [RegExp, (v: string) => boolean][] = [
  [/^display$/, oneOf('none', 'contents')], [/^(visibility|clip|clip-path|text-indent|transform|mask|mask-image|content-visibility|zoom)$/, () => true],
  [/^opacity$/, (v) => parseFloat(v) < 0.5], [/^position$/, oneOf('absolute', 'fixed')],
  [/^(font-size|width|height|max-height|max-width|line-height)$/, zero], [/^color$/, (v) => /transparent|rgba|hsla/.test(v)],
];

interface Cleaned { css: string; dropped: string[]; hides: string[] }

function cleanDeclarations(source: string, selector: string): Cleaned {
  const out: Cleaned = { css: '', dropped: [], hides: [] };
  const kept: string[] = [];
  for (const d of source.split(';').map((x) => x.trim()).filter(Boolean)) {
    const prop = d.slice(0, Math.max(0, d.indexOf(':'))).trim().toLowerCase();
    const value = d.slice(d.indexOf(':') + 1).replace(/\s*!\s*important\s*$/i, '').trim();
    const low = value.toLowerCase();
    // Only code's own colours may insist, so this can't overrule a banner's.
    if (/!/.test(d)) out.dropped.push(`!important in ${d}`);
    if (HIDES.some(([p, hides]) => p.test(prop) && hides(low))) { out.hides.push(d); kept.push(d); } // kept, so it is still refused later
    else if (RULES.some(([p, ok]) => p.test(prop) && ok(low, selector))) kept.push(`${prop}:${value}`);
    else out.dropped.push(d);
  }
  out.css = kept.join(';');
  return out;
}

const SELECTOR = /^[\w\s.,>()[\]="'*+-]*(?::(?:first|last)-child|:nth-child\([\w+\s]+\)|[\w\s.,>()[\]="'*+-])*$/;

function cleanSheet(source: string): Cleaned {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Cleaned = { css: '', dropped: [], hides: [] };
  const rules: string[] = [];
  let at = 0;
  while (at < css.length) {
    const open = css.indexOf('{', at);
    const semi = css.indexOf(';', at);
    // "@import …;" has no block of its own.
    if (semi !== -1 && (open === -1 || semi < open)) { out.dropped.push(css.slice(at, semi + 1).trim()); at = semi + 1; continue; }
    if (open === -1) { if (css.slice(at).trim()) out.dropped.push(css.slice(at).trim()); break; }
    const selector = css.slice(at, open).trim().replace(/\s+/g, ' ');
    let end = open + 1;
    for (let depth = 1; end < css.length && depth; end++) depth += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0;
    const body = css.slice(open + 1, end - (css[end - 1] === '}' ? 1 : 0));
    at = end;
    // Media queries and unusual selectors go whole; escapes and nested rules fail the list below.
    if (selector.startsWith('@') || !SELECTOR.test(selector)) { out.dropped.push(`${selector}{${body}}`); continue; }
    const d = cleanDeclarations(body, selector);
    out.dropped.push(...d.dropped);
    out.hides.push(...d.hides);
    if (d.css) rules.push(`${selector}{${d.css}}`);
  }
  out.css = rules.join('\n');
  return out;
}

const STYLE_TAG = /(<style\b[^>]*>)([^<]*)(<\/style>)/gi;
const eachStyle = (template: string, fn: (css: string, inline: string | null) => string): string => template
  .replace(STYLE_TAG, (_, open: string, css: string, close: string) => open + fn(css, null) + close)
  .replace(/<([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z-]+\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))*)(\s*\/?>)/g, (_, tag: string, attrs: string, end: string) =>
    `<${tag}${attrs.replace(/(\s+)([a-zA-Z-]+)(\s*=\s*)("[^"]*"|'[^']*')/g, (a, gap: string, name: string, eq: string, v: string) =>
      (name.toLowerCase() === 'style' ? `${gap}${name}${eq}${v[0]}${fn(v.slice(1, -1), tag.toLowerCase())}${v[0]}` : a))}${end}`);

/** Drops unsupported CSS rather than paying for a retry over it. Without it, text is only plainer, never hidden. */
export const cleanTemplate = (template: string): string => eachStyle(template, (css, tag) => {
  const c = tag === null ? cleanSheet(css) : cleanDeclarations(css, tag);
  // Already clean: keep it byte for byte.
  return c.dropped.length || css.includes('/*') ? c.css : css;
});

export function cssErrors(template: string): string[] {
  const errors: string[] = [];
  eachStyle(template, (css, tag) => {
    const c = tag === null ? cleanSheet(css) : cleanDeclarations(css, tag);
    for (const d of c.hides) errors.push(`CSS may not hide or move text: "${d.slice(0, 60)}". Everything in the document must show.`);
    for (const d of c.dropped) errors.push(`CSS not supported: "${d.slice(0, 60)}".`);
    return css;
  });
  return errors;
}
