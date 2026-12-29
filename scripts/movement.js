import { gridOf, sceneBetween, sceneOf, spotOf, centerOf, levelOf, sameLevel } from "./scene-stage.js";

// how far off the push line a shove is allowed to bend around an obstacle
const PUSH_ARC = Math.PI / 4;

const SQUARE_NEIGHBOR_OFFSETS = [
  [-1, 0], [1, 0], [0, -1], [0, 1],
  [-1, -1], [1, -1], [-1, 1], [1, 1]
];

const pointOf = p => (p?.document?.documentName === "Token" ? centerOf(p) : p?.center ?? p);

// canvas.grid.measureDistance was removed after v12; measurePath is the v12+ API
export function measureDist(a, b) {
  if (!sameLevel(a, b)) return Infinity;
  const A = pointOf(a);
  const B = pointOf(b);
  const grid = gridOf(sceneBetween(a, b));
  if (typeof grid.measurePath === "function") {
    return grid.measurePath([A, B]).distance;
  }
  return grid.measureDistance(A, B);
}

export function standing(token) {
  const { x, y } = centerOf(token);
  return { x, y };
}

export function angleBetween(from, to) {
  return Math.atan2(to.y - from.y, to.x - from.x);
}

// canvas.grid.getSnappedPosition was removed after v12
function snapTopLeft(x, y) {
  const gs = canvas.grid.size;
  return { x: Math.round(x / gs) * gs, y: Math.round(y / gs) * gs };
}

const spanX = grid => grid.sizeX ?? grid.size;
const spanY = grid => grid.sizeY ?? grid.size;

function footprint(token, x, y, grid) {
  const { width, height } = spotOf(token);
  return { x, y, width: (width ?? 1) * spanX(grid), height: (height ?? 1) * spanY(grid) };
}

function centerAt(token, x, y, grid) {
  const box = footprint(token, x, y, grid);
  return { x: x + box.width / 2, y: y + box.height / 2 };
}

// hex rulers measure centers, but saved positions are rounded
function rulerPoint(token, x, y, grid) {
  if (!grid.isHexagonal) return centerAt(token, x, y, grid);
  return grid.getCenterPoint(grid.getOffset({ x: x + spanX(grid) / 2, y: y + spanY(grid) / 2 }));
}

const spacesWide = token => Math.max(spotOf(token).width ?? 1, spotOf(token).height ?? 1);

// neighboring hex rows have overlapping bounding boxes
function hexGap(a, wideA, b, wideB, grid) {
  const apart = Math.hypot((a.x + a.width / 2) - (b.x + b.width / 2), (a.y + a.height / 2) - (b.y + b.height / 2));
  return apart - ((wideA + wideB) * grid.size) / 2;
}

function boxGap(a, b) {
  const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width));
  const dy = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height));
  return Math.hypot(dx, dy);
}

export function touching(token, other, at = spotOf(token)) {
  const scene = sceneOf(token);
  const grid = gridOf(scene);
  const there = spotOf(other);
  const a = footprint(token, at.x, at.y, grid);
  const b = footprint(other, there.x, there.y, grid);
  if (grid.isHexagonal) return hexGap(a, spacesWide(token), b, spacesWide(other), grid) <= grid.size / 10;
  if (grid.isGridless) return boxGap(a, b) <= grid.size + 0.5;
  const near = (from, to, size) => Math.min(Math.max(to, from), from + size - grid.size);
  const ax = near(a.x, b.x, a.width);
  const ay = near(a.y, b.y, a.height);
  const half = grid.size / 2;
  const mine = { x: ax + half, y: ay + half, scene };
  const theirs = { x: near(b.x, ax, b.width) + half, y: near(b.y, ay, b.height) + half, scene };
  return measureDist(mine, theirs) <= (grid.distance ?? 5);
}

function isOutOfBounds(token, x, y, grid) {
  // dimensions.rect includes the padding around the map
  const rect = canvas?.dimensions?.sceneRect ?? canvas?.dimensions?.rect;
  if (!rect) return false;
  const { width, height } = footprint(token, x, y, grid);
  return x < rect.x || y < rect.y ||
    x + width > rect.x + rect.width ||
    y + height > rect.y + rect.height;
}

// v14 tests the Level on view unless it's given one
function wallsOf(token) {
  const level = token.document.parent?.levels?.get(levelOf(token));
  return level ? { level } : {};
}

function isCellOccupied(token, toX, toY, grid) {
  const a = footprint(token, toX, toY, grid);
  return canvas.tokens.placeables.some(t => {
    if (t.id === token.id || !sameLevel(token, t)) return false;
    const at = spotOf(t);
    const b = footprint(t, at.x, at.y, grid);
    if (grid.isHexagonal) return hexGap(a, spacesWide(token), b, spacesWide(t), grid) < -grid.size / 10;
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  });
}

export function squareTaken(token, at) {
  return isCellOccupied(token, at.x, at.y, canvas.grid);
}

function isCellBlocked(token, fromCenter, toCenter, toX, toY, grid) {
  if (isOutOfBounds(token, toX, toY, grid)) return true;
  const backend = CONFIG.Canvas?.polygonBackends?.move;
  if (backend?.testCollision?.(fromCenter, toCenter, { type: "move", mode: "any", ...wallsOf(token) })) return true;
  return isCellOccupied(token, toX, toY, grid);
}

function angleDelta(a, b) {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? (Math.PI * 2) - d : d;
}

const keyOf = at => `${at.x},${at.y}`;

const whole = at => ({ x: Math.round(at.x), y: Math.round(at.y) });

function hexSpot(token, grid, at) {
  const snapped = token.getSnappedPosition?.({ x: at.x, y: at.y });
  if (snapped) return whole(snapped);
  return whole(grid.getTopLeftPoint(grid.getOffset({ x: at.x + spanX(grid) / 2, y: at.y + spanY(grid) / 2 })));
}

function startSpot(token, grid) {
  const here = spotOf(token);
  if (grid.isGridless) return { x: here.x, y: here.y };
  if (grid.isHexagonal) return hexSpot(token, grid, here);
  return snapTopLeft(here.x, here.y);
}

function latticeSpot({ x, y, cos, sin, size }, u, v) {
  return { ...whole({ x: x + (u * cos - v * sin) * size, y: y + (u * sin + v * cos) * size }), u, v, diagonal: false };
}

const gridlessStep = (grid, from, to) => Math.hypot(to.u - from.u, to.v - from.v) * grid.distance;

function neighborsOf(token, grid, cell, lattice) {
  if (grid.isHexagonal) {
    const offset = grid.getOffset({ x: cell.x + spanX(grid) / 2, y: cell.y + spanY(grid) / 2 });
    const from = grid.getTopLeftPoint(offset);
    return grid.getAdjacentOffsets(offset).map(next => {
      const to = grid.getTopLeftPoint(next);
      return { ...hexSpot(token, grid, { x: cell.x + to.x - from.x, y: cell.y + to.y - from.y }), diagonal: false };
    });
  }
  if (grid.isGridless) return SQUARE_NEIGHBOR_OFFSETS.map(([du, dv]) => latticeSpot(lattice, cell.u + du, cell.v + dv));
  return SQUARE_NEIGHBOR_OFFSETS.map(([dx, dy]) => ({ x: cell.x + dx * grid.size, y: cell.y + dy * grid.size, diagonal: dx !== 0 && dy !== 0 }));
}

// diagonal costs depend on previous diagonals so ask the grid
function diagonalTurns(grid) {
  if (grid.isHexagonal || grid.isGridless || grid.diagonals === undefined || typeof grid.measurePath !== "function") return null;
  const at = n => ({ x: grid.size * (n + 0.5), y: grid.size * (n + 0.5) });
  const one = grid.measurePath([at(0), at(1)]).distance;
  const two = grid.measurePath([at(0), at(1), at(2)]).distance - one;
  return one === two ? null : [one, two];
}

const chains = new WeakMap();

export function findReachableCells(token, maxFeet, toward = null) {
  const grid = canvas.grid;
  const start = startSpot(token, grid);
  const startKey = keyOf(start);
  const heading = grid.isGridless && toward ? angleBetween(centerAt(token, start.x, start.y, grid), toward) : 0;
  const lattice = { x: start.x, y: start.y, cos: Math.cos(heading), sin: Math.sin(heading), size: grid.size };
  const turns = diagonalTurns(grid);
  const stateOf = (key, diagonals) => (turns ? `${key}|${diagonals % 2}` : key);

  const best = new Map([[stateOf(startKey, 0), { x: start.x, y: start.y, key: startKey, cost: 0, prev: null }]]);
  const frontier = [{ x: start.x, y: start.y, u: 0, v: 0, cost: 0, diagonals: 0 }];

  while (frontier.length) {
    frontier.sort((a, b) => a.cost - b.cost);
    const current = frontier.shift();
    const currentState = stateOf(keyOf(current), current.diagonals);
    if (current.cost > best.get(currentState).cost) continue;

    const fromCenter = centerAt(token, current.x, current.y, grid);
    for (const next of neighborsOf(token, grid, current, lattice)) {
      const nx = next.x;
      const ny = next.y;
      const nKey = keyOf(next);
      const diagonals = current.diagonals + (next.diagonal ? 1 : 0);
      const nState = stateOf(nKey, diagonals);
      const toCenter = centerAt(token, nx, ny, grid);
      const step = grid.isGridless ? gridlessStep(grid, current, next)
        : grid.isHexagonal ? measureDist(rulerPoint(token, current.x, current.y, grid), rulerPoint(token, nx, ny, grid)) : measureDist(fromCenter, toCenter);
      const cost = current.cost + (turns && next.diagonal ? turns[current.diagonals % 2] : step);
      if (cost > maxFeet) continue;
      if ((best.get(nState)?.cost ?? Infinity) <= cost) continue;
      if (isCellBlocked(token, fromCenter, toCenter, nx, ny, grid)) continue;

      best.set(nState, { x: nx, y: ny, key: nKey, cost, prev: currentState });
      frontier.push({ x: nx, y: ny, u: next.u, v: next.v, cost, diagonals });
    }
  }

  const picked = new Map();
  for (const [state, { key, cost }] of best) {
    if (!picked.has(key) || cost < best.get(picked.get(key)).cost) picked.set(key, state);
  }
  const cells = Array.from(picked.values()).map(state => {
    const { x, y, cost, prev } = best.get(state);
    return { x, y, cost, center: centerAt(token, x, y, grid), prev: prev === null ? null : best.get(prev).key };
  });
  chains.set(cells, { best, picked });
  return cells;
}

function chainTo(cells, cell) {
  const { best, picked } = chains.get(cells);
  const steps = [];
  for (let at = best.get(picked.get(keyOf(cell))); at?.prev; at = best.get(at.prev)) steps.unshift(at);
  return steps;
}

export function routeTo(cells, cell) {
  if (chains.has(cells)) return chainTo(cells, cell).map(at => ({ x: at.x, y: at.y }));
  const byKey = new Map(cells.map(c => [`${c.x},${c.y}`, c]));
  const route = [];
  for (let at = cell; at?.prev; at = byKey.get(at.prev)) route.unshift({ x: at.x, y: at.y });
  return route;
}

export function costsTo(cells, cell) {
  return chainTo(cells, cell).map(at => at.cost);
}

export function findBestCellTowardTarget(reachableCells, targetCenter) {
  let best = reachableCells[0];
  let bestDist = Infinity;

  for (const cell of reachableCells) {
    const dist = measureDist(cell.center, targetCenter);
    if (dist < bestDist) {
      bestDist = dist;
      best = cell;
    }
  }

  return best;
}

export function findBestCellAwayFrom(reachableCells, referenceCenter, originCenter) {
  const pushAngle = angleBetween(referenceCenter, originCenter);
  const startDist = measureDist(originCenter, referenceCenter);
  let best = null;
  let bestDist = 0;
  let bestOff = Infinity;

  for (const cell of reachableCells) {
    if (cell.cost === 0) continue;
    const center = cell.center;
    const off = angleDelta(angleBetween(originCenter, center), pushAngle);
    if (off > PUSH_ARC) continue;
    const dist = measureDist(center, referenceCenter);
    if (dist <= startDist) continue;
    if (best && (dist < bestDist || (dist === bestDist && off >= bestOff))) continue;
    best = cell;
    bestDist = dist;
    bestOff = off;
  }

  return best;
}

export function findBestAdjacentCell(token, reachableCells, anchorToken, secondaryToken = null) {
  const anchorCenter = standing(anchorToken);
  const secondaryCenter = secondaryToken ? standing(secondaryToken) : null;

  const adjacent = reachableCells.filter(cell => touching(token, anchorToken, cell));

  if (adjacent.length) {
    if (secondaryToken) {
      adjacent.sort((a, b) => {
        const da = measureDist(a.center, secondaryCenter);
        const db = measureDist(b.center, secondaryCenter);
        return da - db;
      });
    }
    return { cell: adjacent[0], isAdjacent: true };
  }

  return { cell: findBestCellTowardTarget(reachableCells, anchorCenter), isAdjacent: false };
}

function lineSpots(token, grid, angleRad, maxSquares) {
  const { x, y } = spotOf(token);
  if (grid.isHexagonal) {
    const from = startSpot(token, grid);
    const middle = { x: from.x + spanX(grid) / 2, y: from.y + spanY(grid) / 2 };
    const reach = maxSquares * grid.size;
    const offsets = grid.getDirectPath([middle, { x: middle.x + Math.cos(angleRad) * reach, y: middle.y + Math.sin(angleRad) * reach }]);
    const home = grid.getTopLeftPoint(offsets[0]);
    return offsets.slice(1, maxSquares + 1).map((offset, i) => {
      const to = grid.getTopLeftPoint(offset);
      return { ...hexSpot(token, grid, { x: from.x + to.x - home.x, y: from.y + to.y - home.y }), step: i + 1 };
    });
  }
  const spots = [];
  for (let i = 1; i <= maxSquares; i++) {
    const dist = i * grid.size;
    if (grid.isGridless) spots.push({ ...whole({ x: x + Math.cos(angleRad) * dist, y: y + Math.sin(angleRad) * dist }), step: i });
    else spots.push({ ...snapTopLeft(x + Math.round(Math.cos(angleRad) * dist), y + Math.round(Math.sin(angleRad) * dist)), step: i });
  }
  return spots;
}

export function computeRayDestination(token, angleRad, maxSquares) {
  const grid = canvas.grid;
  const { x: fromX, y: fromY } = spotOf(token);
  const from = { x: fromX, y: fromY };
  let current = from;
  let movedSquares = 0;
  const route = [];

  for (const { step, ...candidate } of lineSpots(token, grid, angleRad, maxSquares)) {
    if (candidate.x === current.x && candidate.y === current.y) continue;

    const fromCenter = centerAt(token, current.x, current.y, grid);
    const toCenter = centerAt(token, candidate.x, candidate.y, grid);
    if (isCellBlocked(token, fromCenter, toCenter, candidate.x, candidate.y, grid)) break;

    current = candidate;
    movedSquares = step;
    route.push(candidate);
  }

  const middles = [rulerPoint(token, from.x, from.y, grid), ...route.map(at => rulerPoint(token, at.x, at.y, grid))];
  const costs = route.map((_at, i) => (typeof grid.measurePath === "function" ? grid.measurePath(middles.slice(0, i + 2)).distance : measureDist(middles[0], middles[i + 1])));
  return { x: current.x, y: current.y, squares: movedSquares, route, costs };
}

export function computeBlinkDestination(token, angleRad, maxSquares) {
  const grid = canvas.grid;
  const { x: originX, y: originY } = spotOf(token);
  const origin = { x: originX, y: originY };
  const fromCenter = centerAt(token, origin.x, origin.y, grid);
  const sight = CONFIG.Canvas?.polygonBackends?.sight;

  for (const { step, ...candidate } of lineSpots(token, grid, angleRad, maxSquares).reverse()) {
    if (candidate.x === origin.x && candidate.y === origin.y) continue;
    if (isOutOfBounds(token, candidate.x, candidate.y, grid)) continue;
    if (isCellOccupied(token, candidate.x, candidate.y, grid)) continue;
    const toCenter = centerAt(token, candidate.x, candidate.y, grid);
    if (sight?.testCollision?.(fromCenter, toCenter, { type: "sight", mode: "any", ...wallsOf(token) })) continue;
    const cost = measureDist(rulerPoint(token, origin.x, origin.y, grid), rulerPoint(token, candidate.x, candidate.y, grid));
    return { x: candidate.x, y: candidate.y, squares: step, cost };
  }

  return { x: origin.x, y: origin.y, squares: 0, cost: 0 };
}
