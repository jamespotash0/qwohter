import { describe, expect, it } from 'vitest';
import { MAX_LOGO_BYTES, NO_LOGO, logoFrom } from '../../../supabase/functions/_shared/proposal-engine/logo.ts';
import { renderSaved } from '../../../supabase/functions/_shared/proposal-engine/repeat.ts';
import { render } from '../../../supabase/functions/_shared/proposal-engine/slots.ts';
import { buildView } from '../../../supabase/functions/_shared/proposal-engine/view.ts';
import { orgRow, proposalRow } from './fixtures/proposal';

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(20).fill(1)]);
const text = (s: string) => new TextEncoder().encode(s);
const NS = 'xmlns="http://www.w3.org/2000/svg"';
const svg = (inner: string, attrs = NS) => text(`<?xml version="1.0"?>\n<!-- made by hand -->\n<svg ${attrs}>${inner}</svg>`);

describe('logoFrom', () => {
  it.each([
    ['image/png', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)],
    ['image/jpeg', bytes(0xff, 0xd8, 0xff, 0xe0)],
    ['image/webp', bytes(0x52, 0x49, 0x46, 0x46, 9, 9, 9, 9, 0x57, 0x45, 0x42, 0x50)],
    ['image/svg+xml', svg('<path d="M0 0"/>')],
  ])('reads %s from the bytes', async (mime, b) => {
    const logo = await logoFrom(b);
    expect(logo.data).toBe(`data:${mime};base64,${Buffer.from(b).toString('base64')}`);
    expect(logo.ref).toMatch(/^logo:[0-9a-f]{16}$/);
  });

  it('gives a different image a different reference', async () => {
    expect((await logoFrom(svg('<g/>'))).ref).not.toBe((await logoFrom(svg('<path/>'))).ref);
  });

  it.each([
    ['a GIF', text('GIF89a.....')], ['HTML', text(`<html><svg ${NS}></svg></html>`)], ['nothing', new Uint8Array()],
    ['an SVG a browser would not draw', svg('<g/>', '')],
    ['too many bytes', new Uint8Array(MAX_LOGO_BYTES).fill(0xff).map((b, i) => (i === 1 ? 0xd8 : b))],
  ])('refuses %s', async (_, b) => expect(await logoFrom(b)).toEqual(NO_LOGO));

  it.each([
    '<script>x</script>', '<g onload="x()"/>', '<g\nonclick = "x()"/>', '<foreignObject/>', '<image href="https://evil.test/a.png"/>', '<image xlink:href=\'//evil.test/a\'/>',
    '<style>@import "//evil.test";</style>', '<rect fill="url(https://evil.test/#a)"/>', '<a href="javascript:x()"/>', '<image href="data:image/svg+xml;base64,AA"/>',
    '<image href="&#104;ttps://evil.test/a"/>', '<animate attributeName="href" to="https://evil.test"/>', '<svg:script/>',
  ])('refuses an SVG with %s', async (inner) => expect(await logoFrom(svg(inner))).toEqual(NO_LOGO));

  it('refuses an SVG that defines entities', async () => {
    expect(await logoFrom(text(`<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg ${NS}>&a;</svg>`))).toEqual(NO_LOGO);
  });

  it('keeps ordinary SVG features', async () => {
    const b = svg(`<defs><linearGradient id="a"/></defs><style>.b{fill:url(#a)}</style><use xlink:href="#a"/><image href="data:image/png;base64,AA"/>`, `${NS} xmlns:xlink="http://www.w3.org/1999/xlink"`);
    expect((await logoFrom(b)).data).toContain('svg+xml');
  });
});

describe('rendering a logo', () => {
  const tpl = '<header data-block="h"><img alt="Logo" src="{{company.logo}}"><b>Hi</b></header>';
  const view = (logo: string) => buildView(proposalRow(), { ...orgRow(), logo_data: logo });

  it('puts the image back where the saved document has a reference', () => {
    const html = renderSaved(tpl, { ...view('logo:abc'), locked: {} }, 'data:image/png;base64,AA');
    expect(html).toContain('src="data:image/png;base64,AA"');
    expect(html).not.toContain('logo:abc');
  });

  it('leaves the image out when there is none, so nothing looks broken', () => {
    expect(render(tpl, view(''), {})).toBe('<header data-block="h"><b>Hi</b></header>');
    expect(renderSaved(tpl, { ...view('logo:abc'), locked: {} }, '')).not.toContain('<img');
  });
});
