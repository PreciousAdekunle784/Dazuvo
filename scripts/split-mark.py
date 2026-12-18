"""Splits the official DAZUVO mark into its two existing parts, for animation.

The mark is a flat PNG made of two separate shapes: the lime arrow and the D.
This script copies each shape's own pixels into its own layer, the same size as
the original, so the layers stack back into the identical mark. Nothing is
redrawn, recoloured or reshaped. Run: python3 scripts/split-mark.py
"""
from PIL import Image

def split(src, arrow_out, body_out):
    im = Image.open(src).convert('RGBA')
    arrow = Image.new('RGBA', im.size, (0, 0, 0, 0))
    body = Image.new('RGBA', im.size, (0, 0, 0, 0))
    a_px, b_px, src_px = arrow.load(), body.load(), im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = src_px[x, y]
            if a == 0:
                continue
            # The arrow is the only green shape; everything else belongs to the D.
            (a_px if g > r + 40 and g > b + 40 else b_px)[x, y] = (r, g, b, a)
    arrow.save(arrow_out, optimize=True)
    body.save(body_out, optimize=True)
    # Check: the layers recombine into the original exactly.
    # The layers don't overlap, so every visible pixel is in exactly one of them, unchanged.
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = src_px[x, y]
            got = a_px[x, y] if a_px[x, y][3] else b_px[x, y]
            assert (a == 0 and got[3] == 0) or got == (r, g, b, a), f'{src}: pixel {x},{y} changed'
            assert not (a_px[x, y][3] and b_px[x, y][3]), f'{src}: pixel {x},{y} in both layers'

split('public/brand/dazuvo-mark.png', 'public/brand/mark-arrow.png', 'public/brand/mark-body.png')
split('public/brand/dazuvo-mark-reversed.png', 'public/brand/mark-arrow-reversed.png', 'public/brand/mark-body-reversed.png')
print('ok')
