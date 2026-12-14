"""Draws the app icons (public/icons/*.png) from scratch. Run: python3 scripts/make_icons.py"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
BG = (37, 99, 235)  # --accent (light theme)
FG = (255, 255, 255)
# Rising equity line, in a 0..1 box.
POINTS = [(0.0, 0.78), (0.28, 0.52), (0.48, 0.64), (0.72, 0.30), (1.0, 0.12)]


def draw(size: int, content: float, rounded: bool) -> Image.Image:
    scale = 4  # supersample for smooth edges
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=BG)
    else:
        d.rectangle([0, 0, s, s], fill=BG)
    box = s * content
    off = (s - box) / 2
    pts = [(off + x * box, off + y * box) for x, y in POINTS]
    width = max(2, int(box * 0.085))
    d.line(pts, fill=FG, width=width, joint="curve")
    r = width * 0.9
    for x, y in pts[:1] + pts[-1:]:
        d.ellipse([x - r, y - r, x + r, y + r], fill=FG)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    draw(192, 0.62, True).save(OUT / "icon-192.png")
    draw(512, 0.62, True).save(OUT / "icon-512.png")
    # Maskable: full-bleed background, content inside the 80% safe zone.
    draw(512, 0.5, False).save(OUT / "maskable-512.png")
    draw(180, 0.6, False).convert("RGB").save(OUT / "apple-touch-icon.png")


if __name__ == "__main__":
    main()
