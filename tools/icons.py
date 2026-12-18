"""Render the skip symbol as antialiased PNGs with the Python standard library."""
import struct
import zlib
from pathlib import Path


def pixel(x, y):
    if max(abs(x) - .55, 0)**2 + max(abs(y) - .55, 0)**2 > .45**2:
        return (16, 23, 37, 0)
    if (-.43 < x < .29 and abs(y) < (.29-x)*.66) or (.33 < x < .49 and abs(y) < .45):
        return (83, 227, 194, 255)
    return (16, 23, 37, 255)


def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag+data))


for n in (16, 32, 48, 128):
    data = bytearray()
    for y in range(n):
        data.append(0)
        for x in range(n):
            samples = [pixel((x+(i+.5)/4)*2/n-1, (y+(j+.5)/4)*2/n-1)
                       for i in range(4) for j in range(4)]
            data.extend(sum(c)//16 for c in zip(*samples))
    header = struct.pack('>IIBBBBB', n, n, 8, 6, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(data)) + chunk(b'IEND', b'')
    (Path(__file__).resolve().parents[1]/'extension/icons'/f'{n}.png').write_bytes(png)
