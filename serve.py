# 手元で確認するための簡易サーバー
#   python serve.py        → http://localhost:8000/
#   python serve.py 8080   → ポートを変える
#
# Windows では .js が text/plain として返されることがあり、
# ブラウザが ES Modules を読み込めなくなるため、MIME タイプを明示する。
import http.server
import mimetypes
import sys

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".html": "text/html",
    }


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"http://localhost:{port}/ で開いてください（終了は Ctrl+C）")
    http.server.ThreadingHTTPServer(("", port), Handler).serve_forever()
