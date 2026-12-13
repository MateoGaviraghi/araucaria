// D-058 / G-074: the Worker's real entry. Cloudflare's static assets answer a `Range` request
// with 200 and the whole file, and Safari (every iPhone) refuses to play a <video> served that
// way. `wrangler.jsonc` sends `/media/*.mp4` here first (`run_worker_first`); this file answers
// those with 206 and the bytes asked for. Everything else goes to the OpenNext handler untouched.
import openNext from "./.open-next/worker.js";

const VIDEO = /^\/media\/.+\.mp4$/;

async function serveVideo(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  const asset = await env.ASSETS.fetch(new Request(request.url, { method: "GET" }));
  if (asset.status !== 200) return asset;

  const bytes = await asset.arrayBuffer();
  const size = bytes.byteLength;
  const headers = new Headers({
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=86400",
  });
  const etag = asset.headers.get("ETag");
  if (etag) headers.set("ETag", etag);

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") ?? "");
  if (!range || (range[1] === "" && range[2] === "")) {
    headers.set("Content-Length", String(size));
    return new Response(request.method === "HEAD" ? null : bytes, { status: 200, headers });
  }

  // "bytes=a-b", "bytes=a-" or the suffix form "bytes=-n" (the last n bytes).
  const start = range[1] === "" ? Math.max(size - Number(range[2]), 0) : Number(range[1]);
  const end = range[1] === "" || range[2] === "" ? size - 1 : Math.min(Number(range[2]), size - 1);
  if (start >= size || start > end) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }

  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(request.method === "HEAD" ? null : bytes.slice(start, end + 1), { status: 206, headers });
}

const worker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // One address for the site: www answers with a permanent redirect to the bare domain.
    if (url.hostname.startsWith("www.")) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 308);
    }
    if (VIDEO.test(url.pathname)) return serveVideo(request, env);
    return openNext.fetch(request, env, ctx);
  },
};

export default worker;
