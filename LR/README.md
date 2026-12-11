# Lightroom 프로필 (Sony α7 IV / ILCE-7M4)

출처: [sony-a7m4-custom-firmware](https://github.com/Erlla/sony-a7m4-custom-firmware) `gh-pages` 브랜치 `filters/*/*.xmp` (2026-12-09 갱신판을 2026-12-11에 받음, 필터 라이브러리: https://erlla.github.io/sony-a7m4-custom-firmware/)

- 형식: Camera Raw **Look 프로필** (`crs:PresetType="Look"`, RGBTable 내장)
- Lightroom 프로필 브라우저 그룹: **M4 Custom Looks** (Ricoh 프로필 이름은 원본 중국어 → 영어로 변경)
- 카메라 제한: `Sony ILCE-7M4` RAW에서만 표시됨, Amount(강도) 슬라이더 지원
- 기반 프로필: Adobe Standard, Process Version 15.4
- 2026-12-09 갱신판의 `.xmp`는 Cobalt-Image 원본 색 표입니다(페이지 설명: "XMP 于 2026-11-29 适配 α7 IV"). 그전 판(2026-11)과 색이 다릅니다.
  표 24종(Fujifilm 전부, Leica, Ricoh)은 Rec. 2020 원색 · 감마 코드 4(BT.709/2020 곡선으로 추정, 아래 "표 색 공간")이고 Kodak 8종은 이전과 같은 ProPhoto 감마 1.8입니다.
- `crs:Name`은 새 파일에서 `Fuji Provia`, `Elite Kodak Gold200 B`, `Leica M10r Standard`로 바뀌어 있어서, 화면 이름과 정렬이 달라지지 않도록 예전 이름(아래 표의 "프로필 이름")으로 되돌려 넣었습니다. 다시 받을 때 덮어쓰면 이름이 바뀝니다.
- 아래 ΔE00·날짜는 페이지가 적은 값입니다. 페이지는 이 값이 본체 JSON 기준이고 XMP는 2026-11-29 판이라고 밝히고 있어, XMP 표와 정확히 맞는 값은 아닙니다.

## 설치

1. Lightroom Classic: 현상 모듈 → 프로필 브라우저(▦) → `+` → **프로필 가져오기** → 이 폴더의 `.xmp` 선택
2. Lightroom (CC): 편집 → 프로필 → `…` → **프로필 가져오기**
3. 수동 복사(Windows): `%APPDATA%\Adobe\CameraRaw\Settings\` 에 복사 후 Lightroom 재시작

## 목록

브랜드와 프로필은 웹 페이지(`lr.js`)에 나오는 순서입니다(`README.md`의 "lr.js 다시 만들기").
ΔE00 = 9,082개 홀드아웃 색 패치 기준 평균 / P95 (라이브러리 페이지 수치, 낮을수록 원본 룩에 가까움).
웹 페이지(`lr.js`)는 줄무늬와 밝은 파랑의 얼룩을 없애려고 표를 손질해 쓰므로 이 `.xmp`와 평균 ΔE00 0.55 정도 더 다릅니다(`README.md`의 "Lightroom 프로필").

### Leica (3)

| 파일 | 프로필 이름 | 평균 ΔE00 | P95 | 업데이트 |
|---|---|---|---|---|
| Leica/leica-m9-standard.xmp | Leica M9 Standard | 0.85 | 1.96 | 2026-12-09 |
| Leica/leica-m9-embedded.xmp | Leica M9 Embedded | 0.98 | 2.39 | 2026-12-09 |
| Leica/leica-m10r-standard.xmp | Leica M10R Standard | 0.91 | 2.07 | 2026-12-09 |

### Ricoh (9)

| 파일 | 프로필 이름 | 평균 ΔE00 | P95 | 업데이트 |
|---|---|---|---|---|
| Ricoh/ricoh-positive.xmp | Ricoh Positive Film | 1.00 | 2.24 | 2026-12-09 |
| Ricoh/ricoh-vivid.xmp | Ricoh Vivid | 0.84 | 1.92 | 2026-12-09 |
| Ricoh/ricoh-negative.xmp | Ricoh Negative Film | 0.96 | 2.04 | 2026-12-09 |
| Ricoh/ricoh-hard-monotone.xmp | Ricoh Hard Monotone | 1.20 | 4.12 | 2026-11-21 |
| Ricoh/ricoh-bleach-bypass-cold.xmp | Ricoh Bleach Bypass Cold | 1.00 | 2.16 | 2026-12-09 |
| Ricoh/ricoh-bleach-bypass-warm.xmp | Ricoh Bleach Bypass Warm | 0.94 | 1.98 | 2026-12-09 |
| Ricoh/ricoh-bleach-bypass.xmp | Ricoh Bleach Bypass | 0.97 | 2.02 | 2026-12-09 |
| Ricoh/ricoh-cinema-green.xmp | Ricoh Cinema Green | 0.96 | 2.17 | 2026-12-09 |
| Ricoh/ricoh-cinema-yellow.xmp | Ricoh Cinema Yellow | 1.04 | 2.36 | 2026-12-09 |

### Fujifilm (12)

| 파일 | 프로필 이름 | 평균 ΔE00 | P95 | 업데이트 |
|---|---|---|---|---|
| Fujifilm/provia.xmp | PROVIA | 1.10 | 2.46 | 2026-12-09 |
| Fujifilm/velvia.xmp | Velvia | 1.37 | 3.13 | 2026-12-09 |
| Fujifilm/reala-ace.xmp | REALA ACE | 1.02 | 2.10 | 2026-12-09 |
| Fujifilm/pro-neg-hi.xmp | PRO Neg. Hi | 0.99 | 2.26 | 2026-12-09 |
| Fujifilm/cc.xmp | CLASSIC CHROME | 0.91 | 2.10 | 2026-12-09 |
| Fujifilm/acros.xmp | ACROS | 1.18 | 3.18 | 2026-11-19 |
| Fujifilm/astia.xmp | ASTIA | 1.10 | 2.50 | 2026-12-09 |
| Fujifilm/classic-neg.xmp | CLASSIC Neg. | 1.23 | 2.70 | 2026-12-09 |
| Fujifilm/eterna-bleach-bypass.xmp | ETERNA BLEACH BYPASS | 0.88 | 1.92 | 2026-12-09 |
| Fujifilm/eterna.xmp | ETERNA | 0.98 | 2.20 | 2026-12-09 |
| Fujifilm/nostalgic-neg.xmp | NOSTALGIC Neg. | 1.22 | 2.98 | 2026-12-09 |
| Fujifilm/pro-neg-std.xmp | PRO Neg. Std | 0.94 | 2.12 | 2026-12-09 |

### Kodak (8)

B = Balanced(그레이 중립 보정), NB = Non-Balanced(필름·스캔 고유 색캐스트 유지)

| 파일 | 프로필 이름 | 평균 ΔE00 | P95 | 업데이트 |
|---|---|---|---|---|
| Kodak/portra400-b.xmp | Portra 400 B | 1.19 | 3.01 | 2026-12-09 |
| Kodak/gold-200-b.xmp | Gold 200 B | 1.58 | 3.59 | 2026-12-09 |
| Kodak/gold-200-nb.xmp | Gold 200 NB | 1.34 | 3.10 | 2026-12-09 |
| Kodak/portra-160-b.xmp | Portra 160 B | 1.10 | 2.55 | 2026-12-09 |
| Kodak/portra-160-nb.xmp | Portra 160 NB | 1.54 | 3.66 | 2026-12-09 |
| Kodak/portra-800-b.xmp | Portra 800 B | 1.22 | 2.94 | 2026-12-09 |
| Kodak/portra-800-nb.xmp | Portra 800 NB | 1.48 | 3.53 | 2026-12-09 |
| Kodak/portra400-nb.xmp | Portra 400 NB | 1.29 | 3.22 | 2026-12-09 |

## 표 색 공간

- `.xmp`의 RGB 표 끝에는 원색(primaries)과 감마 코드가 있습니다. 코드 2/2는 ProPhoto RGB 감마 1.8(예전 표, Kodak), 4/4는 Rec. 2020 원색과 "코드 4" 곡선입니다.
- 코드 4는 Adobe가 문서로 밝히지 않았습니다. 오픈소스 RAWmakase의 실측 메모(pch/rawmakase `docs/lightroom-profiles.md`, 이슈 #672)를 따라
  BT.709/2020 곡선(0.018 미만 4.5배, 그 위 1.0993·v^0.45 − 0.0993)으로 읽습니다. 이 해석은 직접 확인하지 못했습니다.
- 페이지는 ProPhoto 감마 1.8 표만 읽으므로 변환 도구가 읽는 단계에서 옮깁니다(`fromRec2020`): ProPhoto 격자점마다 Rec. 2020으로 바꿔 표에서 삼선형으로 읽고 되돌립니다.
  범위 밖은 0..1로 자릅니다. 흰색은 그대로 흰색이 되도록 행렬 행을 1로 맞췄습니다.

## 업데이트

1. 필터 라이브러리 페이지에서 `filters/<브랜드>/<이름>.xmp`를 받습니다(브랜드 폴더 `fuji`, `kodak`, `leica`, `ricoh`).
   저장소를 받아 두었다면 `git -C ../sony-a7m4-custom-firmware fetch origin gh-pages` 뒤 같은 경로에서 꺼내도 됩니다.
2. 이 폴더의 `Fujifilm`, `Kodak`, `Leica`, `Ricoh`에 넣습니다.
   Ricoh Positive/Negative는 사이트의 목록 이름이 중국어(`理光正片`/`理光负片`)입니다(2026-12-09판 `.xmp` 안 이름은 영어). 위 "프로필 이름"과 다르면 `crs:Name`을 위 표의 이름으로 고칩니다.
3. `lr.js`를 다시 만들고(`README.md`의 "lr.js 다시 만들기"), 위 표의 ΔE00과 날짜를 그 페이지 값으로 고칩니다.
