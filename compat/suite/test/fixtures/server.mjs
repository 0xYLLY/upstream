// The service that the tests start in each checkout. It answers with facts about its process.
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

const marker = readFileSync("marker.txt", "utf8").trim();
console.log(`starting ${marker}`);
console.error(`warning from ${marker}`);

// Lets a test decide when the port opens.
while (existsSync("hold")) await sleep(25);

const server = createServer(async (request, response) => {
	console.log(`${request.method} ${request.url}`);
	if (request.url === "/crash") process.exit(3);
	if (request.url === "/drop") {
		request.socket.destroy();
		return;
	}
	let body = "";
	for await (const chunk of request) body += chunk;
	response.writeHead(request.url === "/fail" ? 500 : 200, {
		"content-type": "application/json",
		"set-cookie": "session=1; Path=/dev",
	});
	response.end(JSON.stringify({ marker, pid: process.pid, headers: request.headers, body }));
});

server.on("upgrade", (_request, socket) => {
	socket.write(
		"HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
	);
	socket.write(marker);
	socket.pipe(socket);
});

server.listen(Number(process.env.PORT), "127.0.0.1");
