/**
 * Tiến Lên Miền Nam (13 lá) - Core Rules Engine
 * Ranks: 3(0), 4(1), 5(2), 6(3), 7(4), 8(5), 9(6), 10(7), J(8), Q(9), K(10), A(11), 2(12)
 * Suits: ♠(0) < ♣(1) < ♦(2) < ♥(3)
 */

export const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
export const SUITS = [
  { id: 0, symbol: '♠', name: 'Bích', color: 'black' },
  { id: 1, symbol: '♣', name: 'Chuồn', color: 'black' },
  { id: 2, symbol: '♦', name: 'Rô', color: 'red' },
  { id: 3, symbol: '♥', name: 'Cơ', color: 'red' }
];

export const COMBO_TYPES = {
  INVALID: 'INVALID',
  SINGLE: 'SINGLE',
  PAIR: 'PAIR',
  TRIPLE: 'TRIPLE',
  STRAIGHT: 'STRAIGHT',
  FOUR_OF_KIND: 'FOUR_OF_KIND',
  CONSECUTIVE_PAIRS: 'CONSECUTIVE_PAIRS'
};

export function createCard(rankIndex, suitIndex) {
  return {
    id: rankIndex * 4 + suitIndex,
    rank: rankIndex,
    suit: suitIndex,
    label: RANKS[rankIndex],
    symbol: SUITS[suitIndex].symbol,
    color: SUITS[suitIndex].color
  };
}

export function createDeck() {
  const deck = [];
  for (let r = 0; r < 13; r++) {
    for (let s = 0; s < 4; s++) {
      deck.push(createCard(r, s));
    }
  }
  return deck;
}

export function shuffleDeck(deck) {
  const arr = [...deck];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function sortCards(cards) {
  return [...cards].sort((a, b) => a.id - b.id);
}

export function dealTwoPlayers() {
  const deck = shuffleDeck(createDeck());
  const hostHand = sortCards(deck.slice(0, 13));
  const guestHand = sortCards(deck.slice(13, 26));
  return { hostHand, guestHand };
}

/**
 * Detect combo type of a selected set of cards
 */
export function evaluateCombo(rawCards) {
  if (!rawCards || rawCards.length === 0) {
    return { type: COMBO_TYPES.INVALID, label: 'Chưa chọn bài' };
  }

  const cards = sortCards(rawCards);
  const n = cards.length;
  const highest = cards[n - 1];

  // Single
  if (n === 1) {
    return {
      type: COMBO_TYPES.SINGLE,
      length: 1,
      highest,
      isPig: cards[0].rank === 12,
      label: cards[0].rank === 12 ? `Heo ${cards[0].symbol}` : `Lá ${cards[0].label}${cards[0].symbol}`
    };
  }

  // Pair
  if (n === 2 && cards[0].rank === cards[1].rank) {
    return {
      type: COMBO_TYPES.PAIR,
      length: 2,
      highest,
      isPigPair: cards[0].rank === 12,
      label: cards[0].rank === 12 ? 'Đôi Heo' : `Đôi ${cards[0].label}`
    };
  }

  // Triple
  if (n === 3 && cards.every(c => c.rank === cards[0].rank)) {
    return {
      type: COMBO_TYPES.TRIPLE,
      length: 3,
      highest,
      label: `Sám cô ${cards[0].label}`
    };
  }

  // Four of a kind (Tứ quý)
  if (n === 4 && cards.every(c => c.rank === cards[0].rank)) {
    return {
      type: COMBO_TYPES.FOUR_OF_KIND,
      length: 4,
      highest,
      label: `Tứ quý ${cards[0].label}`
    };
  }

  // Straight (Sảnh): 3+ consecutive ranks, NO 2 (rank 12)
  if (n >= 3) {
    const hasTwo = cards.some(c => c.rank === 12);
    if (!hasTwo) {
      let isStraight = true;
      for (let i = 1; i < n; i++) {
        if (cards[i].rank !== cards[i - 1].rank + 1) {
          isStraight = false;
          break;
        }
      }
      if (isStraight) {
        return {
          type: COMBO_TYPES.STRAIGHT,
          length: n,
          highest,
          label: `Sảnh ${n} lá (${cards[0].label}–${highest.label})`
        };
      }
    }
  }

  // Consecutive pairs (Đôi thông): 6, 8, 10, 12 cards (3+ pairs), NO 2 (rank 12)
  if (n >= 6 && n % 2 === 0) {
    const hasTwo = cards.some(c => c.rank === 12);
    if (!hasTwo) {
      let validPairs = true;
      const pairCount = n / 2;
      for (let i = 0; i < pairCount; i++) {
        const c1 = cards[i * 2];
        const c2 = cards[i * 2 + 1];
        if (c1.rank !== c2.rank) {
          validPairs = false;
          break;
        }
        if (i > 0 && c1.rank !== cards[(i - 1) * 2].rank + 1) {
          validPairs = false;
          break;
        }
      }
      if (validPairs) {
        return {
          type: COMBO_TYPES.CONSECUTIVE_PAIRS,
          length: n,
          pairCount,
          highest,
          label: `${pairCount} Đôi thông`
        };
      }
    }
  }

  return { type: COMBO_TYPES.INVALID, label: 'Bộ bài không hợp lệ' };
}

/**
 * Check if `nextCards` can beat `prevCards` in Tiến Lên Miền Nam.
 * Returns { valid: boolean, combo, isChop: boolean, reason?: string }
 */
export function canBeat(nextCards, prevCards) {
  const nextCombo = evaluateCombo(nextCards);
  if (nextCombo.type === COMBO_TYPES.INVALID) {
    return { valid: false, combo: nextCombo, isChop: false, reason: 'Bộ bài không hợp lệ!' };
  }

  // Free lead (empty table)
  if (!prevCards || prevCards.length === 0) {
    return { valid: true, combo: nextCombo, isChop: false };
  }

  const prevCombo = evaluateCombo(prevCards);

  // Standard same-type beat
  if (nextCombo.type === prevCombo.type && nextCombo.length === prevCombo.length) {
    if (nextCombo.highest.id > prevCombo.highest.id) {
      const isChop =
        nextCombo.type === COMBO_TYPES.FOUR_OF_KIND ||
        nextCombo.type === COMBO_TYPES.CONSECUTIVE_PAIRS;
      return { valid: true, combo: nextCombo, isChop };
    }
    return { valid: false, combo: nextCombo, isChop: false, reason: 'Bài phải lớn hơn bài trên bàn!' };
  }

  // --- Special Cutting Rules (Chặt Heo / Chặt Hàng) ---
  // 1. Single Pig (Heo lẻ): beaten by 3 đôi thông, 4 đôi thông, or Tứ quý
  if (prevCombo.type === COMBO_TYPES.SINGLE && prevCombo.isPig) {
    if (
      nextCombo.type === COMBO_TYPES.FOUR_OF_KIND ||
      (nextCombo.type === COMBO_TYPES.CONSECUTIVE_PAIRS && nextCombo.pairCount >= 3)
    ) {
      return { valid: true, combo: nextCombo, isChop: true, chopText: 'CHẶT HEO!' };
    }
  }

  // 2. Pair of Pigs (Đôi Heo): beaten by Tứ quý or 4+ đôi thông
  if (prevCombo.type === COMBO_TYPES.PAIR && prevCombo.isPigPair) {
    if (
      nextCombo.type === COMBO_TYPES.FOUR_OF_KIND ||
      (nextCombo.type === COMBO_TYPES.CONSECUTIVE_PAIRS && nextCombo.pairCount >= 4)
    ) {
      return { valid: true, combo: nextCombo, isChop: true, chopText: 'CHẶT ĐÔI HEO!' };
    }
  }

  // 3. 3 Đôi thông: beaten by Tứ quý or 4+ đôi thông
  if (prevCombo.type === COMBO_TYPES.CONSECUTIVE_PAIRS && prevCombo.pairCount === 3) {
    if (
      nextCombo.type === COMBO_TYPES.FOUR_OF_KIND ||
      (nextCombo.type === COMBO_TYPES.CONSECUTIVE_PAIRS && nextCombo.pairCount >= 4)
    ) {
      return { valid: true, combo: nextCombo, isChop: true, chopText: 'CHẶT 3 ĐÔI THÔNG!' };
    }
  }

  // 4. Tứ quý: beaten by 4+ đôi thông
  if (prevCombo.type === COMBO_TYPES.FOUR_OF_KIND) {
    if (nextCombo.type === COMBO_TYPES.CONSECUTIVE_PAIRS && nextCombo.pairCount >= 4) {
      return { valid: true, combo: nextCombo, isChop: true, chopText: 'CHẶT TỨ QUÝ!' };
    }
  }

  return { valid: false, combo: nextCombo, isChop: false, reason: 'Không thể chặn bộ bài này!' };
}

/**
 * Check Instant Win (Tới Trắng) right after dealing 13 cards
 */
export function checkInstantWin(hand) {
  const sorted = sortCards(hand);
  // Tứ quý Heo (four 2s)
  const twos = sorted.filter(c => c.rank === 12);
  if (twos.length === 4) {
    return { win: true, reason: 'TỚI TRẮNG — Tứ Quý Heo!' };
  }

  // Sảnh rồng (3 through A)
  const uniqueNonTwos = new Set(sorted.filter(c => c.rank < 12).map(c => c.rank));
  if (uniqueNonTwos.size === 12) {
    return { win: true, reason: 'TỚI TRẮNG — Sảnh Rồng 3–A!' };
  }

  // 6 đôi
  const rankCounts = {};
  for (const c of sorted) {
    rankCounts[c.rank] = (rankCounts[c.rank] || 0) + 1;
  }
  let pairTotal = 0;
  for (const r in rankCounts) {
    pairTotal += Math.floor(rankCounts[r] / 2);
  }
  if (pairTotal >= 6) {
    return { win: true, reason: 'TỚI TRẮNG — 6 Đôi!' };
  }

  return { win: false };
}

/**
 * Check if remaining hand has "Thối Heo / Thối Hàng" penalty at end of round
 */
export function checkPenalty(losingHand) {
  const twos = losingHand.filter(c => c.rank === 12);
  if (twos.length > 0) {
    return `Thối ${twos.length} Heo!`;
  }
  return '';
}

/**
 * Simple AI Bot for Solo practice mode
 */
export function chooseBotMove(hand, tableCards) {
  const sorted = sortCards(hand);

  // Helper to group cards by rank
  const byRank = {};
  for (const c of sorted) {
    if (!byRank[c.rank]) byRank[c.rank] = [];
    byRank[c.rank].push(c);
  }

  // Free lead: try to play a straight, pair, or lowest single
  if (!tableCards || tableCards.length === 0) {
    // Try straight of length >= 3 starting from lowest non-2
    const nonTwos = sorted.filter(c => c.rank < 12);
    const uniqueRanks = [...new Set(nonTwos.map(c => c.rank))].sort((a, b) => a - b);
    for (let i = 0; i < uniqueRanks.length; i++) {
      let run = [byRank[uniqueRanks[i]][0]];
      for (let j = i + 1; j < uniqueRanks.length; j++) {
        if (uniqueRanks[j] === uniqueRanks[j - 1] + 1) {
          run.push(byRank[uniqueRanks[j]][0]);
        } else {
          break;
        }
      }
      if (run.length >= 3) return run;
    }

    // Try lowest pair (non-2)
    for (const r of Object.keys(byRank).map(Number).sort((a, b) => a - b)) {
      if (r < 12 && byRank[r].length === 2) return byRank[r];
    }

    // Otherwise lowest single
    return [sorted[0]];
  }

  const prevCombo = evaluateCombo(tableCards);

  if (prevCombo.type === COMBO_TYPES.SINGLE) {
    const candidate = sorted.find(c => c.id > prevCombo.highest.id);
    if (candidate) return [candidate];
    // Try Tứ quý if pig
    if (prevCombo.isPig) {
      for (const r of Object.keys(byRank).map(Number).sort((a, b) => a - b)) {
        if (byRank[r].length === 4) return byRank[r];
      }
    }
    return null;
  }

  if (prevCombo.type === COMBO_TYPES.PAIR) {
    for (const r of Object.keys(byRank).map(Number).sort((a, b) => a - b)) {
      if (byRank[r].length >= 2) {
        const pair = byRank[r].slice(-2);
        if (canBeat(pair, tableCards).valid) return pair;
      }
    }
    return null;
  }

  if (prevCombo.type === COMBO_TYPES.TRIPLE) {
    for (const r of Object.keys(byRank).map(Number).sort((a, b) => a - b)) {
      if (byRank[r].length >= 3) {
        const triple = byRank[r].slice(-3);
        if (canBeat(triple, tableCards).valid) return triple;
      }
    }
    return null;
  }

  if (prevCombo.type === COMBO_TYPES.STRAIGHT) {
    const needLen = prevCombo.length;
    const ranks = Object.keys(byRank).map(Number).filter(r => r < 12).sort((a, b) => a - b);
    for (let i = 0; i <= ranks.length - needLen; i++) {
      let ok = true;
      for (let k = 1; k < needLen; k++) {
        if (ranks[i + k] !== ranks[i + k - 1] + 1) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const straight = [];
        for (let k = 0; k < needLen; k++) {
          const group = byRank[ranks[i + k]];
          // Use highest suit on the final card to maximize beat chance
          straight.push(k === needLen - 1 ? group[group.length - 1] : group[0]);
        }
        if (canBeat(straight, tableCards).valid) return straight;
      }
    }
    return null;
  }

  return null;
}

/**
 * Group & sort hand by Tiến Lên combos (Sảnh, Tứ quý, Sám cô, Đôi, Rác, Heo at end)
 */
export function sortHandByCombos(hand) {
  const pool = sortCards(hand);
  const used = new Set();
  const result = [];

  const take = cards => {
    cards.forEach(c => {
      used.add(c.id);
      result.push(c);
    });
  };

  const remaining = () => pool.filter(c => !used.has(c.id));

  // Group helper
  const groupByRank = cards => {
    const map = {};
    for (const c of cards) {
      if (!map[c.rank]) map[c.rank] = [];
      map[c.rank].push(c);
    }
    return map;
  };

  // 1. Tứ quý (non-2 first, then 2)
  let byRank = groupByRank(remaining());
  for (const r of Object.keys(byRank).map(Number).sort((a, b) => a - b)) {
    if (byRank[r].length === 4) take(byRank[r]);
  }

  // 2. Đôi thông (3+ consecutive pairs, no 2)
  byRank = groupByRank(remaining());
  const pairRanks = Object.keys(byRank)
    .map(Number)
    .filter(r => r < 12 && byRank[r].length >= 2)
    .sort((a, b) => a - b);

  let i = 0;
  while (i < pairRanks.length) {
    let j = i;
    while (j + 1 < pairRanks.length && pairRanks[j + 1] === pairRanks[j] + 1) {
      j++;
    }
    if (j - i + 1 >= 3) {
      const seq = [];
      for (let k = i; k <= j; k++) {
        seq.push(byRank[pairRanks[k]][0], byRank[pairRanks[k]][1]);
      }
      take(seq);
    }
    i = j + 1;
  }

  // 3. Sảnh (3+ consecutive ranks, no 2)
  let foundStraight = true;
  while (foundStraight) {
    foundStraight = false;
    byRank = groupByRank(remaining().filter(c => c.rank < 12));
    const ranks = Object.keys(byRank).map(Number).sort((a, b) => a - b);
    let bestStart = -1;
    let bestLen = 0;
    for (let s = 0; s < ranks.length; s++) {
      let e = s;
      while (e + 1 < ranks.length && ranks[e + 1] === ranks[e] + 1) e++;
      const len = e - s + 1;
      if (len >= 3 && len > bestLen) {
        bestLen = len;
        bestStart = s;
      }
    }
    if (bestLen >= 3) {
      const straight = [];
      for (let k = bestStart; k < bestStart + bestLen; k++) {
        straight.push(byRank[ranks[k]][0]);
      }
      take(straight);
      foundStraight = true;
    }
  }

  // 4. Sám cô (non-2)
  byRank = groupByRank(remaining());
  for (const r of Object.keys(byRank).map(Number).sort((a, b) => a - b)) {
    if (r < 12 && byRank[r].length === 3) take(byRank[r]);
  }

  // 5. Đôi (non-2)
  byRank = groupByRank(remaining());
  for (const r of Object.keys(byRank).map(Number).sort((a, b) => a - b)) {
    if (r < 12 && byRank[r].length === 2) take(byRank[r]);
  }

  // 6. Remaining singles & 2s (sorted ascending)
  take(remaining());
  return result;
}

/**
 * Find all valid prioritized plays for the current turn.
 * Returns an array of card arrays (each is a valid move), best/most economical first.
 */
export function findPlayableCombos(hand, tableCards) {
  const sorted = sortCards(hand);
  const byRank = {};
  for (const c of sorted) {
    if (!byRank[c.rank]) byRank[c.rank] = [];
    byRank[c.rank].push(c);
  }
  const ranksAsc = Object.keys(byRank).map(Number).sort((a, b) => a - b);
  const moves = [];
  const seenKeys = new Set();

  const addMove = cards => {
    const ordered = sortCards(cards);
    const key = ordered.map(c => c.id).join(',');
    if (seenKeys.has(key)) return;
    if (canBeat(ordered, tableCards).valid) {
      seenKeys.add(key);
      moves.push(ordered);
    }
  };

  // Helper: collect all consecutive pairs of exact pairCount
  const collectConsecutivePairs = pairCount => {
    const pRanks = ranksAsc.filter(r => r < 12 && byRank[r].length >= 2);
    for (let i = 0; i <= pRanks.length - pairCount; i++) {
      let ok = true;
      for (let k = 1; k < pairCount; k++) {
        if (pRanks[i + k] !== pRanks[i + k - 1] + 1) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const combo = [];
        for (let k = 0; k < pairCount; k++) {
          const g = byRank[pRanks[i + k]];
          combo.push(g[g.length - 2], g[g.length - 1]);
        }
        addMove(combo);
      }
    }
  };

  // Helper: collect all Tứ quý
  const collectQuads = () => {
    for (const r of ranksAsc) {
      if (byRank[r].length === 4) addMove(byRank[r]);
    }
  };

  // CASE 1: Free lead (empty table) -> prioritize shedding multi-card combos first
  if (!tableCards || tableCards.length === 0) {
    // Straights (longest/lowest first, no 2)
    const nonTwoRanks = ranksAsc.filter(r => r < 12);
    for (let i = 0; i < nonTwoRanks.length; i++) {
      let run = [byRank[nonTwoRanks[i]][0]];
      for (let j = i + 1; j < nonTwoRanks.length; j++) {
        if (nonTwoRanks[j] === nonTwoRanks[j - 1] + 1) {
          run.push(byRank[nonTwoRanks[j]][0]);
          if (run.length >= 3) addMove([...run]);
        } else {
          break;
        }
      }
    }
    // Sort straights longest first, then lowest rank
    moves.sort((a, b) => b.length - a.length || a[0].id - b[0].id);

    // Consecutive pairs & Quads
    collectConsecutivePairs(4);
    collectConsecutivePairs(3);
    collectQuads();

    // Triples (non-2 first)
    for (const r of ranksAsc) {
      if (byRank[r].length >= 3) addMove(byRank[r].slice(0, 3));
    }
    // Pairs (non-2 first)
    for (const r of ranksAsc) {
      if (byRank[r].length >= 2) addMove(byRank[r].slice(0, 2));
    }
    // Singles (lowest first)
    for (const c of sorted) {
      addMove([c]);
    }
    return moves;
  }

  // CASE 2: Responding to tableCards
  const prev = evaluateCombo(tableCards);

  if (prev.type === COMBO_TYPES.SINGLE) {
    for (const c of sorted) {
      if (c.id > prev.highest.id) addMove([c]);
    }
    if (prev.isPig) {
      collectConsecutivePairs(3);
      collectQuads();
      collectConsecutivePairs(4);
    }
  } else if (prev.type === COMBO_TYPES.PAIR) {
    for (const r of ranksAsc) {
      const g = byRank[r];
      if (g.length >= 2) {
        // Prefer smallest winning pair of this rank
        let chosen = null;
        for (let a = 0; a < g.length; a++) {
          for (let b = a + 1; b < g.length; b++) {
            const pair = [g[a], g[b]];
            if (canBeat(pair, tableCards).valid) {
              chosen = pair;
              break;
            }
          }
          if (chosen) break;
        }
        if (chosen) addMove(chosen);
      }
    }
    if (prev.isPigPair) {
      collectQuads();
      collectConsecutivePairs(4);
    }
  } else if (prev.type === COMBO_TYPES.TRIPLE) {
    for (const r of ranksAsc) {
      if (byRank[r].length >= 3) addMove(byRank[r].slice(0, 3));
    }
  } else if (prev.type === COMBO_TYPES.STRAIGHT) {
    const needLen = prev.length;
    const nonTwoRanks = ranksAsc.filter(r => r < 12);
    for (let i = 0; i <= nonTwoRanks.length - needLen; i++) {
      let ok = true;
      for (let k = 1; k < needLen; k++) {
        if (nonTwoRanks[i + k] !== nonTwoRanks[i + k - 1] + 1) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const straight = [];
        for (let k = 0; k < needLen; k++) {
          const g = byRank[nonTwoRanks[i + k]];
          straight.push(k === needLen - 1 ? g[g.length - 1] : g[0]);
        }
        addMove(straight);
      }
    }
  } else if (prev.type === COMBO_TYPES.CONSECUTIVE_PAIRS) {
    collectConsecutivePairs(prev.pairCount);
    if (prev.pairCount === 3) {
      collectQuads();
      collectConsecutivePairs(4);
    }
  } else if (prev.type === COMBO_TYPES.FOUR_OF_KIND) {
    collectQuads();
    collectConsecutivePairs(4);
  }

  return moves;
}

/**
 * Sort hand prioritizing cards that can be played on the current turn!
 * Moves the best playable combo(s) to the left, followed by remaining cards grouped by combos.
 */
export function sortHandForTurn(hand, tableCards) {
  const playable = findPlayableCombos(hand, tableCards);
  if (playable.length === 0) {
    return { sorted: sortHandByCombos(hand), highlightIds: new Set() };
  }

  // Highlight & bring to front the top recommended move (plus other immediate beaters if single/pair)
  const frontIds = new Set();
  const frontCards = [];
  const topMove = playable[0];
  topMove.forEach(c => {
    frontIds.add(c.id);
    frontCards.push(c);
  });

  // Also gather remaining cards sorted by combos
  const rest = hand.filter(c => !frontIds.has(c.id));
  const sortedRest = sortHandByCombos(rest);

  return {
    sorted: [...frontCards, ...sortedRest],
    highlightIds: frontIds
  };
}

