const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static(path.join(__dirname, 'public')));

const EDITIONS = {
  '2019': {
    name: '2019 修訂版',
    minPlayers: 2,
    maxPlayers: 6,
    tokensToWin: { 2: 6, 3: 5, 4: 4, 5: 3, 6: 3 },
    cards: [
      { id: 'spy',        name: '間諜',     value: 0, count: 2 },
      { id: 'guard',      name: '衛兵',     value: 1, count: 6 },
      { id: 'priest',     name: '神父',     value: 2, count: 2 },
      { id: 'baron',      name: '男爵',     value: 3, count: 2 },
      { id: 'handmaid',   name: '侍女',     value: 4, count: 2 },
      { id: 'prince',     name: '王子',     value: 5, count: 2 },
      { id: 'chancellor', name: '宰相',     value: 6, count: 2 },
      { id: 'king',       name: '國王',     value: 7, count: 1 },
      { id: 'countess',   name: '伯爵夫人', value: 8, count: 1 },
      { id: 'princess',   name: '公主',     value: 9, count: 1 }
    ]
  },
  'classic': {
    name: '2012 經典版',
    minPlayers: 2,
    maxPlayers: 4,
    tokensToWin: { 2: 7, 3: 5, 4: 4 },
    cards: [
      { id: 'guard',    name: '衛兵',     value: 1, count: 5 },
      { id: 'priest',   name: '神父',     value: 2, count: 2 },
      { id: 'baron',    name: '男爵',     value: 3, count: 2 },
      { id: 'handmaid', name: '侍女',     value: 4, count: 2 },
      { id: 'prince',   name: '王子',     value: 5, count: 2 },
      { id: 'king',     name: '國王',     value: 6, count: 1 },
      { id: 'countess', name: '伯爵夫人', value: 7, count: 1 },
      { id: 'princess', name: '公主',     value: 8, count: 1 }
    ]
  }
};

const BOT_NAMES = ['維維安小姐', '艾歷斯公爵', '美娜伯爵夫人', '薛德烈騎士', '菲雅女男爵', '卡西安勳爵'];
const rooms = new Map();

function getCardDef(cardId, edition) {
  return EDITIONS[edition].cards.find((c) => c.id === cardId);
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? generateRoomCode() : code;
}

function buildDeck(edition) {
  const deck = [];
  for (const c of EDITIONS[edition].cards) {
    for (let i = 0; i < c.count; i++) deck.push(c.id);
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function mustPlayCountess(hand) {
  return hand.includes('countess') && (hand.includes('king') || hand.includes('prince'));
}

function getValidTargets(game, actorId, includeSelf) {
  return game.players.filter((p) => !p.eliminated && !p.protected && (includeSelf || p.id !== actorId));
}

function broadcastLobby(room) {
  io.to(room.code).emit('lobby_update', {
    code: room.code,
    edition: room.edition,
    hostId: room.hostId,
    players: room.players.map((p) => ({ id: p.id, name: p.name, isBot: p.isBot }))
  });
}

function broadcastState(room) {
  const g = room.game;
  if (!g) return;
  const revealAll = g.phase === 'round_end' || g.phase === 'game_end';

  for (const p of g.players) {
    if (p.isBot || !p.socketId) continue;
    const sanitized = {
      edition: g.edition,
      round: g.round,
      targetTokens: g.targetTokens,
      deckCount: g.deck.length,
      removedFaceUp: g.removedFaceUp,
      removedFaceDown: revealAll ? g.removedFaceDown : null,
      turnIndex: g.turnIndex,
      phase: g.phase,
      awaitingChancellor: g.awaitingChancellor,
      lastWinners: g.lastWinners,
      spyBonusWinner: g.spyBonusWinner,
      roundEndReason: g.roundEndReason || '',
      log: g.log.slice(0, 60),
      players: g.players.map((pl) => ({
        id: pl.id,
        name: pl.name,
        isBot: pl.isBot,
        tokens: pl.tokens,
        discards: pl.discards,
        eliminated: pl.eliminated,
        protected: pl.protected,
        hand: (pl.id === p.id || revealAll) ? pl.hand : pl.hand.map(() => 'hidden')
      }))
    };
    io.to(p.socketId).emit('game_state', sanitized);
  }
}

function startNewRound(room, startingPlayerId) {
  const g = room.game;
  g.round += 1;
  g.deck = buildDeck(g.edition);
  g.removedFaceDown = g.deck.pop();
  g.removedFaceUp = g.players.length === 2 ? [g.deck.pop(), g.deck.pop(), g.deck.pop()] : [];

  g.players.forEach((p) => {
    p.hand = [g.deck.pop()];
    p.discards = [];
    p.eliminated = false;
    p.protected = false;
  });

  g.phase = 'playing';
  g.awaitingChancellor = null;
  g.lastWinners = [];
  g.spyBonusWinner = null;
  g.roundEndReason = '';
  g.turnIndex = Math.max(0, g.players.findIndex((p) => p.id === startingPlayerId));
  g.log.unshift(`第 ${g.round} 回合開始！由 ${g.players[g.turnIndex].name} 先行。`);
  beginTurn(room);
}

function beginTurn(room) {
  const g = room.game;
  const cp = g.players[g.turnIndex];
  cp.protected = false;
  if (g.deck.length > 0) {
    cp.hand.push(g.deck.pop());
  }
  broadcastState(room);

  if (cp.isBot && g.phase === 'playing') {
    setTimeout(() => runBotTurn(room, cp), 850);
  }
}

function eliminatePlayer(game, player, reason) {
  player.eliminated = true;
  while (player.hand.length > 0) {
    player.discards.push(player.hand.pop());
  }
  game.log.unshift(`${player.name} 出局（${reason}）。`);
}

function advanceTurn(room) {
  const g = room.game;
  const alive = g.players.filter((p) => !p.eliminated);
  if (alive.length <= 1) {
    endRound(room, alive.map((p) => p.id), '成為場上最後一位未出局嘅追求者！');
    return;
  }
  if (g.deck.length === 0) {
    endRoundByShowdown(room);
    return;
  }
  let next = (g.turnIndex + 1) % g.players.length;
  while (g.players[next].eliminated) {
    next = (next + 1) % g.players.length;
  }
  g.turnIndex = next;
  beginTurn(room);
}

function endRoundByShowdown(room) {
  const g = room.game;
  const alive = g.players.filter((p) => !p.eliminated);
  let bestVal = -1;
  let contenders = [];
  for (const p of alive) {
    const val = getCardDef(p.hand[0], g.edition).value;
    if (val > bestVal) {
      bestVal = val;
      contenders = [p];
    } else if (val === bestVal) {
      contenders.push(p);
    }
  }
  let reason = `牌庫抽晒！手牌最大（${getCardDef(contenders[0].hand[0], g.edition).name}，${bestVal} 點）勝出。`;
  if (contenders.length > 1) {
    let bestSum = -1;
    let tieWinners = [];
    for (const p of contenders) {
      const sum = p.discards.reduce((acc, cid) => acc + getCardDef(cid, g.edition).value, 0);
      if (sum > bestSum) {
        bestSum = sum;
        tieWinners = [p];
      } else if (sum === bestSum) {
        tieWinners.push(p);
      }
    }
    contenders = tieWinners;
    reason = `同點比較棄牌總點數（${bestSum} 點）勝出。`;
  }
  endRound(room, contenders.map((p) => p.id), reason);
}

function endRound(room, winnerIds, reason) {
  const g = room.game;
  g.lastWinners = winnerIds;
  winnerIds.forEach((id) => {
    const p = g.players.find((pl) => pl.id === id);
    if (p) p.tokens += 1;
  });

  if (g.edition === '2019') {
    const spyHolders = g.players.filter((p) => !p.eliminated && p.discards.includes('spy'));
    if (spyHolders.length === 1) {
      spyHolders[0].tokens += 1;
      g.spyBonusWinner = spyHolders[0].id;
      g.log.unshift(`${spyHolders[0].name} 係唯一存活而且打過間諜嘅玩家，額外獲得 +1 好感標記！`);
    }
  }

  const winnerNames = winnerIds.map((id) => g.players.find((p) => p.id === id)?.name).join(' 及 ');
  g.log.unshift(`${winnerNames} 贏咗第 ${g.round} 回合！（${reason}）`);

  const matchWinners = g.players.filter((p) => p.tokens >= g.targetTokens);
  g.phase = matchWinners.length > 0 ? 'game_end' : 'round_end';
  g.roundEndReason = reason;
  broadcastState(room);
}

function executePlayCard(room, playerId, cardId, targetId, guessId) {
  const g = room.game;
  if (!g || g.phase !== 'playing') return;
  const cp = g.players[g.turnIndex];
  if (cp.id !== playerId || cp.eliminated) return;

  const idx = cp.hand.indexOf(cardId);
  if (idx === -1) return;
  if (mustPlayCountess(cp.hand) && cardId !== 'countess') return;

  cp.hand.splice(idx, 1);
  cp.discards.push(cardId);

  const card = getCardDef(cardId, g.edition);
  const target = targetId ? g.players.find((p) => p.id === targetId) : null;

  if (cardId === 'princess') {
    g.log.unshift(`${cp.name} 打出咗公主！`);
    eliminatePlayer(g, cp, '棄掉咗公主');
    advanceTurn(room);
    return;
  }

  if (cardId === 'countess') {
    g.log.unshift(`${cp.name} 打出咗伯爵夫人。`);
    advanceTurn(room);
    return;
  }

  if (cardId === 'spy') {
    g.log.unshift(`${cp.name} 打出咗間諜。`);
    advanceTurn(room);
    return;
  }

  if (cardId === 'handmaid') {
    cp.protected = true;
    g.log.unshift(`${cp.name} 打出咗侍女，下回合前受到保護。`);
    advanceTurn(room);
    return;
  }

  if (cardId === 'chancellor') {
    const drawCount = Math.min(2, g.deck.length);
    if (drawCount === 0) {
      g.log.unshift(`${cp.name} 打出咗宰相（牌庫已空，無效果）。`);
      advanceTurn(room);
      return;
    }
    for (let i = 0; i < drawCount; i++) cp.hand.push(g.deck.pop());
    g.log.unshift(`${cp.name} 打出咗宰相，抽咗 ${drawCount} 張牌。`);
    g.phase = 'chancellor';
    g.awaitingChancellor = cp.id;
    broadcastState(room);
    if (cp.isBot) {
      setTimeout(() => runBotChancellor(room, cp), 750);
    }
    return;
  }

  if (['guard', 'priest', 'baron', 'king'].includes(cardId)) {
    if (!target || target.eliminated || target.protected || target.id === cp.id) {
      g.log.unshift(`${cp.name} 打出咗 ${card.name}（無有效目標，無效果）。`);
      advanceTurn(room);
      return;
    }
    if (cardId === 'guard') {
      const guessDef = getCardDef(guessId, g.edition);
      if (!guessDef || guessId === 'guard') return;
      g.log.unshift(`${cp.name} 用衛兵指定 ${target.name}，估佢係【${guessDef.name}】。`);
      if (target.hand[0] === guessId) {
        eliminatePlayer(g, target, `畀 ${cp.name} 估中咗【${guessDef.name}】`);
      } else {
        g.log.unshift(`${target.name} 手上唔係【${guessDef.name}】。`);
      }
      advanceTurn(room);
      return;
    }
    if (cardId === 'priest') {
      g.log.unshift(`${cp.name} 打出神父偷睇 ${target.name} 嘅手牌。`);
      if (cp.socketId) {
        io.to(cp.socketId).emit('private_reveal', {
          title: `${target.name} 嘅手牌`,
          cardId: target.hand[0],
          note: '記住呢張牌，幫你贏呢一局！'
        });
      }
      advanceTurn(room);
      return;
    }
    if (cardId === 'baron') {
      const aVal = getCardDef(cp.hand[0], g.edition).value;
      const tVal = getCardDef(target.hand[0], g.edition).value;
      g.log.unshift(`${cp.name} 打出男爵同 ${target.name} 鬥大。`);
      if (aVal > tVal) {
        eliminatePlayer(g, target, `男爵鬥大輸畀 ${cp.name}`);
      } else if (tVal > aVal) {
        eliminatePlayer(g, cp, `男爵鬥大輸畀 ${target.name}`);
      } else {
        g.log.unshift(`${cp.name} 同 ${target.name} 打和！`);
      }
      advanceTurn(room);
      return;
    }
    if (cardId === 'king') {
      const tmp = cp.hand[0];
      cp.hand[0] = target.hand[0];
      target.hand[0] = tmp;
      g.log.unshift(`${cp.name} 打出國王，同 ${target.name} 交換咗手牌。`);
      advanceTurn(room);
      return;
    }
  }

  if (cardId === 'prince') {
    const chosen = target && !target.eliminated && (!target.protected || target.id === cp.id) ? target : cp;
    const discarded = chosen.hand.pop();
    chosen.discards.push(discarded);
    g.log.unshift(`${cp.name} 對 ${chosen.name} 打出王子，${chosen.name} 棄掉咗【${getCardDef(discarded, g.edition).name}】。`);
    if (discarded === 'princess') {
      eliminatePlayer(g, chosen, '被迫棄掉公主');
    } else if (g.deck.length > 0) {
      chosen.hand.push(g.deck.pop());
    } else if (g.removedFaceDown) {
      chosen.hand.push(g.removedFaceDown);
      g.removedFaceDown = null;
    }
    advanceTurn(room);
  }
}

function resolveChancellor(room, playerId, keepCardId, bottomOrder) {
  const g = room.game;
  if (!g || g.phase !== 'chancellor' || g.awaitingChancellor !== playerId) return;
  const actor = g.players.find((p) => p.id === playerId);
  if (!actor || !actor.hand.includes(keepCardId)) return;

  actor.hand = [keepCardId];
  for (let i = bottomOrder.length - 1; i >= 0; i--) {
    g.deck.unshift(bottomOrder[i]);
  }
  g.phase = 'playing';
  g.awaitingChancellor = null;
  advanceTurn(room);
}

function runBotTurn(room, bot) {
  const g = room.game;
  if (!g || g.phase !== 'playing' || g.players[g.turnIndex].id !== bot.id) return;

  let cardToPlay;
  if (mustPlayCountess(bot.hand)) {
    cardToPlay = 'countess';
  } else {
    const sorted = [...bot.hand].sort((a, b) => getCardDef(a, g.edition).value - getCardDef(b, g.edition).value);
    cardToPlay = sorted[0];
  }

  const others = getValidTargets(g, bot.id, false);
  let targetId = others.length ? others[Math.floor(Math.random() * others.length)].id : null;
  let guessId = null;

  if (cardToPlay === 'prince') {
    targetId = others.length ? others[Math.floor(Math.random() * others.length)].id : bot.id;
  }
  if (cardToPlay === 'guard' && targetId) {
    const nonGuards = EDITIONS[g.edition].cards.filter((c) => c.id !== 'guard');
    guessId = nonGuards[Math.floor(Math.random() * nonGuards.length)].id;
  }
  executePlayCard(room, bot.id, cardToPlay, targetId, guessId);
}

function runBotChancellor(room, bot) {
  const g = room.game;
  const sorted = [...bot.hand].sort((a, b) => getCardDef(b, g.edition).value - getCardDef(a, g.edition).value);
  resolveChancellor(room, bot.id, sorted[0], sorted.slice(1));
}

io.on('connection', (socket) => {
  socket.on('create_room', ({ name, edition }) => {
    const ed = EDITIONS[edition] ? edition : '2019';
    const code = generateRoomCode();
    const playerId = 'p_' + socket.id.slice(0, 6);
    const room = {
      code,
      edition: ed,
      hostId: playerId,
      players: [{ id: playerId, name: (name || '房主').trim(), isBot: false, socketId: socket.id }],
      game: null
    };
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.playerId = playerId;
    socket.emit('room_joined', { code, playerId, edition: ed });
    broadcastLobby(room);
  });

  socket.on('join_room', ({ code, name }) => {
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = rooms.get(cleanCode);
    if (!room) {
      socket.emit('room_error', '搵唔到呢個房間代碼。');
      return;
    }
    if (room.game) {
      socket.emit('room_error', '呢局已經開始咗。');
      return;
    }
    if (room.players.length >= EDITIONS[room.edition].maxPlayers) {
      socket.emit('room_error', '房間已經滿座。');
      return;
    }
    const playerId = 'p_' + socket.id.slice(0, 6);
    room.players.push({ id: playerId, name: (name || '追求者').trim(), isBot: false, socketId: socket.id });
    socket.join(cleanCode);
    socket.data.roomCode = cleanCode;
    socket.data.playerId = playerId;
    socket.emit('room_joined', { code: cleanCode, playerId, edition: room.edition });
    broadcastLobby(room);
  });

  socket.on('set_edition', ({ edition }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.data.playerId || room.game) return;
    if (EDITIONS[edition]) {
      room.edition = edition;
      broadcastLobby(room);
    }
  });

  socket.on('add_bot', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.data.playerId || room.game) return;
    if (room.players.length >= EDITIONS[room.edition].maxPlayers) {
      socket.emit('room_error', '房間已經滿座。');
      return;
    }
    const botName = BOT_NAMES[room.players.length % BOT_NAMES.length] + '（AI）';
    room.players.push({ id: 'bot_' + Date.now() + Math.random().toString(36).slice(2, 5), name: botName, isBot: true, socketId: null });
    broadcastLobby(room);
  });

  socket.on('remove_bot', ({ botId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.data.playerId || room.game) return;
    room.players = room.players.filter((p) => p.id !== botId);
    broadcastLobby(room);
  });

  socket.on('start_game', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.data.playerId) return;
    const ed = EDITIONS[room.edition];
    if (room.players.length < ed.minPlayers || room.players.length > ed.maxPlayers) {
      socket.emit('room_error', `${ed.name} 需要 ${ed.minPlayers}–${ed.maxPlayers} 位玩家。`);
      return;
    }
    room.game = {
      edition: room.edition,
      round: 0,
      targetTokens: ed.tokensToWin[room.players.length],
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        socketId: p.socketId,
        tokens: 0,
        hand: [],
        discards: [],
        eliminated: false,
        protected: false
      })),
      deck: [],
      removedFaceDown: null,
      removedFaceUp: [],
      turnIndex: 0,
      phase: 'playing',
      awaitingChancellor: null,
      lastWinners: [],
      spyBonusWinner: null,
      roundEndReason: '',
      log: []
    };
    startNewRound(room, room.game.players[0].id);
  });

  socket.on('play_card', ({ cardId, targetId, guessId }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.game) return;
    executePlayCard(room, socket.data.playerId, cardId, targetId, guessId);
  });

  socket.on('chancellor_resolve', ({ keepCardId, bottomOrder }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.game) return;
    resolveChancellor(room, socket.data.playerId, keepCardId, bottomOrder);
  });

  socket.on('next_round', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.game || room.hostId !== socket.data.playerId) return;
    if (room.game.phase === 'round_end') {
      startNewRound(room, room.game.lastWinners[0]);
    }
  });

  socket.on('play_again', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.game || room.hostId !== socket.data.playerId) return;
    room.game.players.forEach((p) => { p.tokens = 0; });
    startNewRound(room, room.game.players[0].id);
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;
    room.players = room.players.filter((p) => p.id !== socket.data.playerId);
    const humansLeft = room.players.filter((p) => !p.isBot);
    if (humansLeft.length === 0) {
      rooms.delete(code);
      return;
    }
    if (room.hostId === socket.data.playerId) {
      room.hostId = humansLeft[0].id;
    }
    if (!room.game) {
      broadcastLobby(room);
    } else {
      const gp = room.game.players.find((p) => p.id === socket.data.playerId);
      if (gp && !gp.eliminated) {
        eliminatePlayer(room.game, gp, '已離線');
        if (room.game.players[room.game.turnIndex].id === gp.id) {
          advanceTurn(room);
        } else {
          broadcastState(room);
        }
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Love Letter Cantonese server running on http://localhost:${PORT}`);
});
