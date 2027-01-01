// Same-origin Vercel bridge. Never forward unrelated cookies or accept a host from the request.
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  const backend = process.env.TREASURY_BACKEND_ORIGIN;
  if (!backend) return res.status(503).json({ error: "계약 서버 연결 대기 중입니다." });
  try {
    const origin = new URL(backend);
    if (origin.protocol !== "https:" || origin.origin !== backend) throw Error();
    const query = new URL(req.url, "https://localhost");
    const path = req.query?.route || query.pathname.replace(/^\/api\/treasury\//, "");
    if (typeof path !== "string" || !/^[a-zA-Z0-9_/-]{1,128}$/.test(path)) return res.status(400).end();
    const url = new URL("/api/treasury/" + path, origin);
    for (const key of ["contract", "state", "code", "error", "scope", "before"])
      if (typeof req.query[key] === "string") url.searchParams.set(key, req.query[key]);
    const headers = {
      cookie: (req.headers.cookie || "")
        .split(/;\s*/)
        .filter((x) => /^(treasury|oauth)=/.test(x))
        .join("; "),
    };
    if (req.headers.origin) headers.origin = req.headers.origin;
    if (!["GET", "POST"].includes(req.method)) return res.status(405).end();
    if (req.method === "POST") {
      if (!req.headers["content-type"]?.startsWith("application/json")) return res.status(415).end();
      headers["content-type"] = "application/json";
    }
    const r = await fetch(url, {
      method: req.method,
      headers,
      redirect: "manual",
      body: req.method === "POST" ? JSON.stringify(req.body) : undefined,
      signal: AbortSignal.timeout(25000),
    });
    const cookies = r.headers.getSetCookie();
    if (cookies.length) res.setHeader("Set-Cookie", cookies);
    if (r.status === 302) {
      res.setHeader("Location", r.headers.get("location"));
      return res.status(302).end();
    }
    return res.status(r.status).json(await r.json());
  } catch {
    return res.status(503).json({ error: "계약 서버가 응답하지 않습니다." });
  }
}
