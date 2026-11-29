# Board Masters

브라우저에서 AI와 대국하는 보드·카드게임 모음입니다. 스마트폰 홈 화면에 앱처럼 설치할 수 있고(PWA), 한 번 열면 오프라인에서도 플레이할 수 있습니다.

| 보드게임 | 카드게임 |
|---|---|
| 오목 · 체스(2D/3D) · 장기 · 바둑(19×19) | 고스톱(맞고) · 블랙잭 · 원카드 · 텍사스 홀덤 |

- **AI 수준:** 급·단(18급~9단), 체스 레이팅(400~2400), 카드게임 Lv.1~5
- **대국 기능:** 무르기·힌트·복기, 기보·전적 자동 저장(기기 안에만 저장)

## 스마트폰에 설치

- **바로 하기:** https://jh2deity-collab.github.io/Board-Masters/
- **설치 안내(QR):** https://jh2deity-collab.github.io/Board-Masters/install.html

- **Android (Chrome):** 사이트 상단의 **앱 설치** 버튼, 또는 메뉴 → *앱 설치* / *홈 화면에 추가*
- **iPhone / iPad (Safari):** 공유 버튼 → **홈 화면에 추가**

## 개발

```bash
npm install
npm run dev      # 개발 서버
npm test         # 엔진 테스트
npm run build    # dist/ 에 배포용 빌드
```

`main` 브랜치에 push하면 GitHub Actions(`.github/workflows/deploy.yml`)가 빌드해서 GitHub Pages에 배포합니다.
저장소 **Settings → Pages → Source** 를 **GitHub Actions** 로 한 번 설정해 두세요.

## 카드 그림 출처

- 화투: Marcus Richert · Louie Mantia, Wikimedia Commons — CC BY-SA 4.0
- 트럼프: English pattern playing cards, Dmitry Fomin 외, Wikimedia Commons — CC0

자세한 내용은 [`public/cards/CREDITS.md`](public/cards/CREDITS.md)를 보세요.

## 라이선스

Copyright © 2026 **SNPE.Inc.** All rights reserved.

소스 코드·디자인·AI 엔진의 저작권은 SNPE.Inc.에 있습니다. 카드 그림·오픈소스 라이브러리·글꼴 등 제3자 저작물은 각자의 라이선스를 따릅니다. 자세한 내용은 [`LICENSE`](LICENSE)를 보세요.
