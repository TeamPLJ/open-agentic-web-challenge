"""
내 컴퓨터에서 시험해 보기 위한 정적 파일 호스팅 (개발용) — 실제 배포는 GitHub Pages 같은 HTTPS 정적 호스팅
파일을 그대로 내보내기만 하고 아무 계산도 하지 않음 (모델 실행·암호화는 모두 브라우저 안에서)

  실행: tools\\serve.bat
  앱 폴더 안에 models/ 가 있으면 앱 폴더를, 없으면 한 단계 위 폴더를 내보냄 (사이트가 models/ 를 자동으로 찾음)
"""
import http.server
import os
import socketserver
import sys
import webbrowser

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ROOT = APP if os.path.isdir(os.path.join(APP, "models")) else os.path.dirname(APP)
PATH = "/" if ROOT == APP else "/" + os.path.basename(APP) + "/"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080


class Handler(http.server.SimpleHTTPRequestHandler):
    # 윈도우 레지스트리에 .js 가 text/plain 으로 등록돼 있으면 모듈이 안 열리므로 직접 지정
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
                      ".wasm": "application/wasm", ".onnx": "application/octet-stream", ".html": "text/html; charset=utf-8"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer(("127.0.0.1", PORT), Handler) as s:
        url = f"http://localhost:{PORT}{PATH}"
        print("정적 호스팅:", ROOT, "→", url, "(끄려면 이 창을 닫으세요)")
        if "--no-open" not in sys.argv:
            webbrowser.open(url)
        s.serve_forever()
