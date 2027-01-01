// Run the actual inline dashboard against a tiny DOM, with no browser or network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync(process.argv[2], 'utf8');
const original = fs.readFileSync(0, 'utf8');
const elements = new Map();
function getElementById(id) {
  if (!elements.has(id)) elements.set(id, {classList: {add() {}, remove() {}, toggle() {}}});
  return elements.get(id);
}

const app = {window: {}, document: {getElementById}, TextEncoder, btoa};
vm.runInNewContext(html.split('<script>')[1].split('</script>')[0], app);
const data = app.window.DASHBOARD_DATA;
const [complete, behind, quoted, dropped, unknown, open] = data.rocks;
function render(...rocks) {
  data.rocks_by_quarter[data.current_quarter] = rocks;
  app.renderRocks();
  return getElementById('panel-rocks').innerHTML;
}

const card = render(complete);
assert.match(card, /Complete<\/span>/);
assert.match(card, /Due 2026-03-31/);
assert.match(card, /1\/1<\/span>/);
assert.match(card, /Structured --- step/);
assert.throws(() => app.buildRockMarkdown(complete), /Read-only/);
assert.doesNotMatch(card, /On Track|Close Quarter|Edit rock|toggleMilestone|Informal step/);
assert.doesNotMatch(render(dropped), /Close Quarter|On Track/);
for (const rock of [behind, quoted]) {
  const off = render(rock);
  assert.match(off, /Off Track<\/span>/);
  assert.match(off, /Due 2026-03-31/);
  assert.match(off, /0\/1<\/span>/);
  assert.doesNotMatch(off, /On Track/);
}
assert.match(render(unknown), /Unknown status/);
assert.doesNotMatch(render(unknown), /On Track|Close Quarter|Edit rock/);
assert.doesNotMatch(render(open, behind), /Close Quarter/);
assert.match(render(complete, dropped, open), /Close Quarter/);
app.startCloseQuarter();
const wizard = getElementById('panel-rocks').innerHTML;
assert.match(wizard, /0\/1 scored/);
assert.match(wizard, /0\/1 milestones/);
assert.equal(app.rocksToScore()[0], open);
data.l10.sections = [{num: 3, title: 'Rock Review'}];
app.renderL10();
const agenda = getElementById('panel-l10').innerHTML;
assert.match(agenda, /Complete/);
assert.match(agenda, /Dropped/);
assert.doesNotMatch(agenda, /rock_[01]_status/);

async function checkEdits() {
  // Only supply synthetic read responses. No write endpoint is available.
  let source = original;
  app.fetch = async (url, options) => {
    assert.equal(options.method, undefined);
    const content = Buffer.from(source).toString('base64').replace(/.{60}/g, '$&\n');
    return {ok: true, json: async () => ({sha: 'dummy-revision', content})};
  };
  assert.equal(app.buildRockMarkdown(open), original);
  assert.equal(await app.readEditableRock(open), 'dummy-revision');
  await assert.rejects(app.readEditableRock(complete), /Read-only/);
  for (source of [
    original + '\n## Notes\n\nKeep this.\n',
    original.replace('id:', 'custom: keep\nid:'),
    original.replace('on_track', 'complete'),
    original.replace('---\n\n#', 'milestones: []\nattachments: []\n---\n\n#'),
  ]) {
    await assert.rejects(app.readEditableRock(open), /changed or has unsupported content/);
  }
}

checkEdits().catch(error => { console.error(error); process.exitCode = 1; });
