import assert from 'node:assert/strict';
import {playbackStatus, offline, sceneOf} from '../activity/src/lib/playback-status.ts';
const playing = {state:'playing'}, paused = {state:'paused'}, base = {authenticated:true, online:true};
assert.equal(playbackStatus({...base, authenticated:false, current:null}), 'connecting');
assert.equal(playbackStatus({...base, authenticated:false, needsReconnect:true, current:playing}), 'error');
assert.equal(playbackStatus({...base, online:false, current:playing}), 'disconnected');
assert.equal(playbackStatus({...base, current:playing, loading:{title:'next'}}), 'buffering');
assert.equal(playbackStatus({...base, current:null, items:[{}]}), 'needs-host');
assert.equal(playbackStatus({...base, current:null}), 'needs-host');
assert.equal(playbackStatus({...base, current:null, items:[]}), 'empty');
assert.equal(playbackStatus({...base, current:playing, items:[]}), 'playing');
assert.equal(playbackStatus({...base, current:paused}), 'paused');
assert.deepEqual(['connecting','error','disconnected','buffering','needs-host','empty','playing','paused'].map(offline),
  [true,true,true,false,false,false,false,false]);
assert.deepEqual(['disconnected','buffering','needs-host','empty','playing','paused'].map(sceneOf),
  ['waiting','loading','waiting','waiting','playing','paused']);
console.log('Screen status tests passed: one status per connection and playback case');
