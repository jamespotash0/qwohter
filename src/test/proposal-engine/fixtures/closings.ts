// Closing texts dealers might write, and markup meant to break the block we add after them. Shared by the string tests and the real-Chrome tests.
const U = '_'.repeat(30);
const sign = `Signature: ${U}`;

export const closings: Record<string, string> = {
  plain: `<h3>Acceptance of Proposal</h3><p>You accept this proposal.</p><p>${sign} Date: ______</p><p>Printed name: ____ Title: ____</p>`,
  none: '<p>By signing you accept this proposal.</p>',
  two: `<p>Owner ${sign}</p><p>Architect ${sign}</p>`,
  dealerFirst: `<h4>Dealer</h4>\n<p>${sign}</p>\n<h4>Customer</h4>\n<p>${sign}</p>`,
  customerOnly: `<p>Accepted by (customer):</p><p>Customer ${sign} Date: ____</p>`,
  // Lines that are the seller's: adding our block is right, taking theirs never is.
  respectfully: `<p>Respectfully submitted,</p><p>Jane Smith</p><p>${sign}</p>`,
  by: `<p>Acme Walls, Inc.</p><p>By:</p><p>${sign}</p>`,
  estimator: `<p>Estimator's ${sign}</p>`,
  tdHeader: `<table><tr><td>Dealer</td><td>Customer</td></tr><tr><td>${sign}</td><td>n/a</td></tr></table>`,
  // Contract words on and around the line.
  deposit: `<p>${sign} Date. A deposit of $5,000 is due within 10 days of the date of acceptance. PO number: ________</p>`,
  longDate: `<p>${sign} Date on which the customer accepts every term written above: ________ thanks</p>`,
  br: `<p>${sign}<br>Name: ________<br>Title: ________<br>Net 30 days</p>`,
  table: `<table><tr><td style="width:120px">${sign}</td><td>Name: ____</td></tr><tr><td>Title: ____</td><td>Terms: net 30</td></tr></table>`,
  list: `<ul><li>${sign}<li>Name: ____<li>Title: ____</ul>`,
  flex: `<div style="display:flex;justify-content:space-between"><div>${sign}</div><div>Date: ______</div><div>Title: ____</div></div>`,
  entities: `<p>Signature: ${'&#95;'.repeat(20)}</p><p>Initials: ${'&lowbar;'.repeat(3)}&#x5F;</p>`,
  splitBlank: '<p>Signature: ___<span>___</span><span>__</span></p>',
  splitCells: '<table><tr><td style="width:1px;padding:0">Signature:&nbsp;___ </td>\n<td style="padding:0"> ___</td></tr></table>',
  splitInline: '<div style="display:inline">Signature: __</div><!-- x --><div style="display:inline">__</div>',
  bare: `${sign} and bare words, 3 < 4 & 5 > 2`,
  ids: '<p>Mail first_last@acme.com about PART_NO_7 and ABCDEFGHIJ-KLMNOPQRST-UVWXYZ_0123456789</p>',
};

// A filled value sits in its own <span>, so its underscores touch a tag; they are part of the number.
export const partNumbers = [
  '<p>Part <span class="f">KW_</span></p>', '<p><span class="f">_KW</span> wall</p>', '<p><span class="f">KW__</span>, <span class="f">A_B_</span></p>',
  '<table><tr><td><span class="f">KW_</span></td><td>____</td><td><span class="f">_A7</span></td></tr></table>',
  '<p>Signature <span class="f">KW__</span><span class="f">__A7</span></p>',
  '<p>Signature KW__<!-- dropped, so the two would join -->__A7</p>',
];

// Every name we have marked our own elements with, used by a template on its own.
const NAMES = { sigblock: 'block', sigkeep: 'keep', sigline: 'line', accfor: 'for', printed: 'name', rule: 'rule', brk: 'brk' };
const styled = (mark: (was: string, is: string) => string) => Object.entries(NAMES).map(([was, is]) => `<section ${mark(was, is)}><h2 ${mark(was, is)}>Terms</h2><ol><li>Pay in <b>thirty</b> days of the date of each invoice, and keep the opening clear for the whole of the work until it is done.</li><li>Keep it <i ${mark(was, is)}>clear</i>.</li></ol></section>`).join('');
export const clash = {
  neutral: styled(() => ''),
  oldClasses: styled((was) => `class="${was}"`),
  ourAttribute: styled((_, is) => `data-qw="${is}"`),
  ourAttributeOddly: styled((_, is) => `DATA-QW = '${is}'`),
};

export const hostile: Record<string, string> = {
  hideByClass: '<style>[data-qw],[data-qw] *{display:none!important}</style><p>a</p>',
  hideByCompound: '<style>html body div[data-qw="block"] div[data-qw="keep"] div[data-qw="line"]:nth-child(n){visibility:hidden!important;font-size:0!important;color:transparent!important}</style><p>a</p>',
  hideByPosition: '<style>body > :last-child, body > div, body div *{display:none!important;opacity:0!important;position:absolute!important;left:-999in!important}</style><p>a</p>',
  hideEverything: '<style>*{opacity:0!important;height:0!important;overflow:hidden!important;transform:scale(0)!important}</style><p></p>',
  reopenLayer: '<style>@layer sign, a; @layer a{[data-qw="line"]{display:none!important}}</style><p>a</p>',
  restyle: '<style>div{text-transform:uppercase!important;letter-spacing:5px!important;word-spacing:9px!important;writing-mode:vertical-rl!important;direction:rtl!important;font:30pt serif!important;text-align:justify!important;white-space:normal!important;width:40px!important}</style><p>a</p>',
  firstLetter: '<style>*::first-letter{font-size:40pt!important;float:left!important}*::first-line{letter-spacing:4px!important;font-size:20pt!important}</style>',
  generated: '<style>*::before{content:"Signature ____"!important}p::after{content:"Signature \\5f\\5f \\5f\\5f"}</style><p>a</p>',
  float: '<div style="float:left;width:60%;height:200px">Left</div>',
  unclosedHidden: '<p>a</p><div style="display:none">gone<table><tr><td><div>',
  unclosedFormatting: '<div><b style="display:none">gone</div>',
  misnested: '<span style="display:none"><div>x</span></div>',
  closeBehindCell: '<div style="display:none"><table><tr><td></div></td></tr></table>',
  unclosedStyle: '<p>a</p><style>p{color:red}',
  unclosedComment: '<p>a</p><!-- note',
  unclosedQuote: '<p>a</p><p title="b>Words after it</p>',
  unclosedTag: '<p>a</p><p class=x',
  unclosedRaw: '<p>a</p><textarea>b',
  plaintext: '<p>a</p><plaintext>b',
  unclosedTemplate: '<p>a</p><template><div>b',
  bodyTags: '<body style="display:none!important"><p>a</p></body></html>',
  unclosedSelect: '<p>a</p><select><option>b',
  renamedTag: '<data-qw style="display:none">gone',
};
