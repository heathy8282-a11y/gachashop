# 뽑기상점 (gachashop)

온라인 인형뽑기 웹사이트. 광고 시청 또는 결제로 코인을 받아 인형을 뽑고, 뽑은 인형을 실제로 배송 신청할 수 있습니다.

- **화면**: `public/` (정적 HTML/CSS/JS, canvas 게임)
- **서버**: `functions/api/` (Cloudflare Pages Functions), 공용 로직은 `lib/util.js`
- **DB**: Cloudflare D1 (`schema.sql`)
- **결제**: 토스페이먼츠 (결제 승인은 서버에서 처리)
- **관리자**: `/admin.html` (배송 처리, 송장 입력, 인형 확률/재고 관리)

당첨 판정은 서버(`functions/api/play.js`)가 합니다. 인형 정중앙에 가까울수록 성공 확률이 `win_rate`에 가까워집니다.

## Cloudflare 배포 (최초 1회)

```bash
npm install
npx wrangler login                     # Codespaces에선 CLOUDFLARE_API_TOKEN 환경변수 사용
npx wrangler d1 create gachashop       # 출력된 database_id 를 wrangler.toml 에 넣기
npm run db:init                        # 원격 D1에 테이블과 기본 인형 생성
```

그다음 Cloudflare 대시보드 → Workers & Pages → Create → Pages → Connect to Git → 이 저장소를 선택합니다.
- Build command: 비워두기 / Build output directory: `public`
- Settings → Variables and Secrets 에 아래 값 추가

| 이름 | 설명 |
| --- | --- |
| `ADMIN_TOKEN` | 관리자 페이지 비밀번호 (12자 이상) |
| `TOSS_CLIENT_KEY` | 토스페이먼츠 클라이언트 키 (`test_ck_...` / `live_ck_...`) |
| `TOSS_SECRET_KEY` | 토스페이먼츠 시크릿 키 (Secret으로 저장) |

그 뒤에는 `main` 브랜치에 push할 때마다 자동으로 배포됩니다.

## 로컬 실행

```bash
npm run db:init:local
echo "ADMIN_TOKEN=local-admin-token-1234" > .dev.vars
npm run dev        # http://localhost:8788
```

## 실서비스 전에 할 일

- [ ] 실제 보상형 광고 연동 (`index.html`의 `#ad-slot`, 현재는 15초 타이머로 된 임시 화면)
- [ ] 로그인 (카카오/네이버 등). 현재는 기기별 익명 계정과 복구코드 방식
- [ ] 이용약관, 개인정보처리방침, 환불정책 페이지와 사업자 정보 표시
- [ ] 경품 제공 게임의 법적 검토 (게임산업법 등급분류/경품 규정, 통신판매업 신고)
