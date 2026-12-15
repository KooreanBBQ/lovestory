const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingTimeout: 120000,
  pingInterval: 25000
});

const PORT = process.env.PORT || 3000;
const RECONNECT_GRACE_MS = 5 * 60 * 1000; // 5 minutes grace when switching apps
const rooms = new Map();

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok', rooms: rooms.size });
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

function clearGraceTimer(room, playerId) {
  const t = room.disconnectTimers.get(playerId);
  if (t) {
    clearTimeout(t);
    room.disconnectTimers.delete(playerId);
  }
}

function finalizeLeave(roomCode, playerId, isHost) {
  const room = rooms.get(roomCode);
  if (!room) return;
  clearGraceTimer(room, playerId);

  if (isHost) {
    io.to(roomCode).emit('host-disconnected');
    rooms.delete(roomCode);
  } else if (room.guests.has(playerId)) {
    room.guests.delete(playerId);
    io.to(room.hostId).emit('guest-disconnected', { fromId: playerId });
  }
}

io.on('connection', (socket) => {
  socket.on('create-room', ({ code, playerId }, cb) => {
    const roomCode = String(code || '').trim().toUpperCase();
    const pid = String(playerId || socket.id);
    if (!roomCode) return cb && cb({ ok: false, error: '無效房間代碼' });

    rooms.set(roomCode, {
      hostId: socket.id,
      hostPlayerId: pid,
      guests: new Map(),
      disconnectTimers: new Map()
    });
    socket.data.roomCode = roomCode;
    socket.data.playerId = pid;
    socket.data.isHost = true;
    socket.join(roomCode);
    cb && cb({ ok: true, code: roomCode });
  });

  socket.on('join-room', ({ code, playerId }, cb) => {
    const roomCode = String(code || '').trim().toUpperCase();
    const pid = String(playerId || socket.id);
    const room = rooms.get(roomCode);
    if (!room) {
      return cb && cb({ ok: false, error: `搵唔到房間 ${roomCode}，請確認房主已經開房。` });
    }
    clearGraceTimer(room, pid);
    room.guests.set(pid, socket.id);
    socket.data.roomCode = roomCode;
    socket.data.playerId = pid;
    socket.data.isHost = false;
    socket.join(roomCode);
    cb && cb({ ok: true, code: roomCode });
  });

  socket.on('rejoin-room', ({ code, playerId, isHost }, cb) => {
    const roomCode = String(code || '').trim().toUpperCase();
    const pid = String(playerId || '');
    const room = rooms.get(roomCode);
    if (!room || !pid) return cb && cb({ ok: false });

    clearGraceTimer(room, pid);
    socket.data.roomCode = roomCode;
    socket.data.playerId = pid;
    socket.data.isHost = Boolean(isHost && room.hostPlayerId === pid);
    socket.join(roomCode);

    if (socket.data.isHost) {
      room.hostId = socket.id;
    } else {
      room.guests.set(pid, socket.id);
      io.to(room.hostId).emit('guest-rejoined', { fromId: pid });
    }
    cb && cb({ ok: true });
  });

  socket.on('leave-room', () => {
    const { roomCode, playerId, isHost } = socket.data || {};
    if (!roomCode || !playerId) return;
    socket.data.explicitlyLeft = true;
    finalizeLeave(roomCode, playerId, isHost);
  });

  socket.on('guest-to-host', ({ code, data }) => {
    const roomCode = String(code || socket.data.roomCode || '').trim().toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return;
    const fromId = socket.data.playerId || socket.id;
    io.to(room.hostId).emit('guest-message', { fromId, data });
  });

  socket.on('host-to-guest', ({ code, toId, data }) => {
    const roomCode = String(code || socket.data.roomCode || '').trim().toUpperCase();
    const room = rooms.get(roomCode);
    if (!room || room.hostId !== socket.id) return;
    const targetSocketId = room.guests.get(toId) || toId;
    io.to(targetSocketId).emit('host-message', data);
  });

  socket.on('disconnect', () => {
    const { roomCode, playerId, isHost, explicitlyLeft } = socket.data || {};
    if (explicitlyLeft || !roomCode || !playerId) return;
    const room = rooms.get(roomCode);
    if (!room) return;

    // Only finalize leave if this socket is still the active one for that player
    if (isHost && room.hostId !== socket.id) return;
    if (!isHost && room.guests.get(playerId) !== socket.id) return;

    clearGraceTimer(room, playerId);
    const timer = setTimeout(() => {
      finalizeLeave(roomCode, playerId, isHost);
    }, RECONNECT_GRACE_MS);
    room.disconnectTimers.set(playerId, timer);
  });
});

server.listen(PORT, () => {
  console.log(`Love Letter Cantonese server running on port ${PORT}`);
});
