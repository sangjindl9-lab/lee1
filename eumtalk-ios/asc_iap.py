#!/usr/bin/env python3
"""이음톡 App Store 앱 내 구입 상품을 만든다(이미 있으면 건너뛴다).
  python3 asc_iap.py <번들ID> <심사용 스크린샷.png>
  - 포인트 3종(소모품): eumtalk.points.100 / 550 / 1200  → ₩1,200 / ₩5,900 / ₩12,000 (가까운 Apple 가격대)
  - VIP 월간 구독: eumtalk.premium.monthly → ₩40,000 (가까운 가격대)
  - 판매 국가: 대한민국, 한국어 표시 이름·설명, 심사용 스크린샷·메모
유료 앱 계약이 활성화되지 않았으면 Apple 이 거부할 수 있다(그 경우 경고만 남기고 끝낸다).
환경변수: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8
"""
import hashlib, json, os, sys, time, urllib.error, urllib.parse, urllib.request
import jwt

BASE = "https://api.appstoreconnect.apple.com"


class ApiError(Exception):
    def __init__(self, code, body):
        super().__init__(f"{code}: {body[:600]}")
        self.code, self.body = code, body


def token():
    now = int(time.time())
    return jwt.encode({"iss": os.environ["ASC_ISSUER_ID"], "iat": now, "exp": now + 1200, "aud": "appstoreconnect-v1"},
                      os.environ["ASC_KEY_P8"], algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"], "typ": "JWT"})


def call(method, path, body=None):
    url = path if path.startswith("http") else BASE + path
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + token(), "Content-Type": "application/json"})
    try:
        r = urllib.request.urlopen(req)
        raw = r.read()
        return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raise ApiError(e.code, e.read().decode())


def all_pages(path):
    out, url = [], path
    while url:
        j = call("GET", url)
        out += j.get("data", [])
        url = j.get("links", {}).get("next")
    return out


def rel(t, i):
    return {"data": {"type": t, "id": i}}


bundle, shot = sys.argv[1], sys.argv[2]
app = call("GET", "/v1/apps?" + urllib.parse.urlencode({"filter[bundleId]": bundle}))["data"][0]
APP = app["id"]
print("앱:", app["attributes"]["name"], APP)

CONSUMABLES = [
    ("eumtalk.points.100", "포인트 100", "이음톡 포인트 100P", 1200),
    ("eumtalk.points.550", "포인트 550", "이음톡 포인트 550P (보너스 포함)", 5900),
    ("eumtalk.points.1200", "포인트 1200", "이음톡 포인트 1,200P (보너스 포함)", 12000),
]
SUB = ("eumtalk.premium.monthly", "VIP 월간", "매월 3,000P 지급, 포인트 할인, VIP 배지", 40000)
REVIEW_NOTE = "Points are consumed in-app (profile boost, greetings to many members, gifts). Open the Me tab (내 정보) > 포인트·VIP to see the products."


def nearest(points, target):
    """가격대 목록에서 목표 금액 이상 가장 가까운 것(없으면 가장 비싼 것)."""
    pts = sorted(points, key=lambda p: float(p["attributes"]["customerPrice"]))
    for p in pts:
        if float(p["attributes"]["customerPrice"]) >= target:
            return p
    return pts[-1]


def upload_review_shot(kind, rel_name, owner_id):
    data = open(shot, "rb").read()
    path = {"iap": "/v1/inAppPurchaseAppStoreReviewScreenshots", "sub": "/v1/subscriptionAppStoreReviewScreenshots"}[kind]
    rtype = {"iap": "inAppPurchases", "sub": "subscriptions"}[kind]
    r = call("POST", path, {"data": {"type": path.split("/")[-1], "attributes": {"fileName": "review.png", "fileSize": len(data)},
                                     "relationships": {rel_name: rel(rtype, owner_id)}}})["data"]
    for op in r["attributes"]["uploadOperations"]:
        part = data[op["offset"]:op["offset"] + op["length"]]
        req = urllib.request.Request(op["url"], method=op["method"], data=part, headers={h["name"]: h["value"] for h in op["requestHeaders"]})
        urllib.request.urlopen(req).read()
    call("PATCH", f"{path}/{r['id']}", {"data": {"type": path.split("/")[-1], "id": r["id"],
                                                  "attributes": {"uploaded": True, "sourceFileChecksum": hashlib.md5(data).hexdigest()}}})


def ensure_consumable(pid, name, desc, krw, existing):
    iap = existing.get(pid)
    if not iap:
        iap = call("POST", "/v2/inAppPurchases", {"data": {"type": "inAppPurchases", "attributes": {
            "name": name, "productId": pid, "inAppPurchaseType": "CONSUMABLE", "reviewNote": REVIEW_NOTE},
            "relationships": {"app": rel("apps", APP)}}})["data"]
        print("상품 만듦:", pid)
    iid = iap["id"]
    locs = call("GET", f"/v2/inAppPurchases/{iid}/inAppPurchaseLocalizations")["data"]
    if not any(l["attributes"]["locale"] == "ko" for l in locs):
        call("POST", "/v1/inAppPurchaseLocalizations", {"data": {"type": "inAppPurchaseLocalizations",
             "attributes": {"locale": "ko", "name": name, "description": desc[:55]}, "relationships": {"inAppPurchaseV2": rel("inAppPurchases", iid)}}})
    try:
        call("POST", "/v1/inAppPurchaseAvailabilities", {"data": {"type": "inAppPurchaseAvailabilities", "attributes": {"availableInNewTerritories": False},
             "relationships": {"inAppPurchase": rel("inAppPurchases", iid), "availableTerritories": {"data": [{"type": "territories", "id": "KOR"}]}}}})
    except ApiError as e:
        if e.code != 409:
            raise
    pts = all_pages(f"/v2/inAppPurchases/{iid}/pricePoints?filter[territory]=KOR&limit=200")
    pp = nearest(pts, krw)
    try:
        call("POST", "/v1/inAppPurchasePriceSchedules", {"data": {"type": "inAppPurchasePriceSchedules",
             "relationships": {"inAppPurchase": rel("inAppPurchases", iid), "baseTerritory": rel("territories", "KOR"),
                               "manualPrices": {"data": [{"type": "inAppPurchasePrices", "id": "${p0}"}]}}},
             "included": [{"type": "inAppPurchasePrices", "id": "${p0}", "attributes": {"startDate": None},
                           "relationships": {"inAppPurchasePricePoint": rel("inAppPurchasePricePoints", pp["id"])}}]})
    except ApiError as e:
        if e.code != 409:
            raise
    print(f"  {pid}: ₩{pp['attributes']['customerPrice']}")
    try:
        call("GET", f"/v2/inAppPurchases/{iid}/appStoreReviewScreenshot")["data"] or upload_review_shot("iap", "inAppPurchaseV2", iid)
    except ApiError:
        upload_review_shot("iap", "inAppPurchaseV2", iid)


def ensure_subscription():
    groups = call("GET", f"/v1/apps/{APP}/subscriptionGroups")["data"]
    g = next((x for x in groups if x["attributes"]["referenceName"] == "VIP"), None)
    if not g:
        g = call("POST", "/v1/subscriptionGroups", {"data": {"type": "subscriptionGroups", "attributes": {"referenceName": "VIP"},
                 "relationships": {"app": rel("apps", APP)}}})["data"]
        call("POST", "/v1/subscriptionGroupLocalizations", {"data": {"type": "subscriptionGroupLocalizations",
             "attributes": {"locale": "ko", "name": "이음톡 VIP"}, "relationships": {"subscriptionGroup": rel("subscriptionGroups", g["id"])}}})
        print("구독 그룹 만듦: VIP")
    pid, name, desc, krw = SUB
    subs = call("GET", f"/v1/subscriptionGroups/{g['id']}/subscriptions")["data"]
    s = next((x for x in subs if x["attributes"]["productId"] == pid), None)
    if not s:
        s = call("POST", "/v1/subscriptions", {"data": {"type": "subscriptions", "attributes": {
            "name": name, "productId": pid, "subscriptionPeriod": "ONE_MONTH", "groupLevel": 1, "familySharable": False, "reviewNote": REVIEW_NOTE},
            "relationships": {"group": rel("subscriptionGroups", g["id"])}}})["data"]
        print("구독 상품 만듦:", pid)
    sid = s["id"]
    locs = call("GET", f"/v1/subscriptions/{sid}/subscriptionLocalizations")["data"]
    if not any(l["attributes"]["locale"] == "ko" for l in locs):
        call("POST", "/v1/subscriptionLocalizations", {"data": {"type": "subscriptionLocalizations",
             "attributes": {"locale": "ko", "name": name, "description": desc[:55]}, "relationships": {"subscription": rel("subscriptions", sid)}}})
    try:
        call("POST", "/v1/subscriptionAvailabilities", {"data": {"type": "subscriptionAvailabilities", "attributes": {"availableInNewTerritories": False},
             "relationships": {"subscription": rel("subscriptions", sid), "availableTerritories": {"data": [{"type": "territories", "id": "KOR"}]}}}})
    except ApiError as e:
        if e.code != 409:
            raise
    pts = all_pages(f"/v1/subscriptions/{sid}/pricePoints?filter[territory]=KOR&limit=200")
    pp = nearest(pts, krw)
    try:
        call("POST", "/v1/subscriptionPrices", {"data": {"type": "subscriptionPrices", "attributes": {"startDate": None, "preserveCurrentPrice": False},
             "relationships": {"subscription": rel("subscriptions", sid), "subscriptionPricePoint": rel("subscriptionPricePoints", pp["id"]),
                               "territory": rel("territories", "KOR")}}})
    except ApiError as e:
        if e.code != 409:
            raise
    print(f"  {pid}: ₩{pp['attributes']['customerPrice']}/월")
    try:
        call("GET", f"/v1/subscriptions/{sid}/appStoreReviewScreenshot")["data"] or upload_review_shot("sub", "subscription", sid)
    except ApiError:
        upload_review_shot("sub", "subscription", sid)


try:
    existing = {x["attributes"]["productId"]: x for x in all_pages(f"/v1/apps/{APP}/inAppPurchasesV2?limit=200")}
    for c in CONSUMABLES:
        ensure_consumable(*c, existing)
    ensure_subscription()
    print("앱 내 구입 상품 준비 완료")
except ApiError as e:
    print(f"::warning::앱 내 구입 상품을 만들지 못했습니다(유료 앱 계약이 활성화되지 않았을 수 있음): {e}")
