// Server-side game state management

const GRID_SIZE = 10;

const SHIP_DEFINITIONS = [
  { id: 'carrier',    name: 'Carrier',    size: 5 },
  { id: 'battleship', name: 'Battleship', size: 4 },
  { id: 'cruiser',    name: 'Cruiser',    size: 3 },
  { id: 'submarine',  name: 'Submarine',  size: 3 },
  { id: 'destroyer',  name: 'Destroyer',  size: 2 },
];

export function createEmptyGrid() {
  const grid = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    const row = [];
    for (let x = 0; x < GRID_SIZE; x++) {
      row.push({ x, y, hasShip: false, shipId: null, isHit: false });
    }
    grid.push(row);
  }
  return grid;
}

export function createPlayerState(socketId) {
  return {
    socketId,
    grid: createEmptyGrid(),
    ships: [],
    isReady: false,
  };
}

// Process a shot on the target player's grid
export function processShot(targetPlayer, x, y) {
  if (x < 0 || x >= GRID_SIZE || y < 0 || y >= GRID_SIZE) {
    return { valid: false };
  }

  const cell = targetPlayer.grid[y][x];

  if (cell.isHit) {
    return { valid: false, alreadyHit: true };
  }

  cell.isHit = true;

  if (!cell.hasShip) {
    return { valid: true, hit: false, sunk: false };
  }

  const ship = targetPlayer.ships.find(s => s.id === cell.shipId);
  if (!ship) {
    return { valid: true, hit: true, sunk: false };
  }

  const sunk = ship.cells.every(c => targetPlayer.grid[c.y][c.x].isHit);
  if (sunk) {
    ship.isSunk = true;
  }

  return {
    valid: true,
    hit: true,
    sunk,
    shipId: ship.id,
    shipName: ship.name,
    shipCells: sunk ? ship.cells : null,
  };
}

// Check if all ships of a player are sunk
export function checkAllSunk(playerState) {
  return playerState.ships.length > 0 && playerState.ships.every(s => s.isSunk);
}

// Apply placement data from client to server player state
export function applyPlacement(playerState, shipData, gridData) {
  // Apply ship data
  playerState.ships = shipData.map(s => ({
    id: s.id,
    name: getShipName(s.id),
    size: s.size,
    cells: s.cells || [],
    orientation: s.orientation,
    x: s.x,
    y: s.y,
    isSunk: false,
  }));

  // Apply grid data
  if (gridData) {
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        if (gridData[y] && gridData[y][x]) {
          playerState.grid[y][x] = {
            x, y,
            hasShip: gridData[y][x].hasShip,
            shipId: gridData[y][x].shipId,
            isHit: false,
          };
        }
      }
    }
  }

  playerState.isReady = true;
}

function getShipName(id) {
  const def = SHIP_DEFINITIONS.find(d => d.id === id);
  return def ? def.name : id;
}
