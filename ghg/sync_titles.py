import json, os, re, sys, html

HERE = os.path.dirname(os.path.abspath(__file__))
FAV = os.path.join(HERE, "lanerc_favorites.xml")
TITLES = os.path.join(HERE, "titles.json")
SRC = os.environ.get("GHG_SRC_KEY", "ghg")


def names_from_fav(path):
    raw = open(path, encoding="utf-8", errors="ignore").read()
    m = re.search(r'name="list">(.*?)</string>', raw, re.S)
    if not m:
        return []
    body = html.unescape(m.group(1))
    try:
        items = json.loads(body)
    except Exception:
        # 逐条抓取兜底
        items = [{"name": n, "src": "ghg"} for n in re.findall(r'"name":"(.*?)"', body)]
    out, seen = [], set()
    for it in items:
        if str(it.get("src", "")) != SRC:
            continue
        n = str(it.get("name", "")).strip()
        if n and n not in seen:
            seen.add(n)
            out.append(n)
    return out


def main():
    if not os.path.exists(FAV):
        print(f"没找到 {FAV}")
        return 2
    names = names_from_fav(FAV)
    if not names:
        print(f"收藏里没有 {SRC} 源的条目")
        return 2
    json.dump({"titles": names}, open(TITLES, "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    print(f"已同步 {len(names)} 部：")
    for n in names:
        print("  " + n)
    return 0


if __name__ == "__main__":
    sys.exit(main())