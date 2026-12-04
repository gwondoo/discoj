"""Real HTTP client against a local stateful Google/YouTube stand-in.
Response shapes follow the official playlistItems and OAuth token contracts.
"""
import asyncio
import unittest
import tempfile
from pathlib import Path
from unittest.mock import AsyncMock, Mock
from datetime import datetime, timezone, timedelta
from discoj.quota import QuotaState
from aiohttp import web, ClientSession, ClientTimeout
from aiohttp.test_utils import TestServer
from discoj.youtube import YouTube, PlaylistError
from discoj.playlist import Playlist, video_id
from discoj.bot import MusicBot, PlaylistView, DeleteConfirmation


class PlaylistTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.items = []
        self.calls = []
        self.error = None
        self.auth_calls = 0
        self.insert_count = 0
        app = web.Application()
        app.router.add_post('/token', self.token)
        app.router.add_route('*', '/youtube/v3/playlistItems', self.handle)
        self.server = TestServer(app)
        await self.server.start_server()
        self.http = ClientSession(timeout=ClientTimeout(total=2))
        self.youtube = YouTube(self.http, 'playlist', 'client', 'secret', 'refresh',
            str(self.server.make_url('/youtube/v3')), str(self.server.make_url('/token')))
        self.playlist = Playlist(self.youtube, limit=90)

    async def asyncTearDown(self):
        await self.http.close()
        await self.server.close()

    async def token(self, request):
        self.auth_calls += 1
        self.assertEqual((await request.post())['grant_type'], 'refresh_token')
        return web.json_response({'access_token':'test-only-token', 'expires_in':3600})

    async def handle(self, request):
        self.calls.append(request.method)
        self.assertEqual(request.headers.get('Authorization'), 'Bearer test-only-token')
        if self.error:
            status, reason = self.error
            return web.json_response({'error':{'errors':[{'reason':reason}]}}, status=status)
        if request.method == 'GET':
            self.assertEqual(request.query['playlistId'], 'playlist')
            offset = int(request.query.get('pageToken', '0'))
            result = {'items':self.items[offset:offset+50]}
            if offset+50 < len(self.items):
                result['nextPageToken'] = str(offset+50)
            return web.json_response(result)
        if request.method == 'POST':
            body = await request.json()
            self.assertEqual(body['snippet']['playlistId'], 'playlist')
            self.insert_count += 1
            item = {'id':f'item-{self.insert_count}', 'snippet':{'title':'Test track', 'resourceId':body['snippet']['resourceId']}}
            self.items.append(item)
            return web.json_response(item)
        if request.method == 'DELETE':
            self.items = [x for x in self.items if x['id'] != request.query['id']]
            return web.Response(status=204)
        if request.method == 'PUT':
            body = await request.json()
            self.assertEqual(request.query['part'], 'snippet')
            index = next(i for i, item in enumerate(self.items) if item['id'] == body['id'])
            item = self.items.pop(index)
            self.assertEqual(body['snippet']['playlistId'], 'playlist')
            self.assertEqual(body['snippet']['resourceId'],
                             {**item['snippet']['resourceId'], 'kind': 'youtube#video'})
            self.items.insert(body['snippet']['position'], item)
            return web.json_response(item)
        return web.Response(status=501)

    async def test_add_duplicate_delete_and_permissions(self):
        results = await asyncio.gather(*(self.playlist.add('https://youtu.be/12345678901', i) for i in range(5)), return_exceptions=True)
        self.assertEqual(sum(type(x) is int for x in results), 1)
        self.assertEqual(self.calls.count('POST'), 1)
        await self.playlist.delete(1)
        self.assertEqual(await self.playlist.list(), [])
        self.assertEqual(self.auth_calls, 1)

    async def test_pagination_external_items_restart_and_limit(self):
        self.items = [{'id':f'old-{i}', 'snippet':{'title':str(i), 'resourceId':{'videoId':f'{i:011d}'}}} for i in range(90)]
        self.assertEqual(len(await self.playlist.list()), 90)
        with self.assertRaises(PlaylistError):
            await self.playlist.add('https://youtu.be/abcdefghijk', 1)
        await self.playlist.delete(1)
        self.assertEqual(len(self.items), 89)

    async def test_quota_circuit_breaker_and_permission_error(self):
        self.error = (403, 'quotaExceeded')
        with self.assertRaises(PlaylistError):
            await self.playlist.list()
        count = len(self.calls)
        with self.assertRaises(PlaylistError):
            await self.playlist.list()
        self.assertEqual(len(self.calls), count)
        self.youtube.quota.until = None
        self.error = (403, 'forbidden')
        with self.assertRaises(PlaylistError):
            await self.playlist.list()
        self.assertIsNone(self.youtube.quota.until)

    async def test_duplicate_when_youtube_list_lags(self):
        await self.playlist.add('https://youtu.be/12345678901', 1)
        self.items = []  # Successful insert is not visible to the next list request yet.
        with self.assertRaises(PlaylistError):
            await self.playlist.add('https://youtu.be/12345678901', 1)
        self.assertEqual(self.calls.count('POST'), 1)

    async def test_ambiguous_write_not_retried(self):
        self.error = (500, 'backendError')
        with self.assertRaises(PlaylistError):
            await self.youtube.insert('12345678901')
        self.assertEqual(self.calls, ['POST'])

    async def test_unconfigured_and_commands(self):
        self.youtube.credentials['refresh_token'] = ''
        with self.assertRaises(PlaylistError):
            await self.playlist.list()
        self.assertEqual(self.calls, [])
        bot = MusicBot(self.playlist, 1, 2, set())
        self.assertEqual({x.name for x in bot.tree.get_commands()}, {'추가','목록','삭제','현재곡','컨트롤'})
        for command in bot.tree.get_commands():
            command.to_dict(bot.tree)
        await bot.close()

    async def test_numbers_survive_restart_and_are_not_reused(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'numbers.json'
            playlist = Playlist(self.youtube, numbers_path=path)
            one = await playlist.add('https://youtu.be/12345678901', 1)
            two = await playlist.add('https://youtu.be/abcdefghijk', 1)
            three = await playlist.add('https://youtu.be/ABCDEFGHIJK', 1)
            self.assertEqual((one, two, three), (1, 2, 3))
            await playlist.delete(two)
            playlist = Playlist(self.youtube, numbers_path=path)
            four = await playlist.add('https://youtu.be/98765432109', 1)
            self.assertEqual(four, 4)
            self.assertEqual([item['number'] for item in await playlist.list()], [1, 3, 4])
            with self.assertRaises(PlaylistError):
                await playlist.delete(two)
            self.assertEqual(self.calls.count('DELETE'), 1)
            # Entries from previous runs remain deletable without any role check.
            await playlist.delete(one)

    async def test_listing_is_private_with_titles_and_link(self):
        await self.playlist.add('https://youtu.be/12345678901', 1)
        bot = MusicBot(self.playlist, 1, 2, set())
        interaction = Mock()
        interaction.response.defer = AsyncMock()
        interaction.followup.send = AsyncMock()
        await bot.tree.get_command('목록').callback(interaction)
        interaction.response.defer.assert_awaited_once_with(ephemeral=True, thinking=True)
        args, kwargs = interaction.followup.send.call_args
        self.assertTrue(kwargs['ephemeral'])
        self.assertIn('`1` · Test track', args[0])
        self.assertEqual(kwargs['view'].children[-1].url, self.youtube.url)
        view = PlaylistView([{'number':i+1, 'title':'영상 제목'} for i in range(21)], self.youtube.url)
        self.assertIn('1/5페이지', view.content())
        interaction.response.edit_message = AsyncMock()
        await view.next_page.callback(interaction)
        self.assertIn('`6` · 영상 제목', view.content())
        self.assertNotIn('`1` ·', view.content())
        await bot.close()

    def interaction(self):
        interaction = Mock()
        interaction.user.id = 7
        interaction.response.defer = AsyncMock()
        interaction.response.send_message = AsyncMock()
        interaction.followup.send = AsyncMock()
        interaction.edit_original_response = AsyncMock()
        return interaction

    async def test_delete_requires_confirmation_and_only_once(self):
        number = await self.playlist.add('https://youtu.be/12345678901', 7)
        bot = MusicBot(self.playlist, 1, 2, set())
        interaction = self.interaction()
        await bot.tree.get_command('삭제').callback(interaction, number)
        self.assertNotIn('DELETE', self.calls)
        args, kwargs = interaction.followup.send.call_args
        self.assertIn('Test track', args[0])
        self.assertTrue(kwargs['ephemeral'])
        view = kwargs['view']
        other = self.interaction()
        other.user.id = 99
        self.assertFalse(await view.interaction_check(other))
        await asyncio.gather(view.confirm.callback(self.interaction()), view.confirm.callback(self.interaction()))
        self.assertEqual(self.calls.count('DELETE'), 1)
        await bot.close()

    async def test_cancel_and_already_removed_confirmation(self):
        number = await self.playlist.add('https://youtu.be/12345678901', 7)
        item = await self.playlist.find(number)
        view = DeleteConfirmation(self.playlist, item, 7)
        interaction = self.interaction()
        await view.cancel.callback(interaction)
        await view.confirm.callback(interaction)
        self.assertNotIn('DELETE', self.calls)
        view = DeleteConfirmation(self.playlist, item, 7)
        self.items = []
        self.playlist.recent_additions.clear()  # External removal after the write has settled.
        await view.confirm.callback(interaction)
        self.assertNotIn('DELETE', self.calls)
        self.assertIn('이미 삭제', interaction.edit_original_response.call_args.kwargs['content'])

    async def test_autocomplete_matches_title_and_number_without_repeated_reads(self):
        await self.playlist.add('https://youtu.be/12345678901', 7)
        self.assertEqual((await self.playlist.choices('track'))[0]['number'], 1)
        calls = len(self.calls)
        self.assertEqual((await self.playlist.choices('1'))[0]['title'], 'Test track')
        self.assertEqual(await self.playlist.choices('missing'), [])
        self.assertEqual(len(self.calls), calls)
        bot = MusicBot(self.playlist, 1, 2, set())
        interaction = self.interaction()
        interaction.guild_id, interaction.channel_id = 1, 2
        choices = await bot.tree.get_command('삭제')._params['번호'].autocomplete(interaction, 'track')
        self.assertEqual(choices[0].value, 1)
        self.assertIn('Test track', choices[0].name)
        await bot.close()

    async def test_refresh_edits_same_message_and_clamps_page(self):
        items = [{'id':str(i), 'number':i+1, 'title':'Old'} for i in range(12)]
        view = PlaylistView(items, self.youtube.url, self.playlist)
        view.page = 2
        interaction = self.interaction()
        await view.refresh.callback(interaction)
        self.assertEqual(view.page, 0)
        self.assertEqual(view.pages, 1)
        self.assertIn('0곡', interaction.edit_original_response.call_args.kwargs['content'])
        interaction.followup.send.assert_not_called()
        self.error = (403, 'quotaExceeded')
        await view.refresh.callback(interaction)
        self.assertIn('API 한도', interaction.edit_original_response.call_args.kwargs['content'])
        self.assertEqual(view.children[-1].url, self.youtube.url)

    async def test_quota_persists_restart_and_expires_at_pacific_midnight(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'quota.json'
            self.youtube.quota = QuotaState(path)
            self.error = (403, 'quotaExceeded')
            with self.assertRaises(PlaylistError):
                await self.playlist.list()
            calls = len(self.calls)
            self.youtube.quota = QuotaState(path)
            for action in (self.youtube.items(), self.youtube.insert('12345678901'), self.youtube.remove('old')):
                with self.assertRaises(PlaylistError):
                    await action
            self.assertEqual(len(self.calls), calls)
            until = self.youtube.quota.until
            self.error = None
            self.youtube.quota.now = lambda: until
            await self.playlist.list()
            self.assertIsNone(QuotaState(path).until)
            # The next local midnight spans 23/25 hours on DST transition days.
            for start, hours in [('2026-03-08T08:00:00+00:00', 23), ('2026-11-01T07:00:00+00:00', 25)]:
                now = datetime.fromisoformat(start)
                quota = QuotaState(now=lambda: now)
                quota.block()
                self.assertEqual(quota.until.astimezone(timezone.utc) - now, timedelta(hours=hours))

    async def test_browser_queue_survives_delayed_reads_and_delete(self):
        number = await self.playlist.add('https://youtu.be/12345678901', 7)
        original = list(self.items)
        self.items = []  # Simulate delayed reads after a successful insert.
        self.assertEqual((await self.playlist.list())[0]['number'], number)
        calls = len(self.calls)
        self.assertEqual((await self.playlist.browser_queue())[0]['title'], 'Test track')
        self.assertEqual(len(self.calls), calls)  # Browser polling uses no YouTube API.
        await self.playlist.delete(number)
        self.items = original  # Simulate delayed reads after a successful delete.
        self.assertEqual(await self.playlist.list(), [])
        self.assertEqual(await self.playlist.browser_queue(), [])

    async def test_pending_insert_counts_towards_limit(self):
        self.playlist.limit = 1
        await self.playlist.add('https://youtu.be/12345678901', 7)
        self.items = []
        with self.assertRaises(PlaylistError):
            await self.playlist.add('https://youtu.be/abcdefghijk', 7)
        self.assertEqual(self.calls.count('POST'), 1)

    async def test_move_preserves_numbers_and_publishes_order_while_youtube_read_lags(self):
        self.items = [{'id':str(i), 'snippet':{'title':str(i), 'resourceId':{'videoId':f'{i:011d}'}}}
                      for i in range(3)]
        original = list(self.items)
        before = await self.playlist.list()
        first, second, third = [item['number'] for item in before]
        await self.playlist.move(first, third)
        self.assertEqual([item['id'] for item in self.items], ['1', '2', '0'])
        self.assertEqual([item['number'] for item in await self.playlist.browser_queue()], [second, third, first])
        moved = self.items
        self.items = original
        self.assertEqual([item['number'] for item in await self.playlist.list()], [second, third, first])
        with self.assertRaises(PlaylistError):
            await self.playlist.move(first, second)
        self.assertEqual(self.calls.count('PUT'), 1)
        self.items = moved
        await self.playlist.move(first, second)
        self.assertEqual([item['id'] for item in self.items], ['0', '1', '2'])

    async def test_invalid_links(self):
        for link in ('https://evil.test/watch?v=12345678901', 'https://youtube.com/playlist?list=x', 'file:///12345678901'):
            with self.assertRaises(PlaylistError):
                video_id(link)
        self.assertEqual(video_id('https://youtu.be/12345678901?t=12'), '12345678901')
