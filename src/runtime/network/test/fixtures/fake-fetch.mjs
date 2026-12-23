// 시험용 가짜 fetch: files(경로 → JSON)로만 응답하고 실제 네트워크에는 나가지 않습니다.
// calls에는 요청한 주소가 순서대로 남습니다.
export function createFakeFetch(files, { cors = true } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const address = new Request(url, init).url;
    calls.push(address);
    const { pathname } = new URL(address);
    const headers = { "content-type": "application/json" };
    if (cors) headers["access-control-allow-origin"] = "*";
    if (!Object.hasOwn(files, pathname)) return new Response("not found", { status: 404, headers });
    return new Response(JSON.stringify(files[pathname]), { status: 200, headers });
  };
  return { fetchImpl, calls };
}

// CLI 시험용: --import로 불러오면 전역 fetch를 R02_FAKE_FILES의 응답으로 바꿉니다.
if (process.env.R02_FAKE_FILES !== undefined) {
  globalThis.fetch = createFakeFetch(JSON.parse(process.env.R02_FAKE_FILES)).fetchImpl;
}
