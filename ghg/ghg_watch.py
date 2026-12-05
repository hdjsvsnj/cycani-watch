import json, os, subprocess, sys, smtplib, ssl
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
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

    # 带封面的 HTML 版本
    cards = []
    for item in (changed or [(t, None, c) for t, c in snap.items()]):
        title, old, cur = item
        pic = str(cur.get("pic") or "").strip()
        if old:
            head = "第 %s 集" % cur.get("episodes")
            sub = "%s 集 → %s 集" % (old.get("episodes"), cur.get("episodes"))
        else:
            head = "第 %s 集" % cur.get("episodes")
            sub = "当前状态"
        remark = str(cur.get("remarks") or "")
        img = ('<img src="%s" width="96" style="width:96px;border-radius:8px;display:block" alt="">' % pic) if pic else ""
        cards.append(
            '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%%;max-width:560px;'
            'margin:0 0 14px 0;border:1px solid #ececf0;border-radius:12px;background:#ffffff">'
            '<tr><td style="width:96px;padding:12px;vertical-align:top">%s</td>'
            '<td style="padding:12px 14px 12px 0;vertical-align:top;font-family:-apple-system,BlinkMacSystemFont,'
            '\'PingFang SC\',\'Microsoft YaHei\',sans-serif">'
            '<div style="font-size:15px;font-weight:600;color:#1a1a1a;line-height:1.4">%s</div>'
            '<div style="font-size:13px;color:#ff5a3c;margin-top:4px">%s</div>'
            '<div style="font-size:12px;color:#8a8a8f;margin-top:4px">%s</div>'
            '</td></tr></table>' % (img, title, sub, remark))

    html = (
        '<div style="background:#f6f6f8;padding:20px 16px;font-family:-apple-system,BlinkMacSystemFont,'
        '\'PingFang SC\',\'Microsoft YaHei\',sans-serif">'
        '<div style="max-width:560px;margin:0 auto 14px auto">'
        '<div style="font-size:13px;color:#8a8a8f">动漫共和国 · Auv4K3 更新监控</div>'
        '<div style="font-size:19px;font-weight:700;color:#1a1a1a;margin-top:2px">%s</div>'
        '</div>%s'
        '<div style="max-width:560px;margin:0 auto;font-size:11px;color:#a0a0a5">监控时间 %s</div>'
        '</div>'
    ) % ("有 %d 部更新" % len(changed) if changed else "当前状态",
         "".join(cards),
         __import__("datetime").datetime.now().strftime("%Y-%m-%d %H:%M"))

    msg = MIMEMultipart("alternative")
    msg.attach(MIMEText(body, "plain", "utf-8"))
    msg.attach(MIMEText(html, "html", "utf-8"))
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