// node prototypes/proposal-engine/engine.test.mjs
import assert from 'node:assert/strict';
import { buildView, loadLocked, validate, render, needsModel } from './engine.mjs';

const data = {
  contact: 'Ed', date: '2025-06-25', freight: 6100, terms: { paymentShopDrawings: 33, paymentTrackInstall: 33, laborType: 'Non-Union' },
  walls: [
    { label: 'Wall A', width: `48'-2"`, price: 55524, panelCount: 12, finish: 'Oak', alternates: [{ description: 'Veneer', amount: 26446 }] },
    { label: 'Wall B', width: `32'-0"`, price: 38750, panelCount: 8, finish: 'Vinyl', alternates: [] },
  ],
};
const view = buildView(data);
const locked = loadLocked();
const good = `<style>td { padding: 4px }</style>
<p>We offer {{wallCount.words}} Operable Walls.</p>
<p>{{walls.0.label}} {{walls.0.width}} {{walls.0.price}} ADD {{walls.0.alternates.0.amount}}</p>
<p>{{walls.1.label}} {{walls.1.price}}</p>
<img src="{{company.logo}}"><p>Total {{totals.total}}</p>{{block:terms}}{{block:acceptance}}`;

// Values are formatted by code, never by the model; alternates stay out of the total.
assert.equal(view.wallCount.words, 'TWO (2)');
assert.equal(view.walls[0].panelCount, 'TWELVE (12)');
assert.equal(view.totals.total, '$100,374.00');
assert.equal(view.terms.paymentShopDrawings, '33%');

assert.deepEqual(validate(good, view, locked), []);

const fails = (tpl, re) => assert.ok(validate(tpl, view, locked).some(e => re.test(e)), `expected ${re} for: ${tpl.slice(0, 60)}`);
fails(good.replace('{{totals.total}}', '$100,374.00'), /Typed number/);
fails(good.replace('{{walls.1.label}} {{walls.1.price}}', ''), /Wall B .* missing/);
fails(good.replace('{{block:terms}}', ''), /terms.*exactly once/);
fails(good.replace('{{block:acceptance}}', '{{block:acceptance}}{{block:acceptance}}'), /acceptance.*found 2/);
fails(good.replace('{{totals.total}}', '{{totals.grand}}'), /totals\.grand.*does not exist/);
fails(good.replace('{{walls.0.price}}', '{{walls.0}}'), /walls\.0.*not a single value/);
fails(good + '<img src=x onerror="alert(1)">', /Scripts/);

const html = render(good, view, locked);
assert.ok(html.includes('<span class="f">$55,524.00</span>'));
assert.ok(html.includes('src="data:image/svg+xml,'), 'slot inside a tag is filled without a highlight span');
assert.ok(html.includes('10-year factory warranty') && html.includes('<b><span class="f">Non-Union</span></b>'), 'locked block inserted and its slots filled');
assert.ok(!/\{\{/.test(html), 'no unfilled slots');

const clone = o => JSON.parse(JSON.stringify(o));
const priceOnly = clone(data); priceOnly.walls[1].price = 1;
const newWall = clone(data); newWall.walls.push(clone(data.walls[1]));
const newAlt = clone(data); newAlt.walls[1].alternates.push({ description: 'x', amount: 1 });
const finish = clone(data); finish.walls[0].finish = 'Aluminum';
assert.equal(needsModel(data, priceOnly), false, 'price change refills only');
assert.equal(needsModel(data, newWall), true, 'added wall needs the model');
assert.equal(needsModel(data, newAlt), true, 'added alternate needs the model');
assert.equal(needsModel(data, finish), true, 'finish change can flip a/an, needs the model');
assert.equal(needsModel(null, data), true);

console.log('engine checks passed');
