"""Build intermediate scenery from the existing Stockholm WebP tiles.

Run python -m scripts.stockholm_scenery from the repository root.
"""

from pathlib import Path

from PIL import Image

ATLAS = Path("../journey/src/features/planner/atlas")


def combine(source, x, y):
    # Resample across the joins so the filter sees real pixels on both sides.
    size, padding = 768, 2
    span = 2 * size + 2 * padding
    result = Image.new("RGB", (3 * span,) * 2)
    for j in range(2):
        for i in range(2):
            tile = source / f"{x + i}-{y + j}.webp"
            if not tile.exists():
                continue
            with Image.open(tile) as image:
                edge = (image.width - 3 * size) // 2
                left = 0 if i == 0 else edge
                top = 0 if j == 0 else edge
                right = image.width if i else image.width - edge
                bottom = image.height if j else image.height - edge
                region = image.crop((left, top, right, bottom))
                result.paste(
                    region,
                    (3 * (i * size + padding) + left - edge, 3 * (j * size + padding) + top - edge),
                )
    return result.resize((span,) * 2, Image.Resampling.LANCZOS)


if __name__ == "__main__":
    city = ATLAS / "city"
    output = city / "middle"
    output.mkdir(exist_ok=True)
    for j in range(9):
        for i in range(9):
            image = combine(city, i * 2, j * 2)
            if image.getbbox():
                image.save(output / f"{i}-{j}.webp", quality=88, method=2)
