const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

const PORT = process.env.PORT || 3000;
const rooms = new Map();

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok', rooms: rooms.size });
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

io.on('connection', (socket) => {
  socket.on('create-room', ({ code }, cb) => {
    const roomCode = String(code || '').trim().toUpperCase();
    if (!roomCode) return cb && cb({ ok: false, error: '無效房間代碼' });
    rooms.set(roomCode, { hostId: socket.id, guests: new Set() });
    socket.data.roomCode = roomCode;
    socket.data.isHost = true;
    socket.join(roomCode);
    cb && cb({ ok: true, code: roomCode });
  });

  socket.on('join-room', ({ code }, cb) => {
    const roomCode = String(code || '').trim().toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) {
      return cb && cb({ ok: false, error: `搵唔到房間 ${roomCode}，請確認房主已經開房。` });
    }
    room.guests.add(socket.id);
    socket.data.roomCode = roomCode;
    socket.data.isHost = false;
    socket.join(roomCode);
    cb && cb({ ok: true, code: roomCode });
  });

  socket.on('guest-to-host', ({ code, data }) => {
    const roomCode = String(code || socket.data.roomCode || '').trim().toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return;
    io.to(room.hostId).emit('guest-message', { fromId: socket.id, data });
  });

  socket.on('host-to-guest', ({ code, toId, data }) => {
    const roomCode = String(code || socket.data.roomCode || '').trim().toUpperCase();
    const room = rooms.get(roomCode);
    if (!room || room.hostId !== socket.id) return;
    io.to(toId).emit('host-message', data);
  });

  socket.on('disconnect', () => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) return;
    const room = rooms.get(roomCode);
    if (!room) return;

    if (socket.data.isHost && room.hostId === socket.id) {
      socket.to(roomCode).emit('host-disconnected');
      rooms.delete(roomCode);
    } else if (room.guests.has(socket.id)) {
      room.guests.delete(socket.id);
      io.to(room.hostId).emit('guest-disconnected', { fromId: socket.id });
    }
  });
});

server.listen(PORT, () => {
  console.log(`Love Letter Cantonese server running on port ${PORT}`);
});
