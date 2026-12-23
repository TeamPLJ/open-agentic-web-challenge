// CLI 시험용: 전역 fetch를 R02_FAKE_FILES(경로 → JSON)로 바꿉니다. 실제 네트워크에는 나가지 않습니다.
const files = JSON.parse(process.env.R02_FAKE_FILES ?? "{}");

globalThis.fetch = async (url, init) => {
  const { pathname } = new URL(new Request(url, init).url);
  const headers = { "access-control-allow-origin": "*", "content-type": "application/json" };
  if (!Object.hasOwn(files, pathname)) return new Response("not found", { status: 404, headers });
  return new Response(JSON.stringify(files[pathname]), { status: 200, headers });
};
