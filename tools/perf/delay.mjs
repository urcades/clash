// Optional fixed-delay loopback proxy for the multiplayer probes.
// Start a fresh server on 8094, run this file, then probe port 8095.
// Local TCP scheduling and serialization can add delay on top of the timers.
import { createServer, connect } from "node:net";

const host = "127.0.0.1";
const lag = 40;
createServer({ allowHalfOpen: true }, client => {
  const server = connect({ host, port: 8094, allowHalfOpen: true });
  for (const [a, b] of [[client, server], [server, client]]) {
    a.setNoDelay();
    a.on("error", () => b.destroy());
    a.on("end", () => setTimeout(() => b.end(), lag));
    a.on("data", data => setTimeout(() => {
      if (!b.destroyed && !b.write(data)) {
        a.pause();
        b.once("drain", () => a.resume());
      }
    }, lag));
  }
}).listen(8095, host, () => console.log("Loopback 8095 to 8094, adding 40 ms each way"));
