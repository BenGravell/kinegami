"""Build intermediate scenery from the existing Stockholm WebP tiles.

Run python -m scripts.stockholm_scenery from the repository root.
"""

from pathlib import Path

from PIL import Image

ATLAS = Path("web/src/features/planner/atlas")


def combine(source, x, y, count, size, padding):
    # Preserve the outside gutters and remove internal ones before resampling.
    span = count * size
    result = Image.new("RGB", (span + 2 * padding,) * 2)
    for j in range(count):
        for i in range(count):
            tile = source / f"{x + i}-{y + j}.webp"
            if not tile.exists():
                continue
            with Image.open(tile) as image:
                edge = (image.width - 3 * size) // 2
                left = 0 if i == 0 else edge
                top = 0 if j == 0 else edge
                right = image.width if i == count - 1 else image.width - edge
                bottom = image.height if j == count - 1 else image.height - edge
                region = image.crop((left, top, right, bottom))
                box = (
                    i * size + (padding if i else 0),
                    j * size + (padding if j else 0),
                    (i + 1) * size + (padding if i < count - 1 else 2 * padding),
                    (j + 1) * size + (padding if j < count - 1 else 2 * padding),
                )
                result.paste(
                    region.resize((box[2] - box[0], box[3] - box[1]), Image.Resampling.LANCZOS), box
                )
    return result


if __name__ == "__main__":
    city = ATLAS / "city"
    output = city / "middle"
    output.mkdir(exist_ok=True)
    for j in range(9):
        for i in range(9):
            image = combine(city, i * 2, j * 2, 2, 768, 2)
            if image.getbbox():
                image.save(output / f"{i}-{j}.webp", quality=88, method=2)
    combine(ATLAS, 0, 0, 6, 384, 0).save(ATLAS / "middle.webp", quality=92, method=2)
