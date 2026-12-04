# Activity API

The Activity uses the same `Playback` and in-memory playlist as the Discord
commands. The public nginx service forwards only `/api/` to port 18768.
Extension routes on port 18766 are never forwarded.

| Request | Authentication | Response |
| --- | --- | --- |
| `POST /api/session` `{code}` | Discord authorization code, `identify` scope | `{session, accessToken}` |
| `GET /api/state` | `Authorization: Bearer <session>` | `{current, observedAt, items, playlistUrl}` |
| `GET /api/playback-events` | Same session | NDJSON stream of playback state and heartbeats |
| `POST /api/control` `{action, value?, requestId}` | Same session | `{ok, message}` |
| `POST /api/add` `{link, requestId}` | Same session | `{ok, message, number?}` |
| `POST /api/delete` `{number, requestId}` | Same session | `{ok, message}` |
| `POST /api/move` `{number, targetNumber, requestId}` | Same session | `{ok, message}` |

`current` is null when the tab reports unavailable or its last report is older
than 45 seconds. Otherwise it includes `title`, canonical YouTube `url`, `state`
(`playing` or `paused`), integer `volume` (0–100), `repeatMode`, and the progress
fields below. Queue items contain `number`, `title`, and canonical YouTube `url`.
State requests use the playlist's in-memory browser queue after its initial load.

Supported control actions are `previous`, `next`, `play`, `pause`, `volume`,
`select`, `repeat`, and `seek`.
`volume` accepts `value` (integer 0–100); `select` accepts a positive stable track
number. The server resolves it from the memory queue to a video ID, then the
extension fetches a fresh snapshot and validates the item still exists before
navigating. Selection works even when the current video is outside the playlist.
The new video opens with the public playlist ID, enabling normal sequencing and
whole-playlist repeat. The result acknowledges the navigation request; playback
reports determine the displayed current title/state.

`/api/add` accepts only YouTube video URLs. It shares the existing Discord add
command's validation, duplicate prevention, capacity and quota handling. It never
calls playback controls or changes the current tab. Adds use YouTube API quota;
selection uses the memory queue and extension. The same request ID does not
repeat an add, including after an ambiguous result. Check the list before
submitting a new request after a timeout.

Generate a fresh random UUID for each new `requestId`. Within the same session,
reusing an ID with the same payload returns its original result without repeating
the browser command, including failures. Never retry a timed-out relative
command with a new ID. Commands are serialized with the existing Discord
control panel. A disconnected tab or missing acknowledgement produces
`{ok:false,message}`. Acknowledgements have the existing 12-second deadline.

The server exchanges codes with Discord using its private client secret,
fetches the authenticated user, and checks membership and channel visibility
for the configured guild/channel. Excluded users are rejected. On an authenticated
request, permissions are rechecked if more than 60 seconds have passed since the
last check. Activity sessions stay in browser and server memory and last up to
eight hours, capped by the Discord access token lifetime. Reconnect after the
session expires or the server restarts. The server returns the OAuth access token
for the SDK authenticate call and uses the separate session token for API requests.

Errors use JSON `{message}`: 400 invalid input, 401 expired/invalid auth,
403 no channel access, 409 reused ID with different content, 429 excessive
requests, 503 Discord/bot/playlist unavailable. Responses are `no-store`;
there is no cross-origin CORS access or cookie authentication.

`POST /api/delete` takes `{number, requestId}` with the same authenticated
session. It uses the stable positive track number, never a displayed row
position. The Activity hides numbers and shows a title confirmation dialog
before submitting. Cancel/Escape makes no delete request. A refresh while the
dialog is open cannot retarget it to another song. Everyone with channel access
can delete, matching `/삭제`. The existing playlist delete path enforces quota,
removes the item from the shared memory queue, and preserves current playback.
Duplicate request IDs return the original result without repeating the write.

`POST /api/move` requires two positive stable track numbers. It moves the
source item to the position currently occupied by the target, shifting the
intervening items. Missing tracks or a previous move that YouTube has yet to
reflect return `{ok:false,message}`. Identical source and target numbers
succeed without a write if the item exists. The playlist must use manual
sorting in YouTube. The server serializes the move with adds and deletes,
updates the shared queue after the YouTube write succeeds, and leaves
current playback running.

### GET /api/playback-events

기존 Activity Bearer 세션으로 인증하는 NDJSON 스트림입니다. 연결 직후와 공개 재생 상태 변경 시에만 `{current, observedAt}`를 보내며 `current`는 `/api/state`와 동일한 공개 재생 정보입니다. `observedAt`은 서버의 단조 증가 밀리초 값이며, 클라이언트는 이전 상태가 최신 재생 상태를 덮어쓰지 않도록 비교합니다. `/api/state`도 같은 필드를 제공합니다. 변경이 없으면 15초마다 `{heartbeat:true}`를 보냅니다. 약 55초마다 연결을 마치므로 클라이언트가 재접속해야 하며 재접속 시 세션·멤버 권한을 확인합니다. 이 경로는 재생목록 조회나 YouTube API를 호출하지 않습니다.

스트림 연결이 정상일 때 목록 갱신은 `GET /api/state?queueOnly=1`을 사용해 `current`와 `observedAt`을 중복 전송하지 않습니다. 스트림이 끊기면 전체 상태 조회로 복구합니다. 서버는 250ms 간격으로 메모리의 공개 상태만 비교하며, 브라우저의 동일 상태 보고는 변경 이벤트로 보내지 않습니다.

### Repeat mode
`current.repeatMode` is `all` (default) or `one`, reported by the selected extension tab and shared by state and playback events. `POST /api/control` accepts `{action:"repeat",value:"all"|"one",requestId}`. The extension persists the confirmed mode locally and applies the media loop flag without seeking, playing, pausing, or navigating. Manual next/previous/select remain unchanged. No YouTube Data API calls are made.

### Progress and seek
The selected tab reports `position` (seconds), finite positive `duration` or null, `live`, and `ad`. The bridge stamps `positionAt` with server epoch milliseconds. State and playback events expose these fields to all viewers; UI extrapolates between the existing 5-second reports. `seek` accepts a finite nonnegative `value` in seconds within duration. Live/ads/unknown duration and unseekable ranges are rejected. Commands retain the video/session fence, serialization and idempotency. Seeking changes only currentTime and preserves paused/playing state; no YouTube Data API requests.

## On-demand playback recovery

`POST /api/control` with `action: "play"` recovers the shared browser connection when needed. A fresh playing state is an idempotent success. The authenticated extension push channel `ws://127.0.0.1:18766/events` receives a first-message bearer secret (never a URL parameter), `recover` commands, and `controlReady` notifications. Extension acknowledgements use the matching recovery request ID. Heartbeats do not inspect or recover tabs.

If the extension socket is absent, the bot calls the host-only `POST http://host.docker.internal:18769/ensure` with a separate server bearer token. The fixed macOS launcher opens the company Chrome profile without a URL; the extension reuses a suitable tab or creates one public playlist watch tab. Concurrent play controls are serialized and tab creation is single-flight. Recovery waits up to 12 seconds for the socket and 18 seconds for tab readiness, followed by the existing 12-second control acknowledgement. Activity control requests allow 45 seconds and nginx allows 50 seconds. Errors do not report successful playback.
