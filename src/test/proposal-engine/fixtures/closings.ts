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
  bare: `${sign} and bare words, 3 < 4 & 5 > 2`,
  ids: '<p>Mail first_last@acme.com about PART_NO_7 and ABCDEFGHIJ-KLMNOPQRST-UVWXYZ_0123456789</p>',
};

export const hostile: Record<string, string> = {
  hideByClass: '<style>.sigblock,.sigkeep,.sigline,.accfor,.printed,.rule{display:none!important}</style><p>a</p>',
  hideByCompound: '<style>html body div.sigblock div.sigkeep div.sigline:nth-child(n){visibility:hidden!important;font-size:0!important;color:transparent!important}</style><p>a</p>',
  hideByPosition: '<style>body > :last-child, body > div, body div *{display:none!important;opacity:0!important;position:absolute!important;left:-999in!important}</style><p>a</p>',
  hideEverything: '<style>*{opacity:0!important;height:0!important;overflow:hidden!important;transform:scale(0)!important}</style><p></p>',
  reopenLayer: '<style>@layer sign, a; @layer a{.sigline{display:none!important}}</style><p>a</p>',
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
};
