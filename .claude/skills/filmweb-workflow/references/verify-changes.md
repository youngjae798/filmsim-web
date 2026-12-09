# 수정 후 검증 (app.js, HTML, CSS, lr.js, films.js)

위에서 아래로, 바꾼 범위에 해당하는 것까지만 한다.

## 1. 문법

```
node --check app.js
node --check raw.js
```
`--check`는 파일 하나씩만 본다. 바꾼 파일은 모두 돌린다.

## 2. 계산 (node) — 색을 바꿀 수 있는 수정일 때

- `app.js`의 해당 구역을 잘라 `new Function`으로 꺼낸다(예: `function mul3`부터 `/** Applies any film` 앞까지).
  `lr.js`는 `window`를 빈 객체로, `atob`은 `Buffer`로 채운 뒤 `eval`한다.
- 무엇을 바꿨는지에 따라 비교 대상이 다르다.
  - 카메라 앱 필름(`tables`/`apply`): Java 결과와 **비트 단위로 같아야** 한다. 반올림, `>> 14`, 정수 표 방식을 건드렸다면 1비트라도 다르면 되돌린다.
    속도 개선도 마찬가지다. 고치기 전 함수와 같은 입력으로 돌려 출력 해시를 비교한다.
  - Lightroom(`applyLut`): 같은 방법을 `Math.pow`로 정확히 계산한 값과 최대 1단계 차이, 강도 0%에서 모든 색이 원본 그대로(0~200% 확인).
  - Lightroom 패널·톤 커브: 슬라이더가 모두 0이고 곡선이 곧으면 예전 결과와 바이트 단위로 같아야 한다.
- 워커 길(`applyLutAsync`)은 가짜 `navigator`·`Worker`·`Blob`·`URL`로 시험해 동기 `applyLut`과 해시가 같은지 본다.
  워커 수, 나누어떨어지지 않는 높이, 같은 배열에 덮어쓰기, 중간 실패(`onerror`)를 본다.
  `lutRows`/`lutWorker`에 바깥 변수를 새로 쓰면 워커에서 깨지니, `lutBase()`/`c`에 더했는지 확인한다.

## 3. 화면 (헤드리스 Chrome) — 화면·저장·열기를 건드렸을 때

CLAUDE.md "화면 (헤드리스 Chrome)"의 방식을 따른다. 처음 하면 오래 걸리는 부분만 짚는다.

- 확인용 HTML에서 `FilmSim_Web.html`을 `<iframe>`으로 띄우고, 결과를 `window.result`(문자열)에 둔다. 확인용 파일은 scratchpad에 둔다.
- `--virtual-time-budget` + `--dump-dom`은 워커를 기다리지 않는다. 대신 `--remote-debugging-port=9333`으로 띄우고 node가
  `http://127.0.0.1:9333/json`의 `webSocketDebuggerUrl`로 `Runtime.evaluate`를 0.5초마다 호출해 `window.result`가 생길 때까지 읽는다. 끝나면 `Browser.close`.
- iframe이 뜨자마자 `requestAnimationFrame`을 `setTimeout(…, 16)`으로 바꿔 끼운다(헤드리스에서 멈춤).
- 고정 시간 대신 조건을 기다린다: 사진 열기는 `#view` 너비와 알파 255, 저장은 `#save` 켜짐, 강도는 `#caption` 문자.
- 필름 카드를 누른 뒤에는 `#caption`이 그 필름 이름이 될 때까지 기다리고, 안 바뀌면 다시 누른다. `.film`은 매번 새로 찾는다.
- 저장하려면 필름을 먼저 골라야 한다(`.film` 0번은 "원본").
- 원본 크기 RAW 저장과 폴더 일괄 저장은 메모리를 많이 쓰니 한 번에 하나씩.

## 4. 바꾼 곳에 따라 더 볼 것

| 바꾼 곳 | 추가 확인 |
|---|---|
| 저장 / 폴더 일괄 저장 | 받은 ZIP의 항목·CRC·JPEG 시작과 끝, .NET `ZipFile`로 풀기. 나누기는 `ZIP_LIMIT`을 줄인 사본으로 |
| 강도 / 안내 문구 | 100% 초과에서 카메라 앱 필름이 보일 때 `#strengthNote`, 패널 조정이 있을 때 `#adjNote` |
| 브랜드 칩 | `BRAND_ORDER`와 `.chip-break` 줄 나눔(전체 / LR_ / FILM_) |
| 휴대폰 화면 | 820px 이하에서 Lightroom 패널이 사진 바로 아래에 오는지, 터치 대안 |
| 1280px 이하 | 톤 커브 프리셋 버튼 글자가 잘리지 않는지 |
| 표 다듬기, `limitFall` | `converter-tools.md`의 "표를 바꿨을 때" |
| guard(`GUARD_*`) | 하늘 노이즈 기준값, 단색 패치 가운데, ACROS 회색, 강도 0% 원본 |

## 5. 눈으로 볼 때

- 결과 그림은 `canvas.toDataURL()`을 `<pre>`에 적어 파일로 꺼낸다.
- 줄무늬·얼룩은 "픽셀 − 15×15 평균"을 8배로 키운 그림으로 본다.
- JPEG를 픽셀로 쓰려면 PowerShell `System.Drawing.Bitmap`의 `LockBits`(24bpp, BGR)로 푼다. BMP를 PNG로 저장할 때는 `ImageFormat::Png`를 지정한다.
- 시험 사진: `D:\JPG\DMC-LX2`의 `P1000059.JPG`(인형), `P1000099.JPG`(하늘). 하늘의 보라색 띠와 인형의 흰 띠는 표 변경 때 꼭 본다.
