import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { existsSync } from 'fs';
import {
  createRoom, joinRoom, getRoom,
  removePlayerFromRoom, getOpponentId,
  bothPlayersReady, startBattle, switchTurn,
  getRoomBySocketId,
} from './roomManager.js';
import { processShot, checkAllSunk, applyPlacement } from './gameState.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3001;

const app = express();
const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  transports: ['websocket', 'polling'],
});

// Serve built frontend if it exists (production mode)
const distPath = join(__dirname, '..', 'dist');
if (existsSync(distPath)) {
  app.use(express.static(distPath));
  // SPA fallback — all non-API routes return index.html
  app.get('*', (req, res) => {
    if (!req.path.startsWith('/socket.io')) {
      res.sendFile(join(distPath, 'index.html'));
    }
  });
} else {
  app.get('/', (req, res) => {
    res.json({ status: 'Battleship 3D Server Running — run `npm run build` to serve the game' });
  });
}

app.get('/health', (req, res) => {
  res.json({ ok: true, timestamp: Date.now() });
});

// Socket.io connection handler
io.on('connection', (socket) => {
  console.log(`[${new Date().toISOString()}] Client connected: ${socket.id}`);

  // ─── CREATE ROOM ───────────────────────────────────────────────
  socket.on('create_room', () => {
    try {
      const room = createRoom(socket.id);
      socket.join(room.roomId);
      console.log(`Room ${room.roomId} created by ${socket.id}`);

      socket.emit('room_created', {
        roomId: room.roomId,
        socketId: socket.id,
      });
    } catch (err) {
      console.error('create_room error:', err);
      socket.emit('error', { message: 'Failed to create room' });
    }
  });

  // ─── JOIN ROOM ─────────────────────────────────────────────────
  socket.on('join_room', ({ roomId }) => {
    try {
      const result = joinRoom(roomId?.toUpperCase(), socket.id);

      if (result.error) {
        socket.emit('error', { message: result.error });
        return;
      }

      const { room } = result;
      socket.join(room.roomId);
      console.log(`${socket.id} joined room ${room.roomId}`);

      // Notify joining player
      socket.emit('room_created', {
        roomId: room.roomId,
        socketId: socket.id,
      });

      // Notify both players
      io.to(room.roomId).emit('player_joined', {
        roomId: room.roomId,
        playerCount: Object.keys(room.players).length,
      });

    } catch (err) {
      console.error('join_room error:', err);
      socket.emit('error', { message: 'Failed to join room' });
    }
  });

  // ─── PLACEMENT READY ───────────────────────────────────────────
  socket.on('placement_ready', ({ ships, grid }) => {
    try {
      const room = getRoomBySocketId(socket.id);
      if (!room) {
        socket.emit('error', { message: 'Not in a room' });
        return;
      }

      const player = room.players[socket.id];
      if (!player) {
        socket.emit('error', { message: 'Player not found in room' });
        return;
      }

      // Apply placement
      applyPlacement(player, ships, grid);
      console.log(`${socket.id} ready in room ${room.roomId}`);

      socket.emit('placement_confirmed', { ok: true });

      if (bothPlayersReady(room)) {
        // Both ready — start battle
        const firstTurnId = startBattle(room);
        console.log(`Battle started in ${room.roomId}, first turn: ${firstTurnId}`);

        io.to(room.roomId).emit('game_start', {
          firstTurn: firstTurnId,
        });

        // Notify whose turn it is
        io.to(firstTurnId).emit('your_turn', { firstTurn: true });
        const opponentId = getOpponentId(room, firstTurnId);
        if (opponentId) {
          io.to(opponentId).emit('opponent_turn', { firstTurn: true });
        }
      } else {
        socket.emit('waiting_for_opponent', { ok: true });
      }
    } catch (err) {
      console.error('placement_ready error:', err);
      socket.emit('error', { message: 'Failed to process placement' });
    }
  });

  // ─── FIRE SHOT ─────────────────────────────────────────────────
  socket.on('fire_shot', ({ x, y }) => {
    try {
      const room = getRoomBySocketId(socket.id);
      if (!room) {
        socket.emit('error', { message: 'Not in a room' });
        return;
      }

      if (room.phase !== 'battle') {
        socket.emit('error', { message: 'Game not in battle phase' });
        return;
      }

      if (room.turn !== socket.id) {
        socket.emit('error', { message: 'Not your turn' });
        return;
      }

      const opponentId = getOpponentId(room, socket.id);
      if (!opponentId) {
        socket.emit('error', { message: 'Opponent not found' });
        return;
      }

      const opponent = room.players[opponentId];
      const result = processShot(opponent, x, y);

      if (!result.valid) {
        socket.emit('error', { message: result.alreadyHit ? 'Already hit' : 'Invalid shot' });
        return;
      }

      console.log(`Shot at (${x},${y}) in room ${room.roomId}: ${result.hit ? 'HIT' : 'MISS'}${result.sunk ? ' SUNK' : ''}`);

      // Send result to shooter (as "me" shot)
      socket.emit('shot_result', {
        x, y,
        hit: result.hit,
        sunk: result.sunk || false,
        shipId: result.shipId || null,
        shipName: result.shipName || null,
        shooter: 'me',
      });

      // Send result to opponent (as "opponent" shot)
      io.to(opponentId).emit('shot_result', {
        x, y,
        hit: result.hit,
        sunk: result.sunk || false,
        shipId: result.shipId || null,
        shipName: result.shipName || null,
        shooter: 'opponent',
      });

      // Check win condition
      if (checkAllSunk(opponent)) {
        room.phase = 'gameover';
        room.winner = socket.id;

        io.to(room.roomId).emit('game_over', {
          winner: socket.id,
          winnerName: 'Player',
        });

        console.log(`Game over in ${room.roomId}, winner: ${socket.id}`);
        return;
      }

      // Switch turns
      const nextTurn = switchTurn(room);
      io.to(nextTurn).emit('your_turn', {});
      io.to(socket.id).emit('opponent_turn', {});

    } catch (err) {
      console.error('fire_shot error:', err);
      socket.emit('error', { message: 'Failed to process shot' });
    }
  });

  // ─── DISCONNECT ────────────────────────────────────────────────
  socket.on('disconnect', () => {
    console.log(`Client disconnected: ${socket.id}`);

    const result = removePlayerFromRoom(socket.id);
    if (result && result.opponent) {
      io.to(result.opponent).emit('opponent_disconnected', {
        socketId: socket.id,
      });
    }
  });

  // ─── PING ──────────────────────────────────────────────────────
  socket.on('ping', () => {
    socket.emit('pong', { timestamp: Date.now() });
  });
});

httpServer.listen(PORT, () => {
  console.log(`Battleship 3D Server listening on port ${PORT}`);
  console.log(`http://localhost:${PORT}`);
});

export default httpServer;
