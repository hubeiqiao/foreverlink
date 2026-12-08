"""Read the LibDeflate printable, raw DEFLATE, LibSerialize v1/v2 Archivist format."""

from io import BytesIO
import struct
import zlib

ALPHABET = {c: i for i, c in enumerate('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()')}
MAX_IMAGE = 32 * 1024 * 1024


def decode_archive(encoded):
    packed = bytearray()
    bits = width = 0
    for c in encoded.strip():
        if c not in ALPHABET:
            raise ValueError('Invalid Archivist printable data')
        bits |= ALPHABET[c] << width
        width += 6
        if width >= 8:
            packed.append(bits & 255)
            bits >>= 8
            width -= 8
    inflater = zlib.decompressobj(-15)
    image = inflater.decompress(packed, MAX_IMAGE + 1)
    if not inflater.eof or inflater.unused_data or len(image) > MAX_IMAGE:
        raise ValueError('Invalid or oversized Archivist image')
    return LibSerialize(image).decode()


class LibSerialize:
    def __init__(self, data):
        self.stream = BytesIO(data)
        self.tables = []
        self.strings = []

    def read(self, length):
        result = self.stream.read(length)
        if len(result) != length:
            raise ValueError('Truncated LibSerialize image')
        return result

    def uint(self, length=1):
        return int.from_bytes(self.read(length), 'big')

    def string(self, length):
        # Match the byte-preserving text representation used by the SavedVariables parser.
        result = self.read(length).decode('latin1')
        if length > 2:
            self.strings.append(result)
        return result

    def table(self, array_count, map_count):
        result = {}
        self.tables.append(result)
        for i in range(1, array_count + 1):
            result[i] = self.value()
        for _ in range(map_count):
            key = self.value()
            value = self.value()
            if isinstance(key, (int, float, bool, str)):
                result[key] = value
        return result

    def reference(self, refs, width):
        index = self.uint(width)
        if not 1 <= index <= len(refs):
            raise ValueError('Invalid LibSerialize reference')
        return refs[index - 1]

    def value(self):
        tag = self.uint()
        if tag & 1:
            return tag >> 1
        if tag & 2:
            kind = (tag >> 2) & 3
            count = tag >> 4
            if kind == 0:
                return self.string(count)
            if kind == 1:
                return self.table(0, count)
            if kind == 2:
                return self.table(count, 0)
            return self.table(count % 4 + 1, count // 4 + 1)
        if tag & 4:
            number = (self.uint() << 4) | (tag >> 4)
            return -number if tag & 8 else number

        kind = tag >> 3
        if kind == 0:
            return None
        if kind <= 8:
            number = self.uint((2, 3, 4, 7)[(kind - 1) // 2])
            return number if kind % 2 else -number
        if kind == 9:
            return struct.unpack('>d', self.read(8))[0]
        if kind in (10, 11):
            number = float(self.read(self.uint()))
            return number if kind == 10 else -number
        if kind in (12, 13):
            return kind == 12

        group, offset = divmod(kind - 14, 3)
        width = offset + 1
        if group == 0:
            return self.string(self.uint(width))
        if group == 1:
            return self.table(0, self.uint(width))
        if group == 2:
            return self.table(self.uint(width), 0)
        if group == 3:
            return self.table(self.uint(width), self.uint(width))
        return self.reference(self.strings if group == 4 else self.tables, width)

    def decode(self):
        if self.uint() not in (1, 2):
            raise ValueError('Unsupported LibSerialize version')
        result = self.value()
        if not isinstance(result, dict):
            raise ValueError('Expected an Archivist table')
        if self.stream.read(1):
            raise ValueError('Trailing LibSerialize data')
        return result
