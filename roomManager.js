import { createPlayerState } from './gameState.js';

// Rooms map: roomId -> RoomState
const rooms = new Map();

// Generate a random 6-character room ID
function generateRoomId() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let id = '';
  for (let i = 0; i < 6; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return id;
}

export function createRoom(socketId) {
  let roomId;
  // Ensure unique room ID
  do {
    roomId = generateRoomId();
  } while (rooms.has(roomId));

  const room = {
    roomId,
    players: {
      [socketId]: createPlayerState(socketId),
    },
    playerOrder: [socketId], // order of joined players
    turn: null, // socket ID of whose turn it is
    phase: 'waiting', // 'waiting' | 'placement' | 'battle' | 'gameover'
    winner: null,
  };

  rooms.set(roomId, room);
  return room;
}

export function joinRoom(roomId, socketId) {
  const room = rooms.get(roomId);
  if (!room) {
    return { error: 'Room not found' };
  }
  if (room.phase !== 'waiting') {
    return { error: 'Game already in progress' };
  }
  if (Object.keys(room.players).length >= 2) {
    return { error: 'Room is full' };
  }
  if (room.players[socketId]) {
    return { error: 'Already in room' };
  }

  room.players[socketId] = createPlayerState(socketId);
  room.playerOrder.push(socketId);
  room.phase = 'placement';

  return { room };
}

export function getRoomBySocketId(socketId) {
  for (const room of rooms.values()) {
    if (room.players[socketId]) {
      return room;
    }
  }
  return null;
}

export function getRoom(roomId) {
  return rooms.get(roomId) || null;
}

export function removePlayerFromRoom(socketId) {
  const room = getRoomBySocketId(socketId);
  if (!room) return null;

  const opponent = getOpponentId(room, socketId);
  delete room.players[socketId];

  // If room is empty, delete it
  if (Object.keys(room.players).length === 0) {
    rooms.delete(room.roomId);
    return { room, opponent: null };
  }

  // If only one player remains, mark room as waiting (game over / abandoned)
  if (Object.keys(room.players).length === 1) {
    room.phase = 'waiting';
  }

  return { room, opponent };
}

export function getOpponentId(room, mySocketId) {
  return room.playerOrder.find(id => id !== mySocketId) || null;
}

export function setPlayerReady(room, socketId, shipData, gridData) {
  const player = room.players[socketId];
  if (!player) return false;

  // Import applyPlacement dynamically to avoid circular deps
  return { player, shipData, gridData };
}

export function bothPlayersReady(room) {
  return Object.values(room.players).every(p => p.isReady);
}

export function startBattle(room) {
  // Randomly choose who goes first
  const playerIds = room.playerOrder;
  room.turn = playerIds[Math.floor(Math.random() * playerIds.length)];
  room.phase = 'battle';
  return room.turn;
}

export function switchTurn(room) {
  const playerIds = room.playerOrder;
  const currentIndex = playerIds.indexOf(room.turn);
  room.turn = playerIds[(currentIndex + 1) % playerIds.length];
  return room.turn;
}

export function getAllRooms() {
  return Array.from(rooms.values());
}
