/** Turns a Lambda function URL event into a web Request. */
export function requestFromUrlEvent(event) {
  const method = event.requestContext?.http?.method ?? "GET";
  const host = event.requestContext?.domainName ?? event.headers?.host ?? "localhost";
  const query = event.rawQueryString ? `?${event.rawQueryString}` : "";
  const hasBody = event.body !== undefined && event.body !== null && method !== "GET" && method !== "HEAD";
  const body = hasBody ? Buffer.from(event.body, event.isBase64Encoded ? "base64" : "utf8") : undefined;
  return new Request(`https://${host}${event.rawPath ?? "/"}${query}`, { method, headers: event.headers ?? {}, body });
}

/** A node:http request listener that runs a web-standard app and streams its reply. */
export function nodeHandler(app) {
  return async (incoming, outgoing) => {
    try {
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const method = incoming.method ?? "GET";
      const body = chunks.length && method !== "GET" && method !== "HEAD" ? Buffer.concat(chunks) : undefined;
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      }
      const response = await app(new Request(`http://${incoming.headers.host ?? "localhost"}${incoming.url}`, { method, headers, body }));
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.flushHeaders();
      if (!response.body) {
        outgoing.end();
        return;
      }
      const reader = response.body.getReader();
      outgoing.on("close", () => {
        if (!outgoing.writableFinished) reader.cancel().catch(() => {});
      });
      for (let part = await reader.read(); !part.done; part = await reader.read()) outgoing.write(part.value);
      outgoing.end();
    } catch (error) {
      console.error(error);
      if (!outgoing.headersSent) outgoing.writeHead(500, { "content-type": "application/json" });
      outgoing.end();
    }
  };
}
