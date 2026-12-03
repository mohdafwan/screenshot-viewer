from PIL import Image, ImageDraw
palette = [(255, 94, 58), (58, 134, 255), (46, 196, 182), (250, 204, 21), (168, 85, 247)]
for i, color in enumerate(palette, start=1):
    w, h = 320, 690
    img = Image.new("RGB", (w, h), (18, 18, 22))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        d.line([(0, y), (w, y)], fill=(
            int(color[0] * (1 - t) + 20 * t),
            int(color[1] * (1 - t) + 20 * t),
            int(color[2] * (1 - t) + 20 * t),
        ))
    d.rectangle([28, 40, w - 28, h - 40], outline=(255, 255, 255), width=3)
    d.text((44, 80), f"SCREEN {i}", fill=(255, 255, 255))
    d.text((44, 120), "FAKE APP CONTENT", fill=(255, 255, 255))
    d.ellipse([44, 200, 140, 296], fill=(255, 255, 255))
    img.save(f"tests/shot{i}.png")
print("images written")
