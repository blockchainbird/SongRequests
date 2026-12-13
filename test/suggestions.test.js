const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'SongRequests.gs'), 'utf8');
const visitor = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const otherVisitor = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';

function app() {
  const rows = {
    Sessions: [['session-1', '', 'Street performance', 'OPEN', '', '', '']],
    Requests: [],
    Votes: []
  };
  const archives = {};
  const sheets = Object.fromEntries(Object.keys(rows).map(name => [name, {
    getLastRow: () => rows[name].length + 1,
    getLastColumn: () => ({ Sessions: 7, Requests: 10, Votes: 4 })[name],
    appendRow: row => rows[name].push(row.map(value =>
      typeof value === 'string' && value.startsWith("'") ? value.slice(1) : value)),
    deleteRow: row => rows[name].splice(row - 2, 1),
    getRange: (row, col, height = 1, width = 1) => ({
      getValues: () => rows[name].slice(row - 2, row - 2 + height).map(r => r.slice(col - 1, col - 1 + width)),
      setValue: value => { rows[name][row - 2][col - 1] = value; }
    })
  }]));
  sheets.Playlist = {
    getLastRow: () => 2,
    getRange: () => ({ getDisplayValues: () => [['Known Song', 'Known Artist']] })
  };
  const cache = new Map();
  const lock = { held: false, tryLock() { this.held = true; return true; }, releaseLock() { this.held = false; } };
  const context = vm.createContext({
    SpreadsheetApp: { openById: () => ({ getSheetByName: name => sheets[name] }) },
    LockService: { getScriptLock: () => lock },
    CacheService: { getScriptCache: () => ({
      get: key => cache.get(key) || null,
      put: (key, value) => cache.set(key, value)
    }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_, text) => Array.from(crypto.createHash('sha256').update(text).digest()),
      formatDate: date => String(date)
    },
    Session: { getScriptTimeZone: () => 'UTC' },
    DriveApp: { createFolder: () => ({
      createFile: (name, body) => { archives[name] = body; },
      getUrl: () => 'https://example.com/archive'
    }) },
    MimeType: { CSV: 'text/csv' }
  });
  vm.runInContext(source, context);
  context.srAuth_ = token => { if (token !== 'admin') throw new Error('Admin login required.'); };
  return { api: context, rows, archives, lock };
}

test('two-suggestion limit persists in sheet data, is browser-scoped, and resets per performance', () => {
  const { api, rows, lock } = app();
  api.suggestSong('First', 'Artist', 'Same nickname', visitor);
  api.suggestSong('Second', 'Artist', 'Changed nickname', visitor.toUpperCase());
  assert.throws(() => api.suggestSong('Third', 'Artist', 'Another nickname', visitor), /at most 2/);
  assert.equal(lock.held, false);
  assert.equal(api.getPublicData('', visitor).suggestionsRemaining, 0);
  api.suggestSong('Third', 'Artist', 'Same nickname', otherVisitor);
  assert.equal(api.getPublicData('', otherVisitor).suggestionsRemaining, 1);
  rows.Sessions[0][3] = 'CLOSED';
  rows.Sessions.push(['session-2', '', 'Next performance', 'OPEN', '', '', '']);
  api.srInvalidatePublic_();
  assert.equal(api.getPublicData('', visitor).suggestionsRemaining, 2);
  api.suggestSong('First', 'Artist', 'Same nickname', visitor);
  assert.equal(api.getPublicData('', visitor).suggestionsRemaining, 1);
});

test('duplicates do not use allowance and repertoire songs must use regular requests', () => {
  const { api, rows } = app();
  const first = api.suggestSong('  Future Song  ', 'Artist', 'Bird', visitor);
  const duplicate = api.suggestSong('future song', ' ARTIST ', 'Other', otherVisitor);
  assert.equal(duplicate.alreadyExists, true);
  assert.equal(duplicate.id, first.id);
  assert.equal(rows.Requests.length, 1);
  assert.equal(api.getPublicData('', otherVisitor).suggestionsRemaining, 2);
  assert.throws(() => api.suggestSong('known song', 'Known Artist', 'Bird', visitor), /already in the repertoire/);
  api.requestSong('Known Song', 'Known Artist', '', visitor);
  assert.equal(rows.Requests[1][5], 'REQU');
  assert.equal(api.getPublicData('', visitor).suggestionsRemaining, 1);
});

test('validates input and rejects submissions and voting outside an open performance', () => {
  const { api, rows } = app();
  for (const args of [
    ['', 'Artist', 'Bird', visitor],
    ['Song', ' ', 'Bird', visitor],
    ['Song', 'Artist', ' ', visitor],
    ['x'.repeat(121), 'Artist', 'Bird', visitor],
    ['Song', 'x'.repeat(121), 'Bird', visitor],
    ['Song', 'Artist', 'x'.repeat(51), visitor],
    ['Song', 'Artist', 'Bird', 'invalid']
  ]) assert.throws(() => api.suggestSong(...args), /must be between|Invalid visitor/);
  assert.equal(rows.Requests.length, 0);
  const { id } = api.suggestSong('Future', 'Artist', 'Bird', visitor);
  for (const state of ['NO_REQUESTS', 'CLOSED']) {
    rows.Sessions[0][3] = state;
    assert.throws(() => api.suggestSong('Another', 'Artist', 'Bird', visitor), /Suggestions are closed/);
    assert.throws(() => api.voteSong(id, visitor), /Voting is closed/);
  }
});

test('suggestion votes are idempotent upvotes while regular request votes still toggle', () => {
  const { api, rows } = app();
  const { id } = api.suggestSong('Future', 'Artist', 'Bird', visitor);
  assert.equal(api.voteSong(id, visitor).voted, true);
  assert.equal(api.voteSong(id, visitor).voted, true);
  assert.equal(rows.Votes.length, 1);
  api.voteSong(id, otherVisitor);
  const data = api.getPublicData('', visitor);
  assert.equal(data.requests[0].votes, 2);
  assert.equal(data.requests[0].voted, true);
  const regular = api.requestSong('Known Song', 'Known Artist', '', visitor);
  assert.equal(api.voteSong(regular.id, visitor).voted, true);
  assert.equal(api.voteSong(regular.id, visitor).voted, false);
  assert.equal(rows.Votes.length, 2);
});

test('suggestions remain separate and unplayable and expose nicknames but not browser identities', () => {
  const { api, rows } = app();
  const { id } = api.suggestSong('Future', 'Artist', '<b>Bird</b>', visitor);
  for (const status of ['QUED', 'PLYD', 'REQU', 'PARK']) {
    assert.throws(() => api.adminSetRequest('admin', id, status, ''), /upvoting only/);
  }
  assert.throws(() => api.cancelOwnRequest(id, 'a'.repeat(72)), /Cannot cancel/);
  const data = api.getPublicData('', visitor);
  assert.equal(data.requests[0].requester, '<b>Bird</b>');
  assert.equal(data.requests[0].status, 'SUGG');
  assert.equal(data.requests[0].order, null);
  assert.equal(JSON.stringify(data).includes(visitor), false);
  assert.equal('suggestionVisitorHash' in data.requests[0], false);
  assert.equal(rows.Requests[0][5], 'SUGG');
});

test('formula-like suggestion text is escaped on write and suggestions are archived with nicknames and votes', () => {
  const { api, rows, archives } = app();
  const sheet = api.srSheet_('Requests');
  const append = sheet.appendRow;
  const written = [];
  sheet.appendRow = row => { written.push(row); append(row); };
  const { id } = api.suggestSong('=Song', '+Artist', '@Bird', visitor);
  assert.equal(written[0][2], "'=Song");
  assert.equal(written[0][3], "'+Artist");
  assert.equal(written[0][4], "'@Bird");
  api.voteSong(id, visitor);
  api.adminCloseSession('admin');
  assert.match(archives['Requests.csv'], /"'=Song","'\+Artist","'@Bird","SUGG","","1"/);
  assert.match(archives['Votes.csv'], new RegExp(id));
  assert.equal(rows.Sessions[0][3], 'CLOSED');
});

test('public suggestion form submits nickname and browser identity, preserves failed drafts, and clears successful drafts', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'Public.html'), 'utf8');
  const fields = {
    suggestionSong: { value: ' Future Song ' },
    suggestionArtist: { value: ' Artist ' },
    suggestionNickname: { value: ' Bird ' }
  };
  const context = vm.createContext({
    window: { crypto },
    crypto,
    localStorage: { getItem: () => visitor, setItem: () => {} },
    document: { getElementById: id => fields[id] }
  });
  vm.runInContext(html.split('<script>')[1].split('</script>')[0].replace('\nboot();', ''), context);
  context.safePublish = () => {};
  let submitted;
  let after;
  context.mutate = (name, args, callback) => { submitted = { name, args }; after = callback; };
  context.suggest();
  assert.equal(submitted.name, 'suggestSong');
  assert.deepEqual(Array.from(submitted.args), ['Future Song', 'Artist', 'Bird', visitor]);
  assert.equal(fields.suggestionSong.value, ' Future Song ');
  let dispatched;
  context.dispatch({ suggestSong: (...args) => { dispatched = args; } }, submitted.name, submitted.args);
  assert.deepEqual(dispatched, ['Future Song', 'Artist', 'Bird', visitor]);
  after({ alreadyExists: false });
  assert.equal(fields.suggestionSong.value, '');
  assert.equal(fields.suggestionArtist.value, '');
  assert.equal(fields.suggestionNickname.value, ' Bird ');
  submitted = null;
  context.suggest();
  assert.equal(submitted, null);
});
