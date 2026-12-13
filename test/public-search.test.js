const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'Public.html'), 'utf8');
const searchPlaylist = vm.runInNewContext(html.split('/*test:start*/')[1].split('/*test:end*/')[0] + '\nsearchPlaylist');

test('artist word prefixes stay visible when title substrings fill the search results', function () {
  const playlist = Array.from({ length: 40 }, (_, i) => ({ song: 'League Song ' + i, artist: 'Another Artist' }));
  const eagles = { song: 'Hotel California', artist: 'Eagles' };
  const theEagles = { song: 'Take It Easy', artist: 'The Eagles' };
  const stones = { song: 'Gimme Shelter', artist: 'The Rolling Stones' };
  const titleMatch = { song: 'Eagle', artist: 'Another Artist' };
  playlist.push(eagles, theEagles, stones, titleMatch);

  const found = searchPlaylist('eag', playlist);
  assert.equal(found.total, 43);
  assert.equal(found.rows.length, 40);
  assert.equal(found.rows[0], titleMatch);
  assert.ok(found.rows.includes(eagles));
  assert.ok(found.rows.includes(theEagles));
  assert.equal(searchPlaylist('rol', playlist).rows[0], stones);
});
