// AI logic for the battleship game
// Hunt-target mode: random shots, then targets adjacent cells after a hit

const GRID_SIZE = 10;

// Per-game AI state keyed by roomId or a unique key
const aiStates = new Map();

export function createAIState() {
  return {
    mode: 'hunt',       // 'hunt' | 'target'
    shotsFired: new Set(), // "x,y" strings
    hits: [],             // {x, y} of cells that were hit but ship not yet sunk
    targetQueue: [],      // adjacent cells to try when in target mode
  };
}

export function getAIState(key) {
  if (!aiStates.has(key)) {
    aiStates.set(key, createAIState());
  }
  return aiStates.get(key);
}

export function clearAIState(key) {
  aiStates.delete(key);
}

// Get the next AI shot given game state
// gameState: { player: PlayerState, opponent: PlayerState }
// Returns { x, y }
export function aiTakeTurn(gameState) {
  // Use a standalone state object attached to gameState for local play
  if (!gameState._aiState) {
    gameState._aiState = createAIState();
  }
  const aiState = gameState._aiState;
  return getNextShot(aiState, gameState.player.grid);
}

export function getNextShot(aiState, targetGrid) {
  // Clean up target queue: remove already-shot cells
  aiState.targetQueue = aiState.targetQueue.filter(cell => {
    const key = `${cell.x},${cell.y}`;
    return !aiState.shotsFired.has(key) && isInBounds(cell.x, cell.y);
  });

  // If we have hits and a target queue, switch to target mode
  if (aiState.hits.length > 0 && aiState.targetQueue.length > 0) {
    aiState.mode = 'target';
  } else if (aiState.targetQueue.length === 0) {
    aiState.mode = 'hunt';
  }

  let shot;
  if (aiState.mode === 'target' && aiState.targetQueue.length > 0) {
    shot = aiState.targetQueue.shift();
  } else {
    shot = getHuntShot(aiState, targetGrid);
  }

  if (!shot) return null;

  const key = `${shot.x},${shot.y}`;
  aiState.shotsFired.add(key);

  // After taking the shot, update AI state based on result
  // (result will be processed in logic.js and we update aiState after)
  return shot;
}

// Called after AI shot result is known
export function processAIShotResult(aiState, x, y, hit, sunk, shipCells) {
  if (hit && !sunk) {
    // Hit but not sunk — target adjacent cells
    aiState.hits.push({ x, y });
    addAdjacentToQueue(aiState, x, y);
  } else if (hit && sunk) {
    // Ship sunk — remove its cells from hits, clear target queue for this ship
    if (shipCells) {
      const sunkKeys = new Set(shipCells.map(c => `${c.x},${c.y}`));
      aiState.hits = aiState.hits.filter(h => !sunkKeys.has(`${h.x},${h.y}`));
    } else {
      // If we don't have cell info, just clear hits
      aiState.hits = [];
    }
    // If no more tracked hits, go back to hunt mode
    if (aiState.hits.length === 0) {
      aiState.targetQueue = [];
      aiState.mode = 'hunt';
    }
  }
}

function addAdjacentToQueue(aiState, x, y) {
  const adjacent = [
    { x: x + 1, y },
    { x: x - 1, y },
    { x, y: y + 1 },
    { x, y: y - 1 },
  ];

  for (const cell of adjacent) {
    if (!isInBounds(cell.x, cell.y)) continue;
    const key = `${cell.x},${cell.y}`;
    if (aiState.shotsFired.has(key)) continue;
    // Don't add duplicate
    const alreadyQueued = aiState.targetQueue.some(c => c.x === cell.x && c.y === cell.y);
    if (!alreadyQueued) {
      // Prioritize cells that are in line with existing hits
      if (aiState.hits.length >= 2) {
        // Determine orientation from hits
        const allX = aiState.hits.map(h => h.x);
        const allY = aiState.hits.map(h => h.y);
        const sameRow = allY.every(py => py === allY[0]);
        const sameCol = allX.every(px => px === allX[0]);

        if (sameRow && cell.y === allY[0]) {
          aiState.targetQueue.unshift(cell); // High priority
        } else if (sameCol && cell.x === allX[0]) {
          aiState.targetQueue.unshift(cell);
        } else {
          aiState.targetQueue.push(cell);
        }
      } else {
        aiState.targetQueue.push(cell);
      }
    }
  }
}

function getHuntShot(aiState, targetGrid) {
  // Use a checkerboard pattern for more efficient hunt
  const candidates = [];

  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const key = `${x},${y}`;
      if (aiState.shotsFired.has(key)) continue;
      if (targetGrid && targetGrid[y] && targetGrid[y][x].isHit) continue;

      // Prefer checkerboard pattern (skip every other cell when hunting)
      if ((x + y) % 2 === 0) {
        candidates.push({ x, y, priority: 1 });
      } else {
        candidates.push({ x, y, priority: 0 });
      }
    }
  }

  if (candidates.length === 0) return null;

  // Sort by priority (checkerboard cells first)
  candidates.sort((a, b) => b.priority - a.priority);

  // Pick from high-priority group randomly
  const highPriority = candidates.filter(c => c.priority === candidates[0].priority);
  return highPriority[Math.floor(Math.random() * highPriority.length)];
}

function isInBounds(x, y) {
  return x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE;
}
