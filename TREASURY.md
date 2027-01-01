# T&B Treasury 운영 안내

기획서 기준 GitHub main d75ee06에 통합했다. 화면은 /systems/treasury, API는 /api/treasury 아래에 있다. 프런트에서 같은 출처의 API를 호출한다. 기존 음성 API의 VITE_VOICE_LEDGER_API_URL은 그대로 사용한다.

## 로컬 실행

Node 24와 npm을 사용한다. 처음에만 프로젝트 루트에서 아래 명령을 실행한다.

```powershell
npm ci
npm --prefix server ci
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

server/.env에 아래 설정을 입력한다. 브라우저에 노출되는 VITE_ 변수에는 비밀값을 넣지 않는다.

| 변수 | 설정 |
|---|---|
| DISCORD_BOT_TOKEN | 기존 음성 기록 봇 토큰 |
| DISCORD_GUILD_ID | 허용할 Discord 서버 ID |
| DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET | 같은 애플리케이션의 OAuth2 Client ID와 Secret |
| TREASURY_ORIGIN | 로컬 http://localhost:5173 또는 실제 프런트 HTTPS 주소. 끝에 / 제외 |
| TREASURY_ADMIN_IDS | 쉼표로 구분한 분쟁 담당자 Discord 사용자 ID. 역할 ID 사용 불가 |
| TREASURY_DB_PATH | 로컬 ./treasury.sqlite, 운영 /data/treasury.sqlite |
| SQLITE_DB_PATH | 기존 음성 DB 경로 유지. 운영 예시 /data/voice-ledger.sqlite |
| ALLOWED_ORIGINS | 기존 음성 API 허용 프런트 주소 |
| PORT | 로컬 4000. 변경하면 vite.config.js 프록시도 수정 |

Discord Developer Portal의 OAuth2 Redirects에 http://localhost:5173/api/treasury/callback 과 실제 프런트의 동일 경로를 등록한다. 봇은 지정 서버에 bot 및 applications.commands 권한으로 설치한다. 기존 음성 기록 권한을 유지한다. 서버 시작 시 길드 명령 /내기를 등록하므로 같은 이름의 기존 명령이 있는지 먼저 확인한다. OAuth2 identify로 사용자 ID를 받고 길드 멤버 여부를 봇으로 재확인한다. 세션은 12시간이다.

- [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2)
- [Discord Guild Member](https://docs.discord.com/developers/resources/guild#get-guild-member)

별도 터미널에서 각각 실행한다.

```powershell
npm --prefix server start
```

```powershell
npm run dev
```

http://localhost:5173/systems/treasury 에서 확인한다. 토큰과 길드 ID는 기존 음성 서버 시작에도 필요하다. 서버를 실행하지 않아도 프런트에서 모집 문구를 작성하고 복사할 수 있다.

## 검증

```powershell
npm --prefix server test
npm run build
git diff --check
```

테스트는 메모리 DB와 임시 파일 DB를 사용한다. Discord 통신은 테스트에서만 대체한다. 운영 전 실제 서버에서 멤버 두 명과 독립 운영자 한 명으로 로그인, 재로그인, 탈퇴 차단, /내기 참여, 증빙 접근, 분쟁 해결을 확인한다. 음성 통계와 /archive도 확인한다. 봇 토큰이나 라이브 DB를 테스트에 넣지 않는다.

## Northflank 무료 프로젝트와 Vercel

1. Free 팀에서 GitHub의 0w00ng/TnB만 연결한다. 서비스와 볼륨 모두 무료 범위인지 생성 직전에 확인한다. 유료 전환이 필요하면 진행하지 않는다.
2. 단일 인스턴스의 Combined service로 main을 선택한다. Dockerfile은 /server/Northflank.Dockerfile, build context는 /server, 공개 HTTP 포트는 4000, 상태 확인 경로는 /api/health다.
3. 전용 영구 볼륨을 /data에 연결한다. 이미지 기본 경로는 /data/tnb/voice-ledger.sqlite 및 /data/tnb/treasury.sqlite다. 볼륨 없이 시작하지 않는다. 기존 Railway 데이터를 옮길 경우 백업을 먼저 확보하고 두 봇을 동시에 실행하지 않는다.
4. 런타임 변수에 DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, TREASURY_ADMIN_IDS를 넣는다. TREASURY_ORIGIN과 ALLOWED_ORIGINS에는 실제 운영 프런트 주소를 설정한다. 비밀값을 빌드 변수에 넣지 않는다.
5. Northflank 배포 후 /api/health와 /api/treasury/wallet의 비로그인 401 응답을 확인한다. 운영 Vercel 프로젝트의 TREASURY_BACKEND_ORIGIN과 VITE_VOICE_LEDGER_API_URL을 새 서비스 HTTPS 주소로 변경하고 프런트를 재배포한다.

## Railway와 Vercel 배포

1. 기존 Railway 서비스의 server 루트와 npm start를 유지한다. /data에 영구 볼륨을 연결하고 인스턴스는 하나만 사용한다. 음성 DB와 계약 DB를 서로 다른 파일로 지정한다. 기존 DB를 먼저 백업한다. 운영 비밀값은 Railway 변수에 넣는다.
2. Vercel에서 프로젝트 루트로 빌드하고 dist를 배포한다. 서버 전용 TREASURY_BACKEND_ORIGIN에 실제 Railway HTTPS 주소를 끝의 / 없이 등록한다. api/treasury.js가 동일 출처 요청을 전달한다. 이 값이 비어 있으면 HTTP 503으로 작성기만 열린다.
3. 기존 VITE_VOICE_LEDGER_API_URL은 음성 서버 주소로 유지한다. 프록시가 Cookie, Set-Cookie, 요청 Origin 및 리다이렉트 Location을 보존하고 응답을 캐시하지 않는지 확인한다. 프런트 도메인의 /api/treasury/wallet은 비로그인 시 401 JSON, /api/treasury/login은 Discord로 302를 반환해야 한다.
4. HTTPS와 콜백 URL을 확인하고 관리자 계정으로 관리자 탭 노출을 확인한다. /내기 버튼은 웹과 동일하게 조건 동의와 즉시 예치가 발생한다. 상세 조건을 먼저 확인한다.
5. DB 백업은 SQLite 온라인 백업 또는 서버 종료 후 일관된 스냅샷으로 보관한다. WAL 사용 중 본 파일만 복사하지 않는다. 롤백 시 Treasury 설정을 비활성화하고 서버를 재시작해 추가 거래를 중단한다. 원장 파일을 삭제하거나 임의로 수정하지 않는다. 복원 전 마지막 거래와 백업 시점을 대조한다.

## 운영 규칙과 확인 필요 사항

- 첫 로그인 또는 봇 최초 사용 때 1,000 TBC를 한 번 발행한다. 현금 구매, 환전, 자유 송금은 제공하지 않는다. 발행액과 24시간 확인 기한, 분쟁 담당자 명단은 운영 전 확정한다.
- 용병은 수행자 한 명당 각 부담자가 낼 금액을 입력한다. 1명 부담에 3명 모집, 인당 300이면 900을 예치한다. 개인 계약과 약속은 지갑을 개설한 상대에게만 제안한다.
- 보증금은 본인이 예치하고 지정 확인자가 이행을 확인한다. 실패 귀속처는 확인 필요. 현재 몰수나 상대방 이전 없이 본인 반환으로 처리한다. 실물은 결과만 기록한다.
- 모집 만료는 전액 반환한다. 이행 기한을 넘기거나 제출 후 24시간 미확인 시 미결액을 동결한다. 분쟁 전원 재합의, 전원 취소, 비당사자 관리자 판정이 가능하다. 독립 운영자가 없으면 검토 시작 72시간 후 반환한다. 설정된 독립 운영자가 서버에 남아 있으면 담당 지연만으로 자동 반환하지 않는다.
- 담당자는 24시간 동안 분쟁 증빙을 볼 수 있다. 해결 즉시 운영자 열람을 막는다. 계약 최종 처리 7일 후 이미지 행을 삭제한다. 결과와 판정 사유는 남는다. 이미지에 개인정보를 담지 않고 백업 보존 기간과 접근 권한도 별도 관리한다.
- 참가자 전원 공개 동의 시 제목, 유형, 인원과 완료일만 /archive에 표시한다. 제목에 개인정보를 적지 않는다.
- SQLite contracts의 JSON에 계약 버전, 참여자, 동의, 수행자별 상태와 분쟁 기록을 저장한다. ledger는 거래별 차변과 대변을 추가하며 수정과 삭제를 차단한다. 정정은 비당사자 관리자가 기존 지급 거래 단위로 다른 참가자를 지정하고 사유를 입력한다. 기존 수령인의 사용 가능액이 모자라면 정정할 수 없다.
- 시작 시 원장과 예치액을 검산하고, 이후 Node 서버는 1분마다, Cloudflare는 1시간마다 검산한다. 만료 처리는 두 환경 모두 1분마다 실행한다. 실패 시 Treasury를 중지하고 로그와 백업을 점검한다. 거래 요청 전에도 기한을 검사한다. 두 주 동안 누적 참여 4명, 재참여 2명, 정산 5건, 잔액 불일치 0건을 시범 목표로 확인한다. 관리자 통계는 DB 전체 누적 기준이다.

## 지갑 조회 및 사내 정치 데이터 이관

- 지갑의 예치액은 계약 예치금과 직책 경매 예치금의 합계다. 자산 랭킹에는 사용 가능 잔액과 두 예치금을 모두 포함한다.
- 웹은 `/api/treasury/wallet?scope=...`에서 화면별 데이터를 받는다. 모집글, 내 계약, 지급 정정, 거래 내역은 25건씩 조회하며 응답의 `next` 값을 다음 요청의 `before`로 전달한다. 확인 요청과 분쟁 검토는 첫 화면에 함께 표시한다. 기존 주소에서 scope를 생략하면 전체 응답을 유지한다.
- 배포 전에는 전체 SQLite 백업 또는 복원 가능한 시점을 확보한다. 백엔드를 먼저 적용하고 상태와 잔액을 확인한 후 프런트와 Vercel 프록시를 함께 배포한다.
- 첫 시작 시 기존 `civic_state` JSON을 `civic_backup_v1`에 보관하고 사용 기록, 효과, 공지 작업, 투표, 이벤트, 직책, 입찰을 별도 테이블로 이관한다. 건수 및 원장 검산에 실패하면 이관을 롤백한다. 성공 시 본문에 version 2를 기록한다. Durable Object의 마이그레이션 태그는 변경하지 않는다.
- `civic_backup_v1`에는 이관 시점의 사내 정치 데이터만 들어 있다. 구버전 서버로 되돌릴 때는 신규 거래를 먼저 확인하고 코드와 DB가 일치하는 시점으로 복원한다. 구버전 코드를 이관된 DB에 직접 연결하지 않는다.

## 8인 모임의 내기와 전적

- 홈에서 출석하고 진행 중인 계약을 확인한다. 내기·계약에서 빠른 내기, 모집 중, 내 계약, 새 글을 선택한다. 내 정보에 프로필, 지갑, 상대 전적, 자산 랭킹, 시즌을 모았다. 권한 상점은 최근 100건의 사용 기록에서 본인이 성공한 상품을 사용 횟수 순으로 최대 3개 보여 준다.
- 새 계약은 본인과 수행자를 모두 합해 최대 8명이다. 기존 계약은 유지한다. 빠른 내기는 1대1부터 4대4까지 지갑 보유자를 지정한다. 2대2 이상은 무작위로 팀을 섞을 수 있다. 초대할 때 주최자가 먼저 예치하고 초대받은 사람은 수락할 때 예치한다. 거절하거나 모집이 만료되면 전액 반환한다.
- 팀전은 승리 팀을 선택하면 같은 팀 전원이 공동 순위가 되고 예치액을 균등하게 나눈다. 무승부는 전원 취소로 반환한다. 복수전은 직전 계약의 멤버, 팀, 게임, 금액, 판수와 규칙을 불러오고 마감과 이행 기한을 새로 정한다. 새 계약이므로 참여자마다 다시 동의한다.
- 모집 조건이 같으면 같은 버전으로 여러 명이 참여할 수 있다. 철회 전의 버튼은 재사용할 수 없다. 확인은 같은 결과 제출 이후에만, 분쟁 합의는 같은 검토 시작 이후에만 허용한다. 정원, 권한, 중복, 잔액과 마감은 각각 처리할 때 다시 확인한다.
- 홈의 오늘의 MVP는 한국 시간 기준 당일 출석·음성 활동 점수 순이다. 동점은 멤버 공개 경기의 1위 횟수로 가르고 그래도 같으면 공동 선정한다. 추가 지급은 없다. 게임 참여자 전원이 승패·손익을 포함한 공개에 동의한 경우에만 MVP 승수와 멤버 월간 결산에 반영한다. 과거의 보관소 공개 동의만으로는 포함하지 않는다.
- 개인 전적은 정산 완료한 게임만 집계한다. 팀 승리는 1승, 개인전 공동 1위는 무승부다. 상대 전적은 같은 팀을 빼고 두 사람의 순위를 비교한다. 상대별 손익은 해당 상대와 겨룬 경기에서 본인의 정정 포함 순손익이다. 다인전은 상대마다 같은 경기가 포함되므로 상대별 손익을 합산하지 않는다. 월간 결산은 한국 시간 기준 정산일에 귀속한다.
- 새 화면을 배포할 때 서버부터 적용한다. 계약 JSON에 선택 필드가 추가되며 기존 원장과 테이블은 유지한다.

## 내 프로필, 시즌, 알림과 운영 대시보드

- 로그인 후 내기·계약의 내 프로필에서 최근 30일 총자산, 게임 전적, 직책, 업적과 최근 지갑 활동을 확인한다. 자산은 한국 날짜별로 사용 가능액과 예치액을 합산한다. 오늘은 조회 시점 기준이다. 개인전 단독 1위와 팀전 우승은 승리, 개인전 공동 1위는 별도 집계하며 반환한 내기는 제외한다. 음성 시간은 보상 인정 시간이다.
- 시즌은 매월 1일 한국 시간 0시에 시작한다. 출석 10점, 음성 보상 1시간당 20점(하루 최대 100점)으로 기존 보상 일자를 기준으로 합산한다. 지연된 음성 보상은 해당 월에 반영된다. 공동 순위 다음은 동점자 수만큼 건너뛴다. 지난 시즌의 모든 1위를 명예의 전당에 표시한다. 시즌과 업적은 TBC를 추가 지급하거나 초기화하지 않는다.
- 알림은 기능 적용 후 발생한 계약 제안·마감·결과 확인·분쟁·정산, 직책 낙찰, 투표 시작과 종료를 대상으로 한다. 웹에서 알림을 열면 해당 항목으로 이동한다. 모두 읽음은 조회한 시점까지의 알림만 처리한다. 읽음 상태는 member_notices에 회원별로 보관한다. 새 알림은 탭 조회 또는 새로고침 시 반영된다.
- 관리자 탭은 순소각(총소각에서 실행 실패 환불을 제외), 유통량, 예치액, Discord 공지·복구 대기 및 누적 실패를 표시한다. 유통량은 누적 발행에서 순소각을 뺀 값이다. 검산 시 사용 가능액과 계약·경매 예치액의 합과 비교한다.
- 지갑 조회 범위에 profile, season, notifications를 추가했다. POST /api/treasury/notifications/read는 세션 소유자의 알림만 처리한다. 서버를 먼저 배포한 후 웹을 갱신한다.

## 권한 상점과 사내 정치

서버 시작 시 기존 원장과 같은 SQLite에 civic_state, civic_requests, civic_rewards, civic_active 테이블을 추가한다. 테스트 계정이나 구매 이력은 넣지 않는다. 자동 보상은 지갑 등록자만 대상으로 하며 음성 DB의 완료 및 진행 중인 세션을 한국 날짜별로 합쳐 중복 구간을 제외한다. 매분 오늘과 전날을 재계산하므로 장기 중단 시 이전 기간은 별도 검산한다. 출석은 하루 10, 음성은 한 시간당 20, 하루 최대 100 TBC다. 구매와 낙찰은 소각 계정에 기록한다.

- 권한 상점에서 보관함 구매 또는 바로 사용을 선택한다. 직책 혜택, 보유권, 잔액 차감 순서다. 운영자는 상점의 관리자 설정에서 금액, 기간, 대기 시간, 보유 한도, 반복 공격 보호 시간을 수정할 수 있다. 이미 발효된 효과에 소급 적용하지 않는다.
- 활성 유권자는 최근 30일 내 가입·로그인 또는 포털 활동을 기록한 지갑 보유자로 정했다. 발의 당시 명단을 고정하며 투표 시 서버 멤버를 다시 확인한다. 선택지는 합계로만 보관한다. 탄핵은 당사자를 제외하고 과반 참여와 기권 제외 2/3 이상 동의가 필요하다. 일반 투표는 과반 참여와 찬성 우세, 복수 선택은 최다 득표 기준이다.
- 최초 경매 마감은 다음 월요일 0시 KST, 기본 최저 입찰은 1 TBC다. 임기 7일 후 마감하고 낙찰자가 없으면 다음 월요일로 넘긴다. 조기 종료 시 24시간 뒤 재경매한다. 한 사람이 직책이나 최고가 입찰을 중복 보유할 수 없다. 직책은 가상 직책으로만 부여한다.
- 청문회는 설명 20%, 소명 25%, 질의 30%, 표결 25%다. 동의한 증인·변호인에게 30초 발언 순서를 배정한다. 계엄과 청문회의 발언 순서는 포털에서 진행한다. 이모티콘과 사운드보드 상품은 등록 심사 신청이며 운영자가 승인 후 직접 등록한다. 법안 승인으로 설정을 자동 변경하지 않는다.
- 봇은 기존 길드에 /내기와 권한 명령을 등록한다. 같은 이름의 기존 권한 명령은 건너뛴다. 재시작 시 저장된 효과를 순회하고 만료 대상을 복구한다. 봇이 꺼져 있는 동안 실시간 복구는 불가능하다. 복구 오류는 서버 로그의 T&B 효과 처리 항목을 확인한다. Discord 외부 작업과 DB는 단일 트랜잭션이 아니므로 네트워크 단절 또는 그룹 처리 중 일부 성공한 경우 관리자 점검이 필요하다.

### Discord 구성 제안

실제 채널 ID를 Railway 서비스 변수에 넣고 재배포한다. 미설정 시 일반 채널을 대체 사용하지 않는다.

| 변수 | 채널 또는 역할 제안 | 목적 |
|---|---|---|
| TNB_EVENT_CHANNELS | 이사회, 제2회의실 | 동의형 이벤트 음성 채널 ID를 쉼표로 구분 |
| TNB_NOTICE_CHANNEL | 사내공고 | 공문과 투표 버튼 전용 텍스트 채널 |
| TNB_CELL_CHANNEL | 반성실 | 독방용 음성 채널 |
| TNB_EXILE_CHANNEL | 지방발령지 | 유배용 음성 채널 |
| TNB_OFFICE_CATEGORY | 개인 집무실 | 봇이 개인 음성 방을 생성할 전용 카테고리 |
| TNB_DEMOTE_ROLE | 수습사원 | 권한 없는 장식 역할 |
| TNB_VIP_ROLE | 라운지 회원 | 서버 권한 없이 VIP 라운지의 보기·연결·말하기만 허용 |

1. TNB_EVENT_CHANNELS에 참여 음성방 ID를 쉼표로 구분해 지정한다. 멤버 이동은 음성방 연결 종료·이동에, 멤버들의 마이크 음소거는 묵언수행과 발언 순서에 사용한다. 사전 음소거 상태는 유지한다. 연결 종료 중에는 서버 음소거 해제 요청이 불가능하므로 재접속 후 복구한다.
   TNB_SETUP_SHOP=1이면 봇이 시작할 때와 1분마다 미설정 시설을 확인한다. 역할 관리 권한으로 권한 없는 좌천 및 VIP 역할을 만들고, 채널 관리 권한을 받으면 사내 시설 카테고리, 독방, 유배지, VIP 라운지, 사내공고를 만든다. 기존 동명 자원은 임의로 연결하지 않는다. 생성한 ID는 SQLite에 보관하며 삭제한 자원은 자동 재생성하지 않는다. 채널별 보기·연결·메시지 보내기 권한을 점검한다.
2. 채널명 변경·개인 방 생성에만 채널 관리, 닉네임 변경에만 별명 관리, 장식 역할에는 역할 관리가 필요하다. 봇을 운영진보다 아래, 대상 역할보다 위에 둔다. 관리자·서버 관리·추방·차단 권한은 이 기능에 필요하지 않다. 기존 봇의 다른 기능을 확인한 후 과도한 권한을 축소한다.
3. 동의하지 않은 사용자와 일반 음성 채널을 제외하는지, 사전 적용된 운영 제재를 보존하는지, 참여 해제와 관리자 긴급 해제가 작동하는지 먼저 확인한다. 자리를 비운 멤버를 강제로 재접속하지 않는다. 이벤트 중 동일 권한을 사람이 덮어쓰면 변경 주체를 완전히 구별할 수 없으므로 이벤트 전용 역할과 채널을 일반 제재에 재사용하지 않는다.
4. 운영자 로그인 후 출석, 입찰, 소액 내기부터 확인한다. 별개 Discord 계정 두 개가 스스로 동의하여 각 1 TBC를 예치하고 결과를 확인하면 단독 승자 +1, 패자 -1, 미결 예치 0이 되어야 한다. 확인 요청을 다시 전송했을 때 두 번째 지급이 없어야 한다.

## 운영 사이트 기준

- 운영 주소는 https://react-tailwind-css-1-tnb-trust.vercel.app 이다. Discord OAuth2 Redirects에 https://react-tailwind-css-1-tnb-trust.vercel.app/api/treasury/callback 을 등록하고 Railway의 TREASURY_ORIGIN은 해당 프런트 주소로 지정한다.
- GitHub main에 자동 연결된 tn-b와 위 운영 프로젝트는 서로 다른 Vercel 프로젝트다. 운영 배포 시 Vercel 프로젝트명을 반드시 확인한다. 별도 프로젝트에 로그인 쿠키를 공유하지 않는다.
- Git에는 사건기록 요약만 포함한다. 운영 화면에 기존 발췌문을 유지하려면 운영 빌드 폴더의 src/data/incidentLogs.local.json을 보존한다. 이 파일은 사건 ID별로 기존 공개 화면에 표시된 항목만 담는다. 원자료, .env, .sqlite, 로그 파일은 배포하지 않는다.
- 이 PC의 운영 빌드 폴더는 _deploy_source/ivory 이다. 소스 변경 후 아래 명령을 프로젝트 루트에서 실행한다. Vercel CLI 인증이 필요하다.

```powershell
$target = "_deploy_source/ivory"
if ((Get-Content "$target/.vercel/project.json" -Raw | ConvertFrom-Json).projectName -ne "react-tailwind-css-1-tnb-trust") { throw "Vercel 프로젝트 확인 필요" }
if (-not (Test-Path "$target/src/data/incidentLogs.local.json")) { throw "기존 공개 기록 확인 필요" }
foreach ($file in "index.html","package.json","package-lock.json","vite.config.js","vercel.json","api/treasury.js","public/tnb-logo.png","src/main.jsx","src/styles.css","src/App.jsx","src/Treasury.jsx","src/treasury.css","src/Civic.jsx","src/CivicShop.jsx","src/Profile.jsx","src/QuickBet.jsx","src/Matches.jsx","src/Season.jsx","src/Inbox.jsx","src/Operations.jsx","src/VoiceChart.jsx","src/WalletLists.jsx","src/contractUtils.js","src/useVoiceLedger.js","src/useWallet.js","src/api/treasury.js","src/api/voiceLedgerApi.js","src/data/incidents.js") {
  Copy-Item -LiteralPath $file -Destination "$target/$file"
}
node node_modules/vite/bin/vite.js build $target
if ($LASTEXITCODE -eq 0) { npx vercel deploy --cwd $target --prod }
```

## Cloudflare 무료 운영

웹은 기존 Vercel 프로젝트를 사용한다. 백엔드는 server/wrangler.jsonc의 tnb-treasury Worker와 Portal Durable Object 한 개로 운영한다. 이름 tnb와 마이그레이션 태그 v1을 유지한다. Discord Gateway, 음성 통계, 계약, 지갑, 사내 정치가 이 객체의 SQLite를 공유한다. 같은 봇 토큰을 사용하는 로컬 서버나 Railway 인스턴스를 동시에 켜지 않는다.

Node.js 24에서 저장소 루트 기준으로 실행한다.

```powershell
npm.cmd --prefix server ci
npm.cmd --prefix server test
npm.cmd --prefix server run test:cloudflare
npm.cmd run build
Set-Location server
.\node_modules\.bin\wrangler.cmd whoami
npm.cmd run deploy:cloudflare
Set-Location ..
```

Wrangler가 미인증이면 server에서 다음 명령으로 연결한다.

```powershell
.\node_modules\.bin\wrangler.cmd login --scopes account:read user:read workers_scripts:write
```

- 최초 배포 후 Cloudflare 대시보드의 tnb-treasury 설정에서 DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, TREASURY_ORIGIN을 비밀값으로 등록한다. TREASURY_ORIGIN은 기존 Vercel 운영 주소이며 마지막에 /를 붙이지 않는다. SQLite 파일 경로는 사용하지 않는다.
- TNB_BOT_LOGIN=1이면 T&B 서버에서 /로그인 후 본인만 보는 코드를 웹에 입력한다. 3분 이내 1회만 가능하다. 재발급하면 직전 코드는 만료된다. OAuth를 병행하려면 DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET과 위의 콜백 주소를 등록한다. 로그인 코드를 채팅이나 URL로 보내지 않는다.
- TREASURY_ADMIN_IDS는 승인된 운영자 Discord ID를 쉼표로 구분한 문자열이다. 한 명만 등록할 때도 운영 설정처럼 ID 뒤에 쉼표를 붙여 긴 숫자를 문자열로 유지한다. 변경 후 지갑을 새로고침하고 관리자 탭과 권한 상점의 가격 설정을 확인한다. 이벤트 채널·역할·공지 설정은 server/.env.example의 TNB_ 항목을 참고한다.
- 기존 단일 서버의 소규모 음성 기록은 server에서 아래처럼 직접 전송한다. 종료된 기록과 별칭만 읽는다. 길드가 일치해야 하며 같은 입장 기록과 기존 별칭은 덮어쓰지 않는다. 원본은 별도 보관한다. 검증 후 VOICE_BOOTSTRAP을 제거해도 SQLite 기록은 유지된다.

```powershell
node cloudflare/voiceSnapshot.mjs $voiceDbPath | .\node_modules\.bin\wrangler.cmd secret put VOICE_BOOTSTRAP
```

- Vercel production의 TREASURY_BACKEND_ORIGIN 및 VITE_VOICE_LEDGER_API_URL을 동일한 Worker HTTPS 주소로 설정한 뒤 위 운영 폴더에서 다시 배포한다. 봇 토큰은 Vercel 또는 프론트에 넣지 않는다.
- /api/health에서 discord와 treasury를 확인한다. 음성 업데이트는 SSE를 사용하고 화면이 보일 때 1분마다 갱신한다. Worker가 재시작되면 진행 중이던 음성 기록은 중단으로 처리하고 현재 채널 상태로 새 기록을 시작한다. 1분 간격 예약 작업이 봇 연결을 확인한다. 무료 할당량 초과나 Discord 장애가 발생하면 기록 공백이 생길 수 있다.
- 음성 접속 중 계획 배포 시 기존 Worker의 /api/health에서 Discord 연결과 /api/voice/summary에서 활성 세션을 확인한다. 조회한 서버 시각을 Unix 밀리초로 변환해 Wrangler 배포 명령에 `--define "TNB_VOICE_VERIFIED_MS:$verifiedMs"`를 추가한다. 2분 안에 재시작하면 기준 시각 이전부터 이어진 세션은 확인된 시각까지만 정상 집계한다. 재연결까지의 공백과 이후 새로 시작한 세션에는 이 기준을 적용하지 않는다. 평상시에는 옵션을 생략한다.
- test:cloudflare는 외부 Discord 요청을 격리한 workerd 통합 테스트다. 운영 지갑 검증에는 동의한 별도 계정이 필요하다. 장애 시 Worker 버전을 복구하되 기존 Portal 바인딩과 SQLite를 삭제하지 않는다.
