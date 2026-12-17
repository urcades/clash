"""PORT=8094 python3 tools/perf/packing.py   (websockets 16, fresh local server)

Open two sockets for the same seat at once. Count incoming data payload bytes
through the first floor, including messages the server chose to leave plain.
WebSocket headers, control frames and the HTTP handshake are excluded.
"""

import os
import secrets
import time
import urllib.request
from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor

from websockets.extensions.permessage_deflate import ClientPerMessageDeflateFactory
from websockets.sync.client import connect


class Meter(ClientPerMessageDeflateFactory):
    """Pair each recv() with its size before permessage-deflate decoding."""

    def __init__(self):
        super().__init__()
        self.sizes = deque()

    def process_response_params(self, params, accepted_extensions):
        extension = super().process_response_params(params, accepted_extensions)
        decode = extension.decode
        size = 0

        def measured(frame, *, max_size=None):
            nonlocal size
            if frame.opcode < 8:
                size += len(frame.data)
                if frame.fin:
                    self.sizes.append(size)
                    size = 0
            return decode(frame, max_size=max_size)

        extension.decode = measured
        return extension


def capture(url, packed):
    meter = Meter()
    counts, raw, wire, tags = Counter(), Counter(), Counter(), Counter()
    groups = {1: "bodies", 2: "changes", 5: "items", 8: "items", 9: "patches"}
    deadline = time.monotonic() + 30
    with connect(url + ("&vox=1" if packed else ""), extensions=[meter],
                 compression=None, proxy=None, max_size=16_000_000, close_timeout=0.2) as ws:
        if "permessage-deflate" not in ws.response.headers.get("Sec-WebSocket-Extensions", ""):
            raise RuntimeError("Server didn't negotiate permessage-deflate")
        while True:
            msg = ws.recv(timeout=max(0, deadline - time.monotonic()))
            group = "other"
            if isinstance(msg, bytes):
                tags[msg[0]] += 1
                group = groups.get(msg[0] & 0x7f, "other")
            counts[group] += 1
            raw[group] += len(msg if isinstance(msg, bytes) else msg.encode())
            wire[group] += meter.sizes.popleft()
            if isinstance(msg, str):
                kind, _, body = msg.partition("\n")
                if kind == "arms":
                    ws.send("arrows~")
                    ws.send("items")
                elif kind == "dm-ping":
                    ws.send("dm-pong " + body.strip())
                elif kind == "error":
                    raise RuntimeError(body)
                elif kind == "floor":
                    break
    if bool(tags.keys() & {129, 130, 133, 136}) != packed:
        raise RuntimeError(f"Unexpected voxel format for packed={packed}: {tags}")
    for counter in (counts, raw, wire):
        counter["total"] = sum(counter.values())
    return counts, raw, wire


def compare(mode, route, kit):
    host = "127.0.0.1:" + str(int(os.environ.get("PORT", "8090")))
    who = secrets.token_hex(8)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    join = f"http://{host}/dm/join?who={who}&name=player&body=slight&form=0&kit={kit}{route}"
    with opener.open(join, timeout=20) as response:
        if response.readline().strip() != b"joined":
            raise RuntimeError(f"Couldn't join {mode}. Use a fresh local server.")
    with ThreadPoolExecutor(2) as pool:
        url = f"ws://{host}/ws?dm={who}{route}"
        legacy, packed = [pool.submit(capture, url, flag) for flag in (False, True)]
        a, b = legacy.result(), packed.result()
    print(f"{mode:12}   legacy count/raw/wire    packed count/raw/wire   saved")
    for group in ("bodies", "changes", "items", "patches", "other", "total"):
        before, after = a[2][group], b[2][group]
        saved = f"{1 - after / before:.1%}" if before else "-"
        print(f"{group:12} {a[0][group]:5} {a[1][group]:9} {before:8}"
              f" {b[0][group]:5} {b[1][group]:9} {after:8} {saved:>7}")


if __name__ == "__main__":
    compare("Deathmatch", "", 4)
    compare("Shellshock", "&mode=guns", 5)
