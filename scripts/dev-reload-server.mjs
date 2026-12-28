import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { DEV_RELOAD_PORT } from "./dev-reload-config.mjs";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const LOOPBACK_HOST = "127.0.0.1";

/**
 * Encodes a WebSocket text frame sent from the server to a browser client.
 *
 * @param text — Message text.
 * @returns Serialized WebSocket frame.
 */
function encodeTextFrame(text) {
    const payload = Buffer.from(text, "utf8");

    if (payload.length < 126) {
        return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
    }

    const header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);

    return Buffer.concat([header, payload]);
}

/**
 * Starts the local WebSocket server used by development builds.
 *
 * Clients receive the current build token on connect and a new token after
 * every successful rebuild. The server ignores incoming frames and relies on
 * the client keepalive messages to keep the service worker alive.
 *
 * @param port — Loopback port to listen on.
 * @returns Controls for notifying builds and closing the server.
 */
export function startDevReloadServer(port = DEV_RELOAD_PORT) {
    const session = randomUUID();
    let build = 0;
    const sockets = new Set();

    const broadcast = (payload) => {
        const frame = encodeTextFrame(JSON.stringify(payload));

        for (const socket of sockets) {
            if (!socket.destroyed) {
                socket.write(frame);
            }
        }
    };

    const server = createServer((_request, response) => {
        response.writeHead(426, { "Content-Type": "text/plain" });
        response.end("WebSocket upgrade required");
    });

    server.on("upgrade", (request, socket) => {
        const key = request.headers["sec-websocket-key"];

        if (typeof key !== "string") {
            socket.destroy();
            return;
        }

        const accept = createHash("sha1").update(key + WS_GUID).digest("base64");

        socket.write([
            "HTTP/1.1 101 Switching Protocols",
            "Upgrade: websocket",
            "Connection: Upgrade",
            `Sec-WebSocket-Accept: ${accept}`,
            "",
            ""
        ].join("\r\n"));

        socket.on("data", () => {
            // Client keepalive frames are intentionally ignored.
        });
        socket.on("close", () => sockets.delete(socket));
        socket.on("error", () => sockets.delete(socket));
        sockets.add(socket);
        socket.write(encodeTextFrame(JSON.stringify({ session, build })));
        console.log(`[dev] extension reload client connected (build ${build})`);
    });

    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, LOOPBACK_HOST, () => {
            server.off("error", reject);

            console.log(`[dev] extension reload server listening on ws://${LOOPBACK_HOST}:${port}/`);

            resolve({
                notifyBuild() {
                    build += 1;
                    console.log(`[dev] extension reload notification (build ${build})`);
                    broadcast({ session, build });
                },
                close() {
                    for (const socket of sockets) {
                        socket.destroy();
                    }

                    return new Promise((done) => server.close(() => done()));
                }
            });
        });
    });
}
