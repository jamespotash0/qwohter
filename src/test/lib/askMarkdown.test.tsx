import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { AskMarkdown } from '@/components/features/dashboard/AskMarkdown';

const html = (text: string) => renderToStaticMarkup(<MemoryRouter><AskMarkdown text={text} /></MemoryRouter>);

describe('AskMarkdown', () => {
  it('renders paragraphs, lists, bold and code', () => {
    const out = html('Two due:\n\n- **Acme** wall\n- `B-12` glass\n\n3. one\n4. two');
    expect(out).toContain('<p>Two due:</p>');
    expect(out).toMatch(/<ul[^>]*><li[^>]*><strong[^>]*>Acme<\/strong> wall<\/li><li[^>]*><code[^>]*>B-12<\/code> glass<\/li><\/ul>/);
    expect(out).toMatch(/<ol start="3"[^>]*><li[^>]*>one<\/li><li[^>]*>two<\/li><\/ol>/);
  });

  it('links only in-app paths and never parses HTML', () => {
    const out = html('[Open](/bids/1) [bad](javascript:alert(1)) [ext](https://x.test) <img src=x>');
    expect(out).toContain('href="/bids/1"');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('href="https');
    expect(out).toContain('&lt;img src=x&gt;');
  });
});
