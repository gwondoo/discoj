import assert from 'node:assert/strict';
import {Discoj} from '../activity/src/discoj.ts';
import {PlaybackConnection} from '../activity/src/lib/playback-connection.ts';
const originalFetch = globalThis.fetch;
const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const app = new Discoj();
let now = 0;
app.connectionHealth = new PlaybackConnection(() => now);
app.session = 'test-session';
app.snapshot = {current:{title:'Shared song',url:'https://www.youtube.com/watch?v=12345678901',state:'playing',volume:40},items:[],playlistUrl:'https://www.youtube.com/playlist?list=test'};
try {
  app.confirmConnection();
  globalThis.fetch = async () => {throw new TypeError('temporary network failure');};
  now = 2000;
  await app.refresh();
  assert.equal(app.getView().online, true);
  assert.equal(app.getView().scene, 'playing');
  assert.equal(app.getView().notice.error, false);
  // Successful queue-only reads cannot indefinitely renew stale playback.
  globalThis.fetch = async () => new Response(JSON.stringify({items:[],playlistUrl:app.snapshot.playlistUrl}), {status:200});
  now = 29000;
  await app.refresh();
  now = 30000;
  await app.refresh();
  assert.equal(app.getView().online, false);
  assert.equal(app.getView().scene, 'waiting');
  // A confirmed full read restores the shared view.
  globalThis.fetch = async () => new Response(JSON.stringify({...app.snapshot,observedAt:1}), {status:200});
  await app.refresh();
  assert.equal(app.getView().online, true);
  // Expired authentication bypasses the grace period.
  globalThis.fetch = async () => new Response(JSON.stringify({message:'expired'}), {status:401});
  await app.refresh();
  assert.equal(app.getView().online, false);
  assert.equal(app.getView().needsReconnect, true);
  assert.equal(app.getView().authenticated, false);

  app.session = 'old-session';
  let finishOldRead;
  let authorizations = 0;
  Object.defineProperty(globalThis, 'location', {configurable:true, value:{search:'?frame_id=test'}});
  Object.defineProperty(globalThis, 'document', {configurable:true, value:{hidden:false}});
  app.sdk = {
    ready: async () => {},
    commands: {
      authorize: async () => { authorizations++; return {code:'fresh-code'}; },
      authenticate: async () => {},
    },
  };
  app.followCrowd = async () => {};
  app.followPlayback = async () => {};
  globalThis.fetch = async (url, options) => {
    if (url === '/api/session') return Response.json({session:'new-session',accessToken:'test'});
    if (options.headers.Authorization === 'Bearer old-session') {
      return new Promise(resolve => { finishOldRead = resolve; });
    }
    assert.equal(options.headers.Authorization, 'Bearer new-session');
    return Response.json({...app.snapshot,observedAt:2});
  };
  const oldRead = app.refresh();
  await Promise.resolve();
  app.invalidateConnection();
  await Promise.all([app.start(), app.start()]);
  assert.equal(authorizations, 1);
  finishOldRead(Response.json({message:'expired'}, {status:401}));
  await oldRead;
  assert.equal(app.getView().online, true);
  assert.equal(app.getView().needsReconnect, false);
  assert.equal(app.getView().notice.text, '');
} finally {
  globalThis.fetch = originalFetch;
  if (originalLocation) Object.defineProperty(globalThis, 'location', originalLocation);
  else delete globalThis.location;
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else delete globalThis.document;
  clearTimeout(app.timer);
  clearTimeout(app.healthTimer);
  clearTimeout(app.noticeTimer);
}
