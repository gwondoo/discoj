# DiscoJ · 디스코제이

Discord에서 팀의 공용 YouTube 재생목록을 관리하는 사내용 봇입니다. 음악은 맥미니의 YouTube 탭에서 재생합니다.

## 사용법

지정된 Discord 채널에서 **디스코제이 열기**를 누르면 현재 곡과 재생목록을 보고, 곡을 신청하거나 재생과 음량을 조절할 수 있습니다. 명령어로도 사용할 수 있습니다.

| 명령어 | 기능 |
| --- | --- |
| `/추가 링크` | YouTube 영상을 재생목록에 추가 |
| `/목록` | 곡 번호와 제목 확인 |
| `/삭제 번호` | 확인 후 재생목록에서 곡 제거 |
| `/현재곡` | 연결된 탭에서 재생 중인 영상 확인 |
| `/컨트롤` | 이전·다음, 재생·일시정지, 음량 조절 |

## 설치

맥미니에 Docker와 Python 3.9 이상을 준비합니다. 처음 설치할 때는 [설정 예시](.env.example)를 `.env`로 복사합니다. Discord 봇 토큰, 서버·채널 ID, YouTube 재생목록 ID와 Google OAuth 클라이언트 정보를 채웁니다. 이미 설정한 `.env`는 그대로 사용하세요.

1. Discord 앱에 `bot`과 `applications.commands` 스코프를 부여하고, 지정 채널에 접근할 수 있게 합니다.
2. Google Cloud에서 YouTube Data API v3를 활성화하고 데스크톱 앱 OAuth 클라이언트를 만듭니다. 아래 인증 도구를 실행해 재생목록 소유 계정으로 승인하면, 도구가 리프레시 토큰을 `.env`에 저장합니다.

   ```sh
   python3 -m venv .venv
   .venv/bin/python -m pip install -r requirements-auth.txt
   .venv/bin/python -m discoj.authorize
   ```

3. Chrome 확장 설치용 폴더를 만들고 봇을 시작합니다.

   ```sh
   .venv/bin/python scripts/prepare_extension.py
   docker compose up -d --build
   ```

4. Chrome의 `chrome://extensions`에서 개발자 모드를 켜고 **압축해제된 확장 프로그램 로드**로 `data/browser-extension`을 선택합니다. 공용 YouTube 재생목록 탭을 열고 확장 메뉴의 **이 탭 연결**을 누릅니다.

Chrome이 닫혀 있을 때 재생 버튼으로 열 수 있도록 설정하려면 `.venv/bin/python scripts/install_host_launcher.py`를 실행하세요.

Discord Activity 빌드와 URL 매핑은 [Activity 설정](activity/README.md)을 따르세요. Docker 재시작 후 임시 Cloudflare 주소가 바뀌면 `bash scripts/copy-activity-url.sh`로 새 호스트 이름을 복사할 수 있습니다.

`.env`와 확장 설치용 폴더에는 인증 정보가 들어 있습니다. Docker의 `discoj_data` 볼륨은 곡 번호와 API 할당량 상태를 보관합니다.

## 테스트

```sh
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m unittest discover -s tests
node --test tests/activity-*.test.mjs tests/extension*.test.cjs
```

[Activity API](docs/activity-api.md) · [서비스 소개](docs/index.md) · [이용 안내](docs/terms.md) · [개인정보처리방침](docs/privacy.md)
