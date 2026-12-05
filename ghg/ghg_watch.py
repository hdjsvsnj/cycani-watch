import json, os, subprocess, sys, smtplib, ssl
from email.mime.text import MIMEText
from email.header import Header
from email.utils import formataddr

HERE = os.path.dirname(os.path.abspath(__file__))
SNAP = os.path.join(HERE, "ghg_snapshot.json")
STATE = os.path.join(HERE, "ghg_state.json")
PROB = os.path.join(HERE, "ghg_problems.txt")

SMTP_USER = os.environ.get("SMTP_USER", "")
SMTP_PASS = os.environ.get("SMTP_PASS", "")
MAIL_TO = os.environ.get("MAIL_TO") or SMTP_USER


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def save(path, obj):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)


def collect():
    if os.path.exists(SNAP):
        os.remove(SNAP)
    subprocess.run(["node", os.path.join(HERE, "ghg_collect.js")], cwd=HERE, check=False,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=900)
    return load(SNAP, {})


def main():
    force = "--force" in sys.argv
    if not SMTP_USER or not SMTP_PASS:
        print("缺少 SMTP_USER / SMTP_PASS 环境变量")
        return 2

    if os.environ.get("TEST_MAIL") == "1":
        msg = MIMEText("ghg 云端监控链路测试：SMTP 正常，能发信。", "plain", "utf-8")
        msg["Subject"] = Header("【测试】ghg 云端监控", "utf-8")
        msg["From"] = formataddr(("番剧监控", SMTP_USER))
        msg["To"] = MAIL_TO
        with smtplib.SMTP_SSL("smtp.qq.com", 465, context=ssl.create_default_context(), timeout=40) as s:
            s.login(SMTP_USER, SMTP_PASS)
            s.sendmail(SMTP_USER, [MAIL_TO], msg.as_string())
        print("测试邮件已发送")
        return 0

    snap = collect()
    if not snap:
        print("采集失败：没有拿到任何数据")
        return 2

    state = load(STATE, {})
    changed = []
    for title, cur in snap.items():
        old = state.get(title)
        if old is None:
            state[title] = cur
            continue
        if old.get("remarks") != cur.get("remarks") or old.get("episodes") != cur.get("episodes") \
                or old.get("last") != cur.get("last"):
            changed.append((title, old, cur))
            state[title] = cur
    save(STATE, state)

    if not changed and not force:
        print("无更新")
        return 0

    rows = []
    for title, old, cur in changed:
        rows.append(f"{title}\n  原：{old.get('remarks')}（{old.get('episodes')}集）\n"
                    f"  现：{cur.get('remarks')}（{cur.get('episodes')}集，最新 {cur.get('last')}）")
    if not rows:
        rows = [f"{t}：{c.get('remarks')}（{c.get('episodes')}集，最新 {c.get('last')}）"
                for t, c in snap.items()]

    probs = ""
    if os.path.exists(PROB):
        probs = "\n\n未取到：\n" + open(PROB, encoding="utf-8").read()

    subject = "动漫共和国源更新提醒（%d 部）" % len(changed) if changed else "动漫共和国源当前状态"
    body = "动漫共和国（ghg / Auv4K3）监控\n\n" + "\n".join(rows) + probs

    msg = MIMEText(body, "plain", "utf-8")
    msg["Subject"] = Header(subject, "utf-8")
    msg["From"] = formataddr(("番剧监控", SMTP_USER))
    msg["To"] = MAIL_TO

    with smtplib.SMTP_SSL("smtp.qq.com", 465, context=ssl.create_default_context(), timeout=40) as s:
        s.login(SMTP_USER, SMTP_PASS)
        s.sendmail(SMTP_USER, [MAIL_TO], msg.as_string())
    print("已发送：" + subject)
    return 0


if __name__ == "__main__":
    sys.exit(main())