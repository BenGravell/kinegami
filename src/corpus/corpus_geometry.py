"""Construct corpus footprint and exemplar geometry."""

import numpy as np


def footprint_grid(bounds, scale, cell_size=1.0, padding=1):
    """Allocate the footprint grid, including its padded border."""
    low, high = grid_cells(bounds, scale, cell_size)
    low -= padding + 1
    high += padding + 2
    shape = high - low
    if np.prod(shape, dtype=np.int64) > 25_000_000:
        raise ValueError("Corpus footprint grid is too large")
    return np.zeros(tuple(shape), dtype=bool), low


def grid_cells(positions, scale, cell_size=1.0):
    return np.floor(positions.reshape(-1, 2).astype(np.float64) * scale / cell_size).astype(
        np.int32
    )


def trace_footprint(occupied, low, cell_size=1.0, padding=1):
    """Trace the union of padded grid cells containing any trajectory vertex.

    A one-metre grid and one-cell padding form a compact, deterministic
    concave footprint, retaining disconnected islands and enclosed holes.
    Coordinates are metres, independent of the corpus quantization.
    """
    shape = occupied.shape
    expanded = np.zeros_like(occupied)
    for dx in range(-padding, padding + 1):
        for dy in range(-padding, padding + 1):
            if dx * dx + dy * dy <= padding * padding:
                xs = slice(max(0, dx), min(shape[0], shape[0] + dx))
                ys = slice(max(0, dy), min(shape[1], shape[1] + dy))
                expanded[xs, ys] |= occupied[
                    slice(max(0, -dx), min(shape[0], shape[0] - dx)),
                    slice(max(0, -dy), min(shape[1], shape[1] - dy)),
                ]
    # Oriented edges keep occupied cells on the left.  At a diagonal
    # contact, take the leftmost turn so each boundary remains a ring.
    edges = {}

    def add(x, y, nx, ny):
        edges.setdefault((x, y), set()).add((nx, ny))

    for x, y in np.argwhere(expanded & ~np.roll(expanded, 1, axis=1)):
        add(int(x), int(y), int(x + 1), int(y))
    for x, y in np.argwhere(expanded & ~np.roll(expanded, -1, axis=0)):
        add(int(x + 1), int(y), int(x + 1), int(y + 1))
    for x, y in np.argwhere(expanded & ~np.roll(expanded, -1, axis=1)):
        add(int(x + 1), int(y + 1), int(x), int(y + 1))
    for x, y in np.argwhere(expanded & ~np.roll(expanded, 1, axis=0)):
        add(int(x), int(y + 1), int(x), int(y))
    rings = []
    while edges:
        start = min(edges)
        current = start
        previous = (start[0] - 1, start[1])
        ring = [start]
        while True:
            options = edges[current]
            dx, dy = current[0] - previous[0], current[1] - previous[1]
            # Left, straight, right, reverse.
            directions = [(-dy, dx), (dx, dy), (dy, -dx), (-dx, -dy)]
            nxt = next(
                (current[0] + a, current[1] + b)
                for a, b in directions
                if (current[0] + a, current[1] + b) in options
            )
            options.remove(nxt)
            if not options:
                del edges[current]
            previous, current = current, nxt
            ring.append(current)
            if current == start:
                break
        # Remove collinear grid points to keep the payload compact.
        vertices = ring[:-1]
        simplified = [
            v
            for i, v in enumerate(vertices)
            if (
                (v[0] - vertices[i - 1][0]) * (vertices[(i + 1) % len(vertices)][1] - v[1])
                != (v[1] - vertices[i - 1][1]) * (vertices[(i + 1) % len(vertices)][0] - v[0])
            )
        ]
        area = sum(
            a[0] * b[1] - b[0] * a[1]
            for a, b in zip(simplified, simplified[1:] + simplified[:1], strict=False)
        )
        coordinates = [
            [(x + int(low[0])) * cell_size, (y + int(low[1])) * cell_size] for x, y in simplified
        ]
        coordinates.append(coordinates[0])
        rings.append((area, coordinates))
    polygons = [[ring] for area, ring in rings if area > 0]

    def contains(ring, point):
        x, y = point
        inside = False
        for (x1, y1), (x2, y2) in zip(ring, ring[1:], strict=False):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                inside = not inside
        return inside

    for area, ring in rings:
        if area < 0:
            # A hole belongs to the smallest enclosing outer ring.
            candidates = [p for p in polygons if contains(p[0], ring[0])]
            if not candidates:
                raise ValueError("Footprint hole has no enclosing polygon")
            parent = min(
                candidates,
                key=lambda p: abs(
                    sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p[0], p[0][1:], strict=False))
                ),
            )
            parent.append(ring)
    return polygons


def read_exemplars(exemplar_path, model, frames):
    exemplar_geometry = None
    if exemplar_path.exists():
        raw = np.fromfile(exemplar_path, dtype="<i2")
        exemplar_count, remainder = divmod(raw.size, frames * 2)
        if (
            not exemplar_count
            or remainder
            or model.get("count", exemplar_count) != exemplar_count
            or model.get("frames", frames) != frames
        ):
            raise ValueError(f"Invalid exemplar geometry: {exemplar_path}")
        exemplar_geometry = raw.reshape(exemplar_count, frames, 2)
    return exemplar_geometry
