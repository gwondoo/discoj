import type {Discoj} from './discoj.ts';
import type {Snapshot} from './lib/types.ts';

// Dev-only sample data (`npm run dev`, then open /?preview, or =paused, =loading, =waiting).
// Add &sky=morning|day|evening|night, &crowd=0..7, &toast or &error to check those looks.
// Progress: &progress=short|live|ad|unknown (default a 2:28:24 video at 24:15), &seekfail to see a failed seek.
const titles = [
  // Decorated letters and a three-line title check NFKC display and the two-line clamp.
  '𝐏𝐥𝐚𝐲𝐥𝐢𝐬𝐭 우리 모두가 사랑한 재즈 피아니스트 빌에반스 | Bill Evans, A Jazz Pianist Loved by All of Us 🎹',
  'IU 아이유 - Love wins all MV',
  'DAY6 (데이식스) "한 페이지가 될 수 있게" Lyric Video',
  '[Playlist] 도파민이 필요할 땐 이 노동요를 들어주세요🔥🔥🔥 | 하루종일 틀어놔도 질리지 않는 둠칫한 국내 플레이리스트 | 작업할 때 듣는 음악',
  "aespa 에스파 'Supernova' MV",
  '잔나비 - 주저하는 연인들을 위해',
  'Official髭男dism - Pretender［Official Video］',
  'HYUKOH (혁오) - TOMBOY',
];

export function showPreview(app: Discoj) {
  const mode = new URLSearchParams(location.search).get('preview');
  // Two real thumbnails, one missing video (grey placeholder) and the rest without an ID, to show every jacket state.
  const previewIds = ['dQw4w9WgXcQ', 'jNQXAC9IVRw', 'AAAAAAAAAAA'];
  const names = ['도', '민지', '하늘', 'Jun', '소라', '태오', '유나'];
  // Requesters rotate through the crowd; every fourth song is from someone who isn't here (no name).
  const items = titles.map((title, index) => ({number: index + 1, title, url: `https://www.youtube.com/watch?v=${previewIds[index] ?? 'preview' + index}`,
    requestedBy: index % 4 === 3 ? {id: '9' + index} : {id: String(index % names.length), name: names[index % names.length]}}));
  const snapshot: Snapshot = {
    items, playlistUrl: 'https://www.youtube.com/playlist?list=preview',
    current: mode === 'waiting' ? null : {...items[1], state: mode === 'paused' ? 'paused' : 'playing', volume: 70, repeatMode: new URLSearchParams(location.search).has('one') ? 'one' : 'all', ...sampleProgress()},
  };
  app.preview(snapshot, mode === 'loading' ? items[4] : undefined);
  const params = new URLSearchParams(location.search);
  app.previewCrowd(names.slice(0, Number(params.get('crowd') ?? 5)).map((name, index) => ({id: String(index), name, avatar: null})));
  if (params.has('toast')) app.previewNotice('신청곡 받았어요! 레코드 상자에 넣었어요.', false, true);
  if (params.has('react')) app.previewReaction('IU 아이유 - Love wins all MV');
  // Reports arrive every 3 seconds, like the live stream, so dragging can be checked against updates.
  setInterval(() => app.previewReport(), 3000);
  if (params.has('error')) app.previewNotice('재생 탭이 응답하지 않아요. Mac mini를 확인해주세요.', true);
  if (params.has('delete')) app.askDelete(items[1]);
  if (params.has('reconnect')) app.previewReconnect();
}

function sampleProgress() {
  const kind = new URLSearchParams(location.search).get('progress');
  const positionAt = Date.now();
  if (kind === 'live') return {position: 3600, duration: null, positionAt, live: true};
  if (kind === 'ad') return {position: 4, duration: 15, positionAt, ad: true};
  if (kind === 'unknown') return {position: 30, duration: null, positionAt};
  if (kind === 'short') return {position: 75, duration: 214, positionAt};
  return {position: 1455, duration: 8904, positionAt};
}
