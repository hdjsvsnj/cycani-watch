import json
import os
import sys
import urllib.request
import urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
TITLES = os.path.join(HERE, "titles.json")

BASE = os.environ.get("AUVFUN_BASE", "http://server.z1i.cn")
ACCOUNT = os.environ.get("AUVFUN_ACCOUNT", "")
PASSWORD = os.environ.get("AUVFUN_PASS", "")
SRC_KEYS = {"ghg", "auv4k3", "comic_ghg"}


def post_json(url, obj, token=None):
    data = json.dumps(obj).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST")
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.loads(r.read().decode("utf-8"))


def get_json(url, token):
    req = urllib.request.Request(url)
    req.add_header("Authorization", "Bearer " + token)
    req.add_header("Accept", "application/json")
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    if not ACCOUNT or not PASSWORD:
        print("缺少 AUVFUN_ACCOUNT / AUVFUN_PASS")
        return 2
    try:
        login = post_json(BASE + "/auth/login", {"account": ACCOUNT, "password": PASSWORD})
    except urllib.error.HTTPError as e:
        print("登录失败 HTTP %s: %s" % (e.code, e.read().decode("utf-8", "ignore")[:200]))
        return 2
    token = login.get("token")
    if not token:
        print("登录返回里没有 token: " + json.dumps(login, ensure_ascii=False)[:200])
        return 2

    fav = get_json(BASE + "/sync/favorites", token)
    items = fav.get("items") or []
    names, seen = [], set()
    for it in items:
        key = str(it.get("sourceKey") or "").strip().lower()
        if key not in SRC_KEYS:
            continue
        name = str(it.get("name") or "").replace("&#039;", "'").strip()
        if name and name not in seen:
            seen.add(name)
            names.append(name)

    if not names:
        print("云端收藏里没有 ghg(auv4k3) 的条目，保留原清单")
        return 0

    old = []
    try:
        old = json.load(open(TITLES, encoding="utf-8")).get("titles") or []
    except Exception:
        pass
    json.dump({"titles": names}, open(TITLES, "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    print("已从云端收藏同步 %d 部：" % len(names))
    for n in names:
        print("  " + n)
    added = [n for n in names if n not in old]
    removed = [n for n in old if n not in names]
    if added:
        print("新增：" + "、".join(added))
    if removed:
        print("移除：" + "、".join(removed))
    return 0


if __name__ == "__main__":
    sys.exit(main())