import asyncio
import json
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from aiohttp import ClientSession, web
from aiohttp.test_utils import TestServer
from discoj.activity import Activity
from discoj.playback import Playback


class ActivityTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.now = 100
        self.oauth_status = 200
        self.oauth_expiry = 86400
        self.calls = []
        async def oauth(request):
            data = await request.post()
            self.calls.append(('token', dict(data)))
            if self.oauth_status != 200:
                return web.Response(status=self.oauth_status, text='upstream private error')
            if data.get('code') != 'valid-code' or data.get('client_secret') != 'private-secret':
                return web.json_response({'error': 'invalid_grant'}, status=400)
            return web.json_response({'access_token': 'discord-access', 'expires_in': self.oauth_expiry, 'scope': 'identify', 'token_type': 'Bearer'})
        async def identity(request):
            self.assertEqual(request.headers.get('Authorization'), 'Bearer discord-access')
            self.calls.append(('identity', None))
            return web.json_response({'id': '123', 'username': 'member'})
        upstream = web.Application()
        upstream.router.add_post('/oauth2/token', oauth)
        upstream.router.add_get('/users/@me', identity)
        self.upstream = TestServer(upstream)
        await self.upstream.start_server()
        self.http = ClientSession()
        self.channel = Mock()
        self.channel.permissions_for.return_value = SimpleNamespace(view_channel=True)
        self.guild = Mock()
        self.guild.get_channel.return_value = self.channel
        self.guild.fetch_member = AsyncMock(return_value=object())
        self.bot = SimpleNamespace(guild_id=1, channel_id=2, excluded=set(), get_guild=lambda _: self.guild)
        self.playlist = SimpleNamespace(browser_queue=AsyncMock(return_value=[
            {'id': 'private-item-id', 'number': 15, 'title': '<script>song</script>', 'video_id': '12345678901'}]),
            youtube=SimpleNamespace(url='https://www.youtube.com/playlist?list=test'))
        self.playback = Playback('private-extension-token', clock=lambda: self.now, playlist=self.playlist)
        self.playback.data = {'title': 'Current', 'url': 'https://www.youtube.com/watch?v=12345678901',
                              'state': 'playing', 'volume': 100, 'session': 'private-browser-session'}
        self.playback.updated = self.now
        self.activity = Activity(self.playback, self.bot, self.http, 'client', 'private-secret',
                                 discord_api=str(self.upstream.make_url('')).rstrip('/'), clock=lambda: self.now)
        self.server = TestServer(self.activity.app())
        await self.server.start_server()

    async def asyncTearDown(self):
        await self.server.close()
        await self.http.close()
        await self.upstream.close()

    async def login(self):
        async with self.http.post(self.server.make_url('/api/session'), json={'code': 'valid-code'}) as response:
            self.assertEqual(response.status, 200)
            data = await response.json()
        return {'Authorization': 'Bearer ' + data['session']}

    async def test_two_viewers_follow_shared_playback_without_youtube_reads(self):
        first_headers, second_headers = await self.login(), await self.login()
        async with self.http.get(self.server.make_url('/api/playback-events'), headers=first_headers) as first, \
                   self.http.get(self.server.make_url('/api/playback-events'), headers=second_headers) as second:
            async def read(response):
                return json.loads(await asyncio.wait_for(response.content.readline(), 3))
            for state in await asyncio.gather(read(first), read(second)):
                self.assertEqual(state['current']['state'], 'playing')
                self.assertNotIn('private-browser-session', str(state))
            self.playback.data = {**self.playback.data, 'state': 'paused', 'volume': 40}
            states = await asyncio.gather(read(first), read(second))
            for state in states:
                self.assertEqual(state['current']['state'], 'paused')
                self.assertEqual(state['current']['volume'], 40)
            self.playback.data = {**self.playback.data, 'state': 'playing'}
            for state in await asyncio.gather(read(first), read(second)):
                self.assertEqual(state['current']['state'], 'playing')
            self.now += 46
            for state in await asyncio.gather(read(first), read(second)):
                self.assertIsNone(state['current'])
        self.playlist.browser_queue.assert_not_awaited()
        async with self.http.get(self.server.make_url('/api/playback-events')) as response:
            self.assertEqual(response.status, 401)

    async def test_stream_sends_changes_only_heartbeat_and_reconnect_snapshot(self):
        self.activity.stream_tick = 0.01
        self.activity.stream_heartbeat = 0.08
        self.activity.stream_duration = 0.2
        headers = await self.login()
        async with self.http.get(self.server.make_url('/api/playback-events'), headers=headers) as response:
            first = json.loads(await response.content.readline())
            self.assertEqual(first['current']['state'], 'playing')
            # A normal browser heartbeat updates freshness, not public state.
            self.playback.updated = self.now
            heartbeat = json.loads(await response.content.readline())
            self.assertEqual(heartbeat, {'heartbeat': True})
            self.playback.data = {**self.playback.data, 'state': 'paused'}
            changed = json.loads(await response.content.readline())
            self.assertEqual(changed['current']['state'], 'paused')
        async with self.http.get(self.server.make_url('/api/playback-events'), headers=headers) as response:
            latest = json.loads(await response.content.readline())
            self.assertEqual(latest['current']['state'], 'paused')
        async with self.http.get(self.server.make_url('/api/state?queueOnly=1'), headers=headers) as response:
            data = await response.json()
            self.assertIn('items', data)
            self.assertNotIn('current', data)
            self.assertNotIn('observedAt', data)

    async def test_authentication_state_and_revoked_channel_access(self):
        async with self.http.get(self.server.make_url('/api/state')) as response:
            self.assertEqual(response.status, 401)
        headers = await self.login()
        async with self.http.get(self.server.make_url('/api/state'), headers=headers) as response:
            self.assertEqual(response.status, 200)
            data = await response.json()
            self.assertEqual(data['items'][0]['number'], 15)
            self.assertEqual(data['current']['volume'], 100)
            text = str(data)
            for private in ('private-extension-token', 'private-browser-session', 'private-item-id', 'discord-access'):
                self.assertNotIn(private, text)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
        self.assertEqual([c[0] for c in self.calls], ['token', 'identity'])
        self.channel.permissions_for.return_value.view_channel = False
        self.now += 61
        async with self.http.get(self.server.make_url('/api/state'), headers=headers) as response:
            self.assertEqual(response.status, 403)

    async def test_reject_nonmembers_invalid_codes_and_discord_outage(self):
        self.channel.permissions_for.return_value.view_channel = False
        async with self.http.post(self.server.make_url('/api/session'), json={'code': 'valid-code'}) as response:
            self.assertEqual(response.status, 403)
        self.assertEqual(self.activity.sessions, {})
        async with self.http.post(self.server.make_url('/api/session'), json={'code': 'bad-code'}) as response:
            self.assertEqual(response.status, 401)
        self.oauth_status = 503
        async with self.http.post(self.server.make_url('/api/session'), json={'code': 'valid-code'}) as response:
            self.assertEqual(response.status, 503)
            self.assertNotIn('private', await response.text())

    async def test_control_round_trip_and_no_duplicate_replay(self):
        headers = await self.login()
        command = {'action': 'volume', 'value': 100, 'requestId': 'request-123'}
        task = asyncio.create_task(self.http.post(self.server.make_url('/api/control'), headers=headers, json=command))
        for _ in range(100):
            if self.playback.pending:
                break
            await asyncio.sleep(.001)
        pending = self.playback.pending
        self.assertIsNotNone(pending)
        pending['future'].set_result({'ok': True, 'message': '음량 적용'})
        response = await task
        self.assertEqual((await response.json())['message'], '음량 적용')
        response.release()
        self.assertIsNone(self.playback.pending)
        async with self.http.post(self.server.make_url('/api/control'), headers=headers, json=command) as response:
            self.assertTrue((await response.json())['ok'])
        self.assertIsNone(self.playback.pending)
        async with self.http.post(self.server.make_url('/api/control'), headers=headers,
                                  json=dict(command, value=20)) as response:
            self.assertEqual(response.status, 409)
        async with self.http.post(self.server.make_url('/api/control'), headers=headers,
                                  json=dict(command, requestId='request-456', value=101)) as response:
            self.assertEqual(response.status, 400)

    async def test_expiry_and_disconnected_playback(self):
        headers = await self.login()
        self.playback.data = None
        async with self.http.post(self.server.make_url('/api/control'), headers=headers,
            json={'action': 'next', 'requestId': 'request-next'}) as response:
            data = await response.json()
            self.assertFalse(data['ok'])
            self.assertIn('확장', data['message'])
        self.now += 8 * 60 * 60 - 1
        async with self.http.get(self.server.make_url('/api/state'), headers=headers) as response:
            self.assertEqual(response.status, 200)
        self.now += 1
        async with self.http.get(self.server.make_url('/api/state'), headers=headers) as response:
            self.assertEqual(response.status, 401)

    async def test_session_does_not_outlive_shorter_discord_token(self):
        self.oauth_expiry = 7200
        headers = await self.login()
        self.now += 7200
        async with self.http.get(self.server.make_url('/api/state'), headers=headers) as response:
            self.assertEqual(response.status, 401)

    async def test_all_controls_reach_authenticated_extension_bridge(self):
        headers = await self.login()
        bridge = TestServer(self.playback.app())
        await bridge.start_server()
        extension_auth = {'Authorization': 'Bearer private-extension-token'}
        try:
            for index, action in enumerate(('previous', 'next', 'play', 'pause', 'volume', 'select', 'seek')):
                self.now += 2
                body = {'action': action, 'requestId': f'control-{index}'}
                if action == 'play':
                    self.playback.data['state'] = 'paused'
                if action == 'volume':
                    body['value'] = 71
                if action == 'select':
                    body['value'] = 15
                if action == 'seek':
                    self.playback.data['duration'] = 900
                    body['value'] = 123.5
                task = asyncio.create_task(self.http.post(self.server.make_url('/api/control'), headers=headers, json=body))
                command = None
                for _ in range(100):
                    async with self.http.get(bridge.make_url('/control?session=private-browser-session'), headers=extension_auth) as response:
                        if response.status == 200:
                            command = await response.json()
                            break
                    await asyncio.sleep(.001)
                self.assertIsNotNone(command)
                self.assertEqual(command['action'], action)
                self.assertEqual(command['value'], '12345678901' if action == 'select' else body.get('value'))
                async with self.http.post(bridge.make_url('/control/ack'), headers=extension_auth, json={
                    'id': command['id'], 'session': command['session'], 'result': {'ok': True, 'message': action + ' applied'}}) as response:
                    self.assertEqual(response.status, 204)
                response = await task
                self.assertEqual((await response.json())['message'], action + ' applied')
                response.release()
        finally:
            await bridge.close()

    async def test_add_is_authenticated_idempotent_and_does_not_control_playback(self):
        self.playlist.add = AsyncMock(return_value=16)
        self.playback.control = AsyncMock()
        current = dict(self.playback.current())
        body = {'link': 'https://youtu.be/abcdefghijk', 'requestId': 'add-request-1'}
        async with self.http.post(self.server.make_url('/api/add'), json=body) as response:
            self.assertEqual(response.status, 401)
        headers = await self.login()
        for _ in range(2):
            async with self.http.post(self.server.make_url('/api/add'), headers=headers, json=body) as response:
                payload = await response.json()
                self.assertEqual(payload['number'], 16)
        self.playlist.add.assert_awaited_once_with('https://www.youtube.com/watch?v=abcdefghijk', 123)
        self.playback.control.assert_not_called()
        self.assertEqual(self.playback.current(), current)
        async with self.http.post(self.server.make_url('/api/add'), headers=headers,
            json=dict(body, link='https://example.com/not-youtube')) as response:
            self.assertEqual(response.status, 400)
        self.now += 2
        from discoj.youtube import PlaylistError
        self.playlist.add.side_effect = PlaylistError('API 한도에 도달했어요.')
        async with self.http.post(self.server.make_url('/api/add'), headers=headers,
            json=dict(body, requestId='add-request-2')) as response:
            self.assertFalse((await response.json())['ok'])
        self.playback.control.assert_not_called()

    async def test_select_deleted_track_never_reaches_the_browser(self):
        headers = await self.login()
        async with self.http.post(self.server.make_url('/api/control'), headers=headers,
            json={'action': 'select', 'value': 999, 'requestId': 'select-missing'}) as response:
            data = await response.json()
            self.assertFalse(data['ok'])
            self.assertIn('없는 곡', data['message'])
        self.assertIsNone(self.playback.pending)

    async def test_move_requires_auth_and_replays_without_changing_playback(self):
        self.playlist.move = AsyncMock()
        self.playback.control = AsyncMock()
        before = dict(self.playback.current())
        url = self.server.make_url('/api/move')
        body = {'number': 15, 'targetNumber': 16, 'requestId': 'move-request-1'}
        async with self.http.post(url, json=body) as response:
            self.assertEqual(response.status, 401)
        headers = await self.login()
        for _ in range(2):
            async with self.http.post(url, headers=headers, json=body) as response:
                self.assertTrue((await response.json())['ok'])
        async with self.http.post(url, headers=headers, json=dict(body, targetNumber=True)) as response:
            self.assertEqual(response.status, 400)
        self.playlist.move.assert_awaited_once_with(15, 16)
        self.playback.control.assert_not_called()
        self.assertEqual(self.playback.current(), before)

    async def test_delete_is_private_idempotent_and_preserves_current_playback(self):
        self.playlist.delete = AsyncMock()
        self.playback.control = AsyncMock()
        before = dict(self.playback.current())
        body = {'number': 15, 'requestId': 'delete-request-1'}
        async with self.http.post(self.server.make_url('/api/delete'), json=body) as response:
            self.assertEqual(response.status, 401)
        self.playlist.delete.assert_not_called()
        headers = await self.login()
        for _ in range(2):
            async with self.http.post(self.server.make_url('/api/delete'), headers=headers, json=body) as response:
                self.assertTrue((await response.json())['ok'])
        self.playlist.delete.assert_awaited_once_with(15)
        self.playback.control.assert_not_called()
        self.assertEqual(self.playback.current(), before)
        async with self.http.post(self.server.make_url('/api/delete'), headers=headers,
            json=dict(body, number=16)) as response:
            self.assertEqual(response.status, 409)
        async with self.http.post(self.server.make_url('/api/delete'), headers=headers,
            json=dict(body, number=True)) as response:
            self.assertEqual(response.status, 400)

    async def test_delete_missing_track_and_quota_error_are_not_success(self):
        from discoj.youtube import PlaylistError
        headers = await self.login()
        self.playlist.delete = AsyncMock(side_effect=PlaylistError('이미 삭제됐거나 없는 번호예요.'))
        async with self.http.post(self.server.make_url('/api/delete'), headers=headers,
            json={'number': 15, 'requestId': 'delete-missing'}) as response:
            data = await response.json()
            self.assertFalse(data['ok'])
            self.assertIn('이미 삭제', data['message'])
        self.now += 2
        self.playlist.delete.side_effect = PlaylistError('API 한도에 도달했어요.')
        async with self.http.post(self.server.make_url('/api/delete'), headers=headers,
            json={'number': 15, 'requestId': 'delete-quota'}) as response:
            self.assertFalse((await response.json())['ok'])
