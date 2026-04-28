const MAX_FILL = 0.85;

function createBoard(SIZE) {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(''));
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function addToCharMap(charMap, c, x, y) {
  if (!charMap.has(c)) charMap.set(c, []);
  charMap.get(c).push({ x, y });
}

function evalPlace(board, SIZE, word, x, y, dir, strict) {
  const dR = dir === 'V' ? 1 : 0;
  const dC = dir === 'H' ? 1 : 0;
  let crossings = 0;
  for (let i = 0; i < word.length; i++) {
    const nx = x + dR * i, ny = y + dC * i;
    if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) return null;
    const cur = board[nx][ny];
    if (cur && cur !== word[i]) return null;
    if (cur === word[i]) {
      crossings++;
    } else {
      if (dR === 0 && (board[nx - 1]?.[ny] || board[nx + 1]?.[ny])) return null;
      if (dC === 0 && (board[nx]?.[ny - 1] || board[nx]?.[ny + 1])) return null;
    }
  }
  if (board[x - dR]?.[y - dC] || board[x + dR * word.length]?.[y + dC * word.length]) return null;
  return (strict && crossings === 0) ? null : crossings;
}

function createFreeTracker(SIZE) {
  const range = Array.from({ length: SIZE }, (_, i) => i);
  return {
    hFree: Array.from({ length: SIZE }, () => [...range]),
    vFree: Array.from({ length: SIZE }, () => [...range]),
  };
}

function trackerRemove(arr, val) {
  const i = arr.indexOf(val);
  if (i !== -1) arr.splice(i, 1);
}

function trackerOnCell(tracker, SIZE, x, y) {
  for (let rx = x - 1; rx <= x + 1; rx++)
    if (rx >= 0 && rx < SIZE) trackerRemove(tracker.hFree[rx], y);
  for (let cy = y - 1; cy <= y + 1; cy++)
    if (cy >= 0 && cy < SIZE) trackerRemove(tracker.vFree[cy], x);
}

function placeOnBoard(board, charMap, word, x, y, dir, tracker, SIZE) {
  const dR = dir === 'V' ? 1 : 0, dC = dir === 'H' ? 1 : 0;
  let newCells = 0;
  for (let i = 0; i < word.length; i++) {
    const nx = x + dR * i, ny = y + dC * i;
    if (!board[nx][ny]) {
      board[nx][ny] = word[i];
      addToCharMap(charMap, word[i], nx, ny);
      if (tracker) trackerOnCell(tracker, SIZE, nx, ny);
      newCells++;
    }
  }
  return newCells;
}

function placeStrict(board, SIZE, charMap, filledRef, placed, tracker, item) {
  const { answer, hint } = item;
  const candidates = [];
  for (let wi = 0; wi < answer.length; wi++) {
    const positions = charMap.get(answer[wi]);
    if (!positions) continue;
    for (const { x, y } of positions) {
      const hs = evalPlace(board, SIZE, answer, x, y - wi, 'H', true);
      if (hs !== null) candidates.push({ x, y: y - wi, dir: 'H', score: hs });
      const vs = evalPlace(board, SIZE, answer, x - wi, y, 'V', true);
      if (vs !== null) candidates.push({ x: x - wi, y, dir: 'V', score: vs });
    }
  }
  if (candidates.length === 0) return false;
  candidates.sort((a, b) => b.score - a.score);
  const pick = candidates[Math.floor(Math.random() * Math.min(5, candidates.length))];
  filledRef.count += placeOnBoard(board, charMap, answer, pick.x, pick.y, pick.dir, tracker, SIZE);
  placed.push({ answer, hint, x: pick.x, y: pick.y, dir: pick.dir });
  return true;
}

function placeFirst(board, SIZE, charMap, filledRef, placed, tracker, item) {
  const { answer, hint } = item;
  const dir = Math.random() < 0.5 ? 'H' : 'V';
  const len = answer.length;

  const baseX = dir === 'H' ? Math.floor(SIZE / 2) : Math.floor((SIZE - len) / 2);
  const baseY = dir === 'H' ? Math.floor((SIZE - len) / 2) : Math.floor(SIZE / 2);

  const spread = Math.max(1, Math.floor(SIZE / 8));
  const rand = n => Math.floor(Math.random() * (2 * n + 1)) - n;

  const maxX = dir === 'V' ? SIZE - len : SIZE - 1;
  const maxY = dir === 'H' ? SIZE - len : SIZE - 1;
  const x = Math.max(0, Math.min(maxX, baseX + rand(spread)));
  const y = Math.max(0, Math.min(maxY, baseY + rand(spread)));

  filledRef.count += placeOnBoard(board, charMap, answer, x, y, dir, tracker, SIZE);
  placed.push({ answer, hint, x, y, dir });
  return true;
}

function placeLoose(board, SIZE, charMap, filledRef, placed, tracker, item) {
  const { answer, hint } = item;
  const L = answer.length;
  const candidates = [];

  for (let isH = 1; isH >= 0; isH--) {
    const dir = isH ? 'H' : 'V';
    for (let outer = 0; outer < SIZE; outer++) {
      const free = isH ? tracker.hFree[outer] : tracker.vFree[outer];
      if (free.length < L) continue;

      let rs = 0;
      for (let i = 1; i <= free.length; i++) {
        if (i < free.length && free[i] === free[i - 1] + 1) continue;

        const runLen = i - rs;
        if (runLen >= L) {
          const rStart = free[rs], rEnd = free[i - 1];
          const leftOk  = rStart === 0     || !(isH ? board[outer][rStart - 1]  : board[rStart - 1]?.[outer]);
          const rightOk = rEnd + 1 >= SIZE || !(isH ? board[outer][rEnd + 1]    : board[rEnd + 1]?.[outer]);
          const from = leftOk  ? rStart     : rStart + 1;
          const to   = rightOk ? rEnd - L + 1 : rEnd - L;
          for (let inner = from; inner <= to; inner++)
            candidates.push(isH ? { x: outer, y: inner, dir } : { x: inner, y: outer, dir });
        }
        rs = i;
      }
    }
  }

  if (candidates.length === 0) return false;
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  filledRef.count += placeOnBoard(board, charMap, answer, pick.x, pick.y, pick.dir, tracker, SIZE);
  placed.push({ answer, hint, x: pick.x, y: pick.y, dir: pick.dir });
  return true;
}

function buildOnce(wordList, SIZE) {
  const board = createBoard(SIZE);
  const charMap = new Map();
  const filledRef = { count: 0 };
  const placed = [];
  const tracker = createFreeTracker(SIZE);
  const total = SIZE * SIZE;
  let loosePending = [];
  for (const item of wordList) {
    if (filledRef.count / total >= MAX_FILL) break;
    if (charMap.size === 0) placeFirst(board, SIZE, charMap, filledRef, placed, tracker, item);
    else if (!placeStrict(board, SIZE, charMap, filledRef, placed, tracker, item)) loosePending.push(item);
  }
  // 연쇄 교차: 교차 성공이 하나라도 있으면 재순회 (새로 생긴 글자로 이전 실패 단어가 교차 가능해질 수 있음)
  let changed = true;
  while (changed && loosePending.length > 0) {
    changed = false;
    const next = [];
    for (const item of loosePending) {
      if (filledRef.count / total >= MAX_FILL) break;
      if (placeStrict(board, SIZE, charMap, filledRef, placed, tracker, item)) {
        changed = true;
      } else {
        next.push(item);
      }
    }
    loosePending = next;
  }

  // 끝까지 교차 불가한 단어만 빈칸에 배치
  for (const item of loosePending) {
    if (filledRef.count / total >= MAX_FILL) break;
    placeLoose(board, SIZE, charMap, filledRef, placed, tracker, item);
  }
  return { board, placed, score: filledRef.count };
}

self.onmessage = function({ data }) {
  const { wordList, SIZE, TRIES, MAX_WORDS } = data;
  let bestPlaced = null, bestScore = -1;

  for (let iter = 0; iter < TRIES; iter++) {
    const list = shuffle([...wordList])
      .sort((a, b) => b.answer.length - a.answer.length)
      .slice(0, MAX_WORDS);
    const { placed, score } = buildOnce(list, SIZE);
    if (score > bestScore) { bestScore = score; bestPlaced = placed; }
    self.postMessage({ type: 'progress', iter: iter + 1, total: TRIES });
  }

  self.postMessage({ type: 'done', placed: bestPlaced, score: bestScore });
};
