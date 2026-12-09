# raw.js (RAW 현상) 수정

## 시작 전에

- 사용자가 정한 것: Sony RAW는 언제나 표준 스타일로 현상, 노이즈 감소는 빼거나 끄지 않는다. 이 둘에 걸리면 멈추고 묻는다.
- 새 제조사는 `{w, h, data, cfa, black, white, wb}`를 돌려주는 함수를 만들어 `develop()`에 넘기고, 확장자를 `isRaw()`에 더한다.
- 실제 파일이 없는 기종·압축 방식은 읽는다고 약속하지 않는다. `supported: false`로 미리보기 JPEG를 쓰게 하는 것이 기본이다.

## 구조만 바꿨을 때 (결과가 같아야 함)

1. `git show HEAD:raw.js`를 scratchpad에 꺼내 예전 파일로 둔다.
2. 두 파일을 node에서 같은 입력으로 돌려 RGBA가 **바이트 단위로 같은지** 본다(`window`를 빈 객체로 두고 `eval`).
3. 노이즈 감소가 있으므로 두 쪽이 그대로는 다르다. 새 파일의 소스 문자열에서 `fixDefects(…)`와 `denoise(…)` 호출을 빼고,
   출력에서 `P.L`·`fU`·`fV` 대신 `P.Y`·`P.U`·`P.V`를 쓰게 바꾼 뒤 비교한다.
4. 방향(orientation) 1, 3, 6(가능하면 8도)에서 모두 본다.
5. 실제 파일이 없으면 작은 비압축 TIFF나 Panasonic 파일을 직접 만든다.
6. 원본 크기 RAW 현상에는 `node --max-old-space-size=4096`이 필요하다.

## 워커를 건드렸을 때

- `developRows`가 새 상수나 함수를 쓰면 `rawWorkerCode()` 목록에도 더한다. 빠뜨리면 워커에서 ReferenceError가 나고, 그때는 조용히 페이지에서 다시 현상하므로 **눈에 띄지 않는다**. 그래서 워커 경로가 실제로 쓰였는지 따로 확인한다.
- node에서 가짜 워커(Blob 문자열을 `new Function('self','postMessage',code)`로 돌리고 `structuredClone`으로 메시지 전달)로 `developAsync()`와 `develop()`의 해시가 같은지 본다.
- Chrome 실제 워커 결과도 본다(`verify-changes.md` 3번의 DevTools 방식).
- `NR_STRIP`은 4의 배수, `NR_MARGIN`은 16(¼ 크기 필터 때문)을 지킨다.

## 노이즈·톤을 바꿨을 때 (결과가 달라짐)

- 같은 영역에서 Y, Cb, Cr마다 "픽셀 − 7×7 평균"의 표준편차를 재서 카메라 JPEG와 비교한다. 굵은 얼룩은 4×4 평균으로 줄인 뒤 따로 잰다.
- 100% 크기로 잘라 눈으로 본다(하늘 같은 평평한 곳, 어두운 곳, 글자 같은 가는 곳). 띠 경계(256줄마다)와 나무껍질 같은 세부가 남았는지도 본다.
- LR 프로필은 얼룩을 키우므로 대비가 센 M9 Standard로도 본다.
- CLAUDE.md의 "α7 노이즈 감소 기준값", LX2 기준값과 비교하고, 달라졌다면 새 수치로 CLAUDE.md를 고친다.
- 카메라 미리보기와 채널 평균을 비교한다(α7 IV는 0.4 이내가 기준이었음).

## 파일 읽기를 바꿨을 때

- 확인한 실제 파일(ILCE-7M4 비압축·무손실 L·손실, ILCE-7 손실, DMC-LX2 비압축)로 다시 연다. 여는 파일이 없으면 "그 기종은 확인 안 함"이라고 적는다.
- 헤드리스 Chrome은 큰 RAW를 비동기로 읽으면 다 읽기 전에 결과를 내보낸다. `<script>` 안에서 동기 `XMLHttpRequest`로 읽고 바로 `CameraRaw.open(…).develop()`한다.
- 가장자리를 자르는 코드(`defaultCrop`, `sonyTrim`)를 고쳤다면 마지막 열·줄에 가로 줄무늬가 번지지 않는지 본다.
