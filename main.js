const TRIES = 15;
const LS_KEY = 'crossword_words';
const LS_MAX = 5 * 1024 * 1024;

let words = [];

let gSize = 10;
let gPlaced = [];
let gNumMap = new Map();
let gWordCells = new Set();
let gCellWords = new Map();
let gUserBoard = new Map();
let gCurrentClue = null;
let gActiveCells = new Set();
let gPendingCrossing = null;

// ─── LocalStorage 저장/로드 ──────────────────────────────────────────────────

function getLSSize() {
  let total = 0;
  for (const key of Object.keys(localStorage))
    total += (key.length + localStorage[key].length) * 2;
  return total;
}

function updateStorageBar() {
  const used = getLSSize();
  const pct = Math.min(100, (used / LS_MAX) * 100);
  const kb = (used / 1024).toFixed(1);
  const hasData = localStorage.getItem(LS_KEY) !== null;
  document.getElementById('storage-label').textContent =
    hasData ? `저장됨: ${kb} KB / 5 MB` : '저장된 데이터 없음';
  document.getElementById('storage-bar-fill').style.width = pct + '%';
  document.getElementById('storage-bar-fill').style.background = pct > 80 ? '#ff6b6b' : '#4a9eff';
}

function saveWords() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(words));
  } catch (e) {
    alert('LocalStorage 용량이 부족합니다.');
  }
  updateStorageBar();
}

function loadSavedWords() {
  const saved = localStorage.getItem(LS_KEY);
  if (saved) {
    words = JSON.parse(saved);
    document.getElementById('status').textContent = `저장된 데이터 로드: ${words.length}개`;
  }
  updateStorageBar();
}

function clearStorage() {
  if (!confirm('저장된 단어 데이터를 삭제할까요?')) return;
  localStorage.removeItem(LS_KEY);
  words = [];
  document.getElementById('status').textContent = '저장된 데이터를 삭제했습니다.';
  updateStorageBar();
}

document.addEventListener('DOMContentLoaded', loadSavedWords);

// ─── 엑셀 로드 ───────────────────────────────────────────────────────────────

document.getElementById('file').addEventListener('change', function(e) {
  const reader = new FileReader();
  reader.onload = function(evt) {
    const data = new Uint8Array(evt.target.result);
    const wb = XLSX.read(data, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const json = XLSX.utils.sheet_to_json(sheet);
    words = json
      .map(r => ({ answer: String(r['정답'] ?? ''), hint: String(r['문제'] ?? '') }))
      .filter(r => r.answer);
    document.getElementById('status').textContent = `로드 완료: ${words.length}개`;
    saveWords();
  };
  reader.readAsArrayBuffer(e.target.files[0]);
});

function downloadTemplate() {
  const sample = [
    { 정답: '사과', 문제: '빨갛고 달콤한 과일' },
    { 정답: '바나나', 문제: '원숭이가 좋아하는 노란 과일' },
    { 정답: '포도', 문제: '보라색 알갱이가 송이로 달린 과일' },
  ];
  const ws = XLSX.utils.json_to_sheet(sample, { header: ['정답', '문제'] });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  XLSX.writeFile(wb, '퍼즐_단어_양식.xlsx');
}

function getSize() {
  return Math.max(5, Math.min(25, parseInt(document.getElementById('sizeInput').value) || 10));
}

// ─── 생성 시작 (Web Worker) ───────────────────────────────────────────────────

function startGenerate() {
  const SIZE = getSize();
  const statusEl = document.getElementById('status');
  statusEl.textContent = '생성 중...';
  document.getElementById('board').innerHTML = '';
  document.getElementById('clues').innerHTML = '';

  const MAX_WORDS = SIZE * SIZE * 3;
  const filtered = words.filter(w => w.answer.length >= 2 && w.answer.length <= SIZE);
  if (filtered.length === 0) {
    statusEl.textContent = `배치 가능한 단어가 없습니다 (길이 2~${SIZE} 범위 확인)`;
    return;
  }

  const worker = new Worker('./worker.js');

  worker.onmessage = function({ data }) {
    if (data.type === 'progress') {
      statusEl.textContent = `생성 중... (${data.iter}/${data.total})`;
    } else if (data.type === 'done') {
      worker.terminate();
      const { placed, score } = data;
      const numMap = buildCellNumbers(placed);
      initGame(placed, numMap, SIZE);
      renderBoard();
      renderClues();
      statusEl.textContent = `완료 (채워진 칸: ${score} / ${SIZE * SIZE}, 단어: ${placed.length}개)`;
      document.getElementById('btn-print-preview').style.display = '';
    }
  };

  worker.onerror = function(e) {
    worker.terminate();
    statusEl.textContent = `오류: ${e.message}`;
  };

  worker.postMessage({ wordList: filtered, SIZE, TRIES, MAX_WORDS });
}

// ─── 번호 계산 (메인에서 처리) ───────────────────────────────────────────────

function buildCellNumbers(placed) {
  const numMap = new Map();
  let num = 1;
  const sorted = [...placed].sort((a, b) => a.x !== b.x ? a.x - b.x : a.y - b.y);
  for (const p of sorted) {
    const key = `${p.x},${p.y}`;
    if (!numMap.has(key)) numMap.set(key, num++);
  }
  return numMap;
}

// ─── 게임 초기화 ─────────────────────────────────────────────────────────────

function initGame(placed, numMap, SIZE) {
  gPlaced = placed;
  gNumMap = numMap;
  gSize = SIZE;
  gUserBoard.clear();
  gWordCells.clear();
  gCellWords.clear();

  for (const item of placed) {
    const dR = item.dir === 'V' ? 1 : 0, dC = item.dir === 'H' ? 1 : 0;
    for (let i = 0; i < item.answer.length; i++) {
      const key = `${item.x + dR * i},${item.y + dC * i}`;
      gWordCells.add(key);
      if (!gCellWords.has(key)) gCellWords.set(key, { H: null, V: null });
      gCellWords.get(key)[item.dir] = item;
    }
  }
}

// ─── 보드 렌더링 ─────────────────────────────────────────────────────────────

function renderBoard() {
  let html = '<table>';
  for (let x = 0; x < gSize; x++) {
    html += '<tr>';
    for (let y = 0; y < gSize; y++) {
      const key = `${x},${y}`;
      if (!gWordCells.has(key)) {
        html += '<td class="black"></td>';
        continue;
      }
      const num = gNumMap.get(key);
      const numSpan = num ? `<span class="cell-num">${num}</span>` : '';
      const char = gUserBoard.get(key) || '';
      const cls = 'word-cell' + (gActiveCells.has(key) ? ' active' : '');
      html += `<td class="${cls}" onclick="onCellClick(${x},${y})" data-x="${x}" data-y="${y}" onmouseenter="highlightClues(${x},${y})" onmouseleave="clearClueHighlight()">${numSpan}${char}</td>`;
    }
    html += '</tr>';
  }
  html += '</table>';
  document.getElementById('board').innerHTML = html;
}

// ─── 문제 목록 렌더링 ────────────────────────────────────────────────────────

function renderClues() {
  const horizontal = [], vertical = [];
  for (const p of gPlaced) {
    const num = gNumMap.get(`${p.x},${p.y}`);
    if (p.dir === 'H') horizontal.push({ num, ...p });
    else vertical.push({ num, ...p });
  }
  horizontal.sort((a, b) => a.num - b.num);
  vertical.sort((a, b) => a.num - b.num);

  function itemsHTML(list, dir) {
    return list.map(({ num, hint, answer }) =>
      `<div class="clue-item" data-num="${num}" data-dir="${dir}"
        onclick="openPopup(${num},'${dir}')"
        onmouseenter="previewClue(${num},'${dir}')"
        onmouseleave="clearDirPreview()">
        <b>${num}.</b><span>${hint || `(${answer.length}칸)`}</span>
      </div>`
    ).join('');
  }

  document.getElementById('clues').innerHTML = `
    <div class="clues">
      <div class="clue-section">
        <h3>가로 문제</h3>${itemsHTML(horizontal, 'H')}
      </div>
      <div class="clue-section">
        <h3>세로 문제</h3>${itemsHTML(vertical, 'V')}
      </div>
    </div>`;
}

// ─── 팝업 ────────────────────────────────────────────────────────────────────

function openPopup(num, dir) {
  const item = gPlaced.find(p => gNumMap.get(`${p.x},${p.y}`) === num && p.dir === dir);
  if (!item) return;

  gCurrentClue = { ...item, num };

  gActiveCells.clear();
  const dR = dir === 'V' ? 1 : 0, dC = dir === 'H' ? 1 : 0;
  for (let i = 0; i < item.answer.length; i++)
    gActiveCells.add(`${item.x + dR * i},${item.y + dC * i}`);
  renderBoard();

  document.getElementById('popup-label').textContent = `${num}번 ${dir === 'H' ? '가로' : '세로'}`;
  document.getElementById('popup-clue').textContent = item.hint || '';

  const input = document.getElementById('popup-input');
  input.maxLength = item.answer.length;
  input.value = '';

  document.getElementById('popup-overlay').classList.add('open');
  setTimeout(() => input.focus(), 0);
}

function confirmAnswer() {
  if (!gCurrentClue) return;
  const { answer, x, y, dir } = gCurrentClue;
  const val = document.getElementById('popup-input').value;
  const dR = dir === 'V' ? 1 : 0, dC = dir === 'H' ? 1 : 0;
  for (let i = 0; i < answer.length; i++) {
    const key = `${x + dR * i},${y + dC * i}`;
    const ch = val[i] || '';
    if (ch) gUserBoard.set(key, ch);
    else gUserBoard.delete(key);
  }
  closePopup();
}

function closePopup() {
  document.getElementById('popup-overlay').classList.remove('open');
  gActiveCells.clear();
  gCurrentClue = null;
  renderBoard();
}

function onOverlayClick(e) {
  if (e.target === document.getElementById('popup-overlay')) closePopup();
}

// ─── 셀 클릭 ─────────────────────────────────────────────────────────────────

function onCellClick(x, y) {
  const cell = gCellWords.get(`${x},${y}`);
  if (!cell) return;
  const { H, V } = cell;

  if (H && V) {
    gPendingCrossing = { H, V };

    const hBtn = document.getElementById('dir-h-btn');
    const vBtn = document.getElementById('dir-v-btn');
    hBtn.textContent = `가로 ${gNumMap.get(`${H.x},${H.y}`)}`;
    vBtn.textContent = `세로 ${gNumMap.get(`${V.x},${V.y}`)}`;

    hBtn.onmouseenter = () => previewWordCells(H);
    hBtn.onmouseleave = () => clearDirPreview();
    vBtn.onmouseenter = () => previewWordCells(V);
    vBtn.onmouseleave = () => clearDirPreview();

    document.getElementById('dir-overlay').classList.add('open');
  } else {
    const item = H || V;
    openPopup(gNumMap.get(`${item.x},${item.y}`), item.dir);
  }
}

function selectDir(dir) {
  clearDirPreview();
  document.getElementById('dir-overlay').classList.remove('open');
  if (!gPendingCrossing) return;
  const item = gPendingCrossing[dir];
  gPendingCrossing = null;
  if (item) openPopup(gNumMap.get(`${item.x},${item.y}`), item.dir);
}

function onDirOverlayClick(e) {
  if (e.target === document.getElementById('dir-overlay')) {
    clearDirPreview();
    document.getElementById('dir-overlay').classList.remove('open');
    gPendingCrossing = null;
  }
}

// ─── 방향 버튼 호버 미리보기 ─────────────────────────────────────────────────

function previewWordCells(item) {
  const dR = item.dir === 'V' ? 1 : 0, dC = item.dir === 'H' ? 1 : 0;
  for (let i = 0; i < item.answer.length; i++) {
    const td = document.querySelector(`td[data-x="${item.x + dR * i}"][data-y="${item.y + dC * i}"]`);
    if (td) td.classList.add('dir-preview');
  }
}

function clearDirPreview() {
  document.querySelectorAll('td.dir-preview').forEach(td => td.classList.remove('dir-preview'));
}

function previewClue(num, dir) {
  clearDirPreview();
  const item = gPlaced.find(p => gNumMap.get(`${p.x},${p.y}`) === num && p.dir === dir);
  if (item) previewWordCells(item);
}

// ─── 인쇄 미리보기 ───────────────────────────────────────────────────────────

function buildPrintBoard() {
  const cellSize = Math.min(36, Math.floor(680 / gSize));
  const numSize = Math.max(6, Math.floor(cellSize * 0.28));

  let html = '<table style="border-collapse:collapse;margin-bottom:20px">';
  for (let x = 0; x < gSize; x++) {
    html += '<tr>';
    for (let y = 0; y < gSize; y++) {
      const key = `${x},${y}`;
      if (!gWordCells.has(key)) {
        html += `<td style="width:${cellSize}px;height:${cellSize}px;background:#000;border:1px solid #000;box-sizing:border-box"></td>`;
        continue;
      }
      const num = gNumMap.get(key);
      const numSpan = num
        ? `<span style="position:absolute;top:1px;left:2px;font-size:${numSize}px;font-weight:normal;color:#333;line-height:1">${num}</span>`
        : '';
      html += `<td style="position:relative;width:${cellSize}px;height:${cellSize}px;border:1px solid #888;text-align:center;vertical-align:middle;box-sizing:border-box;background:#fff">${numSpan}</td>`;
    }
    html += '</tr>';
  }
  html += '</table>';
  return html;
}

function buildPrintClues() {
  const horizontal = [], vertical = [];
  for (const p of gPlaced) {
    const num = gNumMap.get(`${p.x},${p.y}`);
    if (p.dir === 'H') horizontal.push({ num, ...p });
    else vertical.push({ num, ...p });
  }
  horizontal.sort((a, b) => a.num - b.num);
  vertical.sort((a, b) => a.num - b.num);

  const itemsHTML = list => list.map(({ num, hint, answer }) =>
    `<div style="font-size:12px;margin:3px 0;display:flex;gap:6px">
      <b style="min-width:24px;text-align:right;flex-shrink:0">${num}.</b>
      <span>${hint || `(${answer.length}칸)`}</span>
    </div>`
  ).join('');

  return `
    <div style="display:flex;gap:40px;flex-wrap:wrap">
      <div>
        <h3 style="margin:0 0 8px;font-size:13px;border-bottom:2px solid #333;padding-bottom:3px">가로 문제</h3>
        ${itemsHTML(horizontal)}
      </div>
      <div>
        <h3 style="margin:0 0 8px;font-size:13px;border-bottom:2px solid #333;padding-bottom:3px">세로 문제</h3>
        ${itemsHTML(vertical)}
      </div>
    </div>`;
}

function openPrintPreview() {
  document.getElementById('print-board-wrap').innerHTML = buildPrintBoard();
  document.getElementById('print-clues-wrap').innerHTML = buildPrintClues();
  document.getElementById('print-overlay').classList.add('open');
}

function closePrintPreview() {
  document.getElementById('print-overlay').classList.remove('open');
}

// ─── 보드 호버 → 문제 하이라이트 ────────────────────────────────────────────

function highlightClues(x, y) {
  clearClueHighlight();
  const cell = gCellWords.get(`${x},${y}`);
  if (!cell) return;
  for (const dir of ['H', 'V']) {
    const item = cell[dir];
    if (!item) continue;
    const num = gNumMap.get(`${item.x},${item.y}`);
    const el = document.querySelector(`.clue-item[data-num="${num}"][data-dir="${dir}"]`);
    if (el) el.classList.add('highlighted');
  }
}

function clearClueHighlight() {
  document.querySelectorAll('.clue-item.highlighted').forEach(el => el.classList.remove('highlighted'));
}
