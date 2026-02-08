const http = require("http");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const dataDir = path.join(root, "data");
const port = process.env.PORT || 3000;

const jsonRoutes = {
  "/api/stats": path.join(dataDir, "stats.json"),
  "/api/documents": path.join(dataDir, "documents.json"),
  "/api/temperature": path.join(dataDir, "temperature.json"),
  "/api/compliance": path.join(dataDir, "compliance.json")
};

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml"
};

function send(res, statusCode, body, headers = {}) {
  res.writeHead(statusCode, headers);
  res.end(body);
}

function sendFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      send(res, 404, "Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = contentTypes[ext] || "application/octet-stream";
    send(res, 200, data, { "Content-Type": type });
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  if (jsonRoutes[pathname]) {
    sendFile(res, jsonRoutes[pathname]);
    return;
  }

  if (pathname === "/api/report") {
    sendFile(res, path.join(root, "report-sample.pdf"));
    return;
  }

  const requested = pathname === "/" ? "dashboard.html" : pathname.slice(1);
  const safePath = path.normalize(path.join(root, requested));

  if (!safePath.startsWith(root)) {
    send(res, 403, "Forbidden");
    return;
  }

  fs.stat(safePath, (err, stats) => {
    if (err || stats.isDirectory()) {
      send(res, 404, "Not found");
      return;
    }
    sendFile(res, safePath);
  });
});

server.listen(port, () => {
  console.log(`HACCP dashboard server running at http://localhost:${port}`);
});
