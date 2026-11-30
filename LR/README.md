# Lightroom 프로필 (Sony α7 IV / ILCE-7M4)

출처: [sony-a7m4-custom-firmware](https://github.com/Erlla/sony-a7m4-custom-firmware) `gh-pages` 브랜치 `filters/*/*.xmp` (커밋 `9338266`, 필터 라이브러리: https://erlla.github.io/sony-a7m4-custom-firmware/)

- 형식: Camera Raw **Look 프로필** (`crs:PresetType="Look"`, RGBTable 내장)
- Lightroom 프로필 브라우저 그룹: **M4 Custom Looks** (Ricoh 프로필 이름은 원본 중국어 → 영어로 변경)
- 카메라 제한: `Sony ILCE-7M4` RAW에서만 표시됨, Amount(강도) 슬라이더 지원
- 기반 프로필: Adobe Standard, Process Version 15.4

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
| Leica/leica-m10r-standard.xmp | Leica M10R Standard | 1.26 | 2.67 | 2026-11-18 |
| Leica/leica-m9-embedded.xmp | Leica M9 Embedded | 1.35 | 3.16 | 2026-11-18 |
| Leica/leica-m9-standard.xmp | Leica M9 Standard | 1.34 | 3.06 | 2026-11-18 |

### Ricoh (9)

| 파일 | 프로필 이름 | 평균 ΔE00 | P95 | 업데이트 |
|---|---|---|---|---|
| Ricoh/ricoh-positive.xmp | Ricoh Positive Film | 1.30 | 2.89 | 2026-11-19 |
| Ricoh/ricoh-vivid.xmp | Ricoh Vivid | 1.47 | 3.17 | 2026-11-21 |
| Ricoh/ricoh-negative.xmp | Ricoh Negative Film | 1.30 | 2.65 | 2026-11-19 |
| Ricoh/ricoh-bleach-bypass-cold.xmp | Ricoh Bleach Bypass Cold | 1.40 | 2.93 | 2026-11-20 |
| Ricoh/ricoh-bleach-bypass-warm.xmp | Ricoh Bleach Bypass Warm | 1.43 | 3.19 | 2026-11-20 |
| Ricoh/ricoh-bleach-bypass.xmp | Ricoh Bleach Bypass | 1.17 | 2.39 | 2026-11-20 |
| Ricoh/ricoh-cinema-green.xmp | Ricoh Cinema Green | 1.23 | 2.72 | 2026-11-21 |
| Ricoh/ricoh-cinema-yellow.xmp | Ricoh Cinema Yellow | 1.17 | 2.66 | 2026-11-21 |
| Ricoh/ricoh-hard-monotone.xmp | Ricoh Hard Monotone | 1.20 | 4.12 | 2026-11-21 |

### Fujifilm (12)

| 파일 | 프로필 이름 | 평균 ΔE00 | P95 | 업데이트 |
|---|---|---|---|---|
| Fujifilm/provia.xmp | PROVIA | 1.90 | 4.73 | 2026-11-18 |
| Fujifilm/velvia.xmp | Velvia | 2.21 | 5.47 | 2026-11-18 |
| Fujifilm/reala-ace.xmp | REALA ACE | 2.19 | 4.90 | 2026-11-18 |
| Fujifilm/pro-neg-hi.xmp | PRO Neg. Hi | 1.83 | 4.48 | 2026-11-18 |
| Fujifilm/cc.xmp | CLASSIC CHROME | 1.77 | 4.53 | 2026-11-19 |
| Fujifilm/acros.xmp | ACROS | 1.18 | 3.18 | 2026-11-19 |
| Fujifilm/astia.xmp | ASTIA | 1.86 | 4.65 | 2026-11-18 |
| Fujifilm/classic-neg.xmp | CLASSIC Neg. | 1.97 | 4.48 | 2026-11-19 |
| Fujifilm/eterna-bleach-bypass.xmp | ETERNA BLEACH BYPASS | 1.58 | 3.48 | 2026-11-19 |
| Fujifilm/eterna.xmp | ETERNA | 1.61 | 3.73 | 2026-11-19 |
| Fujifilm/nostalgic-neg.xmp | NOSTALGIC Neg. | 1.76 | 3.99 | 2026-11-19 |
| Fujifilm/pro-neg-std.xmp | PRO Neg. Std | 1.70 | 4.12 | 2026-11-19 |

### Kodak (8)

B = Balanced(그레이 중립 보정), NB = Non-Balanced(필름·스캔 고유 색캐스트 유지)

| 파일 | 프로필 이름 | 평균 ΔE00 | P95 | 업데이트 |
|---|---|---|---|---|
| Kodak/gold-200-b.xmp | Gold 200 B | 1.70 | 3.93 | 2026-11-19 |
| Kodak/gold-200-nb.xmp | Gold 200 NB | 1.83 | 4.00 | 2026-11-20 |
| Kodak/portra-160-b.xmp | Portra 160 B | 1.48 | 3.17 | 2026-11-20 |
| Kodak/portra-160-nb.xmp | Portra 160 NB | 1.68 | 3.50 | 2026-11-20 |
| Kodak/portra-800-b.xmp | Portra 800 B | 1.53 | 3.49 | 2026-11-20 |
| Kodak/portra-800-nb.xmp | Portra 800 NB | 1.65 | 3.88 | 2026-11-20 |
| Kodak/portra400-b.xmp | Portra 400 B | 1.57 | 3.41 | 2026-11-19 |
| Kodak/portra400-nb.xmp | Portra 400 NB | 1.69 | 3.70 | 2026-11-19 |

## 업데이트

1. 필터 라이브러리 페이지에서 `filters/<브랜드>/<이름>.xmp`를 받습니다(브랜드 폴더 `fuji`, `kodak`, `leica`, `ricoh`).
   저장소를 받아 두었다면 `git -C ../sony-a7m4-custom-firmware fetch origin gh-pages` 뒤 같은 경로에서 꺼내도 됩니다.
2. 이 폴더의 `Fujifilm`, `Kodak`, `Leica`, `Ricoh`에 넣습니다.
   Ricoh Positive/Negative는 원본 이름이 중국어(`理光正片`/`理光负片`)라 `crs:Name`을 영어로 바꿔 두었으니 덮어쓰지 않습니다.
3. `lr.js`를 다시 만들고(`README.md`의 "lr.js 다시 만들기"), 위 표의 ΔE00과 날짜를 그 페이지 값으로 고칩니다.
