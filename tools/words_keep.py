"""Where the town's old words stand (tools/tower-words.py): what the tools that
wear and fill the town leave clear. In metres, x0 y0 z0 x1 y1 z1."""

KEEP = [
    (-11.6, -5, 184.2, -4.9, 3, 186.4),  # the sunk road's stair on the quay
    (-22.8, -5, 149.2, -15.2, 3, 151.6),  # and in the yard
    (5.0, 0, 186.1, 6.7, 1.7, 187.6), (11.5, 0, 184.4, 13.3, 1.7, 185.9),  # the bridge's name and the water's
    (-14.4, 0, 208.9, -13.2, 1.8, 209.9), (24.0, 0, 163.3, 25.2, 1.9, 164.6),  # the waystone and the flood stone
    (9.1, 1.0, 128.9, 10.9, 1.8, 129.6), (-1.0, 0.3, 213.35, 1.0, 1.0, 213.6),  # the stair's name, the fountain's word
    (-16.6, 1.0, 198.9, -16.2, 1.9, 200.1), (24.0, 1.0, 195.9, 24.8, 1.95, 196.25),  # the inn's name, the outfitter's word
    (34.6, 0, 195.7, 35.8, 1.3, 196.2), (-33.9, 0.6, 184.2, -33.4, 1.3, 186.9),  # the millstone, the chalk
    (39.4, 0.17, 184.0, 39.8, 0.3, 184.6),  # the mark at the ladder
]


def clear(line):
    """whether a plan's `box` or `anchor` line keeps off all of them"""
    if line.startswith("anchor "):
        x, y, z = (int(v) / 1000 for v in line.split()[2:5])
        return not any(k[0] < x < k[3] and k[1] < y < k[4] and k[2] < z < k[5] for k in KEEP)
    if not line.startswith("box "):
        return True
    a = [int(v) / 1000 for v in line.split()[3:9]]
    return not any(a[0] < k[3] and a[3] > k[0] and a[1] < k[4] and a[4] > k[1] and a[2] < k[5] and a[5] > k[2] for k in KEEP)
