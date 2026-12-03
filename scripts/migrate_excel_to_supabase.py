"""
Moda Suite Hotel & Arka Bahçe — Akıllı Excel -> Supabase Veri Aktarım Aracı
- Aylık doluluk matrislerindeki renk + metin bloklarını [check_in, check_out) olarak birleştirir.
- Kanal (Airbnb, Expedia, Booking, Direct), telefon, kişi sayısı, tutar ve ödeme notunu ayrıştırır.
- KASA-GELİR-GİDER sayfasını finance_ledger tablosuna aktarır.
- --dry-run ile önce önizleme verir, --push ile Supabase REST API'ye gönderir.
"""

import argparse
import calendar
import datetime as dt
import json
import os
import re
import urllib.error
import urllib.request
import uuid
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
XLSX_PATH = ROOT / "modasuitkadiköy-data.xlsx"
ENV_PATH = ROOT / ".env.local"

MONTH_MAP = {
    "OCAK": 1,
    "ŞUBAT": 2,
    "SUBAT": 2,
    "MART": 3,
    "NİSAN": 4,
    "NISAN": 4,
    "MAYIS": 5,
    "HAZİRAN": 6,
    "HAZIRAN": 6,
    "TEMMUZ": 7,
    "AĞUSTOS": 8,
    "AGUSTOS": 8,
    "EYLÜL": 9,
    "EYLUL": 9,
    "EKİM": 10,
    "EKIM": 10,
    "KASIM": 11,
    "ARALIK": 12,
}

EMPTY_RGBS = {"", "FFFFFFFF", "00000000"}


def load_env(path: Path) -> dict[str, str]:
    env = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    return env


def col_to_idx(col_ref: str) -> int:
    letters = "".join(ch for ch in col_ref if ch.isalpha())
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch.upper()) - ord("A") + 1)
    return idx


def parse_sheet_month_year(name: str) -> tuple[int, int] | None:
    clean = " ".join(name.upper().strip().split())
    m = re.match(r"^([A-ZÇĞİÖŞÜ]+)\s*(\d{4})?$", clean)
    if not m:
        return None
    mon_name, yr_str = m.group(1), m.group(2)
    if mon_name not in MONTH_MAP:
        return None
    month = MONTH_MAP[mon_name]
    if yr_str:
        return int(yr_str), month
    # Yılsız sekmeler (OCAK..ARALIK) 2024 yılına aittir
    return 2024, month


def detect_channel(text: str) -> str:
    low = text.lower().replace("ı", "i")
    if "airbnb" in low or "air bnb" in low:
        return "airbnb"
    if "expedia" in low:
        return "expedia"
    if "booking" in low:
        return "booking"
    if "hotels" in low:
        return "hotels_com"
    if "whatsapp" in low or "wp" in low:
        return "whatsapp"
    return "direct"


def detect_payment_collector(channel: str, text: str) -> tuple[str, str]:
    low = text.lower().replace("ı", "i")
    if channel == "airbnb":
        return "ota_collected", "airbnb_payout"
    if channel == "expedia":
        return "ota_collected", "expedia_payout"
    if channel == "booking":
        return "ota_collected", "booking_payout"
    if "iban" in low or "havale" in low or "eft" in low:
        return "paid" if ("alindi" in low or "odendi" in low) else "partial", "hotel_iban"
    if "pos" in low or "kart" in low or "kredi" in low:
        return "paid" if ("alindi" in low or "odendi" in low) else "partial", "hotel_pos"
    if "nakit" in low:
        return "paid" if ("alindi" in low or "odendi" in low) else "partial", "hotel_cash"
    return "unpaid", "unpaid"


def parse_guest_metadata(raw_text: str) -> dict:
    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    first_line = lines[0] if lines else raw_text.strip()
    phone_m = re.search(r"(\+?90\s*)?0?5\d{2}[\s\-]?\d{3}[\s\-]?\d{2}[\s\-]?\d{2}", raw_text)
    phone = re.sub(r"\s+", " ", phone_m.group(0)).strip() if phone_m else None

    guest_count = 1
    gc_m = re.search(r"(\d+)\s*(kişi|kisi|yetişkin|yetiskin|pax|kişilik|kisilik)", raw_text.lower())
    if gc_m:
        guest_count = max(1, min(10, int(gc_m.group(1))))

    amount = 0.0
    amt_m = re.search(r"(\d{1,3}(?:[.,]\d{3})+|\d{4,6})\s*(tl|₺|try)?", raw_text.lower())
    if amt_m and not (phone and amt_m.group(1) in re.sub(r"\D", "", phone)):
        raw_num = amt_m.group(1).replace(".", "").replace(",", "")
        try:
            val = float(raw_num)
            if 500 <= val <= 500000:
                amount = val
        except ValueError:
            pass

    # İsim temizleme (kanal / tarih eklerini ayıkla)
    clean_name = re.sub(r"(?i)\b(air\s*bnb|expedia|booking|hotels\.com|grup|kişilik|kisilik)\b.*", "", first_line).strip(" -·•|")
    if not clean_name:
        clean_name = first_line[:80]
    parts = clean_name.split()
    first_name = parts[0] if parts else clean_name
    last_name = " ".join(parts[1:]) if len(parts) > 1 else None

    channel = detect_channel(raw_text)
    pay_status, pay_collector = detect_payment_collector(channel, raw_text)

    currency = "TRY"
    low_cur = raw_text.lower()
    if "eur" in low_cur or "euro" in low_cur or "evro" in low_cur or "€" in low_cur:
        currency = "EUR"
    elif "usd" in low_cur or "dolar" in low_cur or "$" in low_cur:
        currency = "USD"

    return {
        "full_name": clean_name[:120],
        "first_name": first_name[:60],
        "last_name": last_name[:60] if last_name else None,
        "phone": phone,
        "guest_count": guest_count,
        "channel": channel,
        "payment_status": pay_status,
        "payment_collector": pay_collector,
        "guest_paid_total": amount,
        "currency": currency,
    }


def excel_serial_to_date(val: str) -> dt.date | None:
    s = val.strip()
    m_dmy = re.match(r"^(\d{1,2})\.(\d{1,2})\.(\d{4})$", s)
    if m_dmy:
        try:
            return dt.date(int(m_dmy.group(3)), int(m_dmy.group(2)), int(m_dmy.group(1)))
        except ValueError:
            return None
    try:
        serial = float(s)
        if 40000 <= serial <= 55000:
            return dt.date(1899, 12, 30) + dt.timedelta(days=int(serial))
    except ValueError:
        pass
    return None


def parse_workbook(xlsx_path: Path) -> tuple[list[dict], list[dict]]:
    with zipfile.ZipFile(xlsx_path) as z:
        sst = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root:
                sst.append("".join(t.text or "" for t in si.iter() if t.tag.endswith("t")))

        styles = ET.fromstring(z.read("xl/styles.xml"))
        fills = []
        for f in styles.iter():
            if f.tag.endswith("fill"):
                pt = f.find(".//{*}patternFill")
                fg = pt.find("{*}fgColor") if pt is not None else None
                rgb = fg.attrib.get("rgb", "") if fg is not None else ""
                theme = fg.attrib.get("theme", "") if fg is not None else ""
                fills.append(rgb or (f"theme:{theme}" if theme else ""))

        cell_xfs = styles.find("{*}cellXfs")
        style_fill = {}
        for idx, xf in enumerate(cell_xfs):
            fid = int(xf.attrib.get("fillId", 0))
            style_fill[idx] = fills[fid] if fid < len(fills) else ""

        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rmap = {r.attrib["Id"]: r.attrib["Target"] for r in rels}

        reservations = []
        ledger_entries = []

        for s in wb.iter():
            if not s.tag.endswith("sheet"):
                continue
            sheet_name = s.attrib.get("name", "")
            rid = [v for k, v in s.attrib.items() if k.endswith("id")][0]
            target = "xl/" + rmap[rid].lstrip("/")
            sh = ET.fromstring(z.read(target))

            ym = parse_sheet_month_year(sheet_name)
            if ym:
                year, month = ym
                max_day = calendar.monthrange(year, month)[1]
                # Satır 1'den sütun -> gün haritası çıkar
                col_day: dict[int, int] = {}
                rows_data: dict[int, dict[int, tuple[str, str]]] = {}

                for r in sh.iter():
                    if not r.tag.endswith("row"):
                        continue
                    r_idx = int(r.attrib.get("r", 0))
                    for c in r:
                        ref = c.attrib.get("r", "")
                        c_idx = col_to_idx(ref)
                        st = int(c.attrib.get("s", 0))
                        tp = c.attrib.get("t", "")
                        val = ""
                        for ch in c:
                            if ch.tag.endswith("v") and ch.text:
                                val = sst[int(ch.text)] if tp == "s" else ch.text
                        if r_idx == 1 and val:
                            parsed_day = None
                            dt_val = excel_serial_to_date(val)
                            if dt_val and 1 <= dt_val.day <= max_day:
                                parsed_day = dt_val.day
                            else:
                                try:
                                    d = int(float(val))
                                    if 1 <= d <= max_day:
                                        parsed_day = d
                                except ValueError:
                                    pass
                            if parsed_day:
                                col_day[c_idx] = parsed_day
                        elif 2 <= r_idx <= 11:
                            rows_data.setdefault(r_idx, {})[c_idx] = (val.strip(), style_fill.get(st, ""))

                for r_idx in range(2, 12):
                    row_cells = rows_data.get(r_idx, {})
                    room_val = row_cells.get(1, ("", ""))[0]
                    try:
                        room_num = str(int(float(room_val))) if room_val else str(r_idx - 1)
                    except ValueError:
                        room_num = str(r_idx - 1)

                    # Gün sütunlarını sırayla tara ve renk + isim bloklarını birleştir
                    day_cols = sorted(col_day.items(), key=lambda x: x[1])
                    current_span = None

                    for c_idx, day in day_cols:
                        txt, color = row_cells.get(c_idx, ("", ""))
                        is_colored = bool(color and color not in EMPTY_RGBS and not color.startswith("theme:0"))
                        has_text = bool(txt)

                        if not is_colored and not has_text:
                            if current_span:
                                reservations.append(current_span)
                                current_span = None
                            continue

                        # Yeni rezervasyon bloğu başlat: metin varsa (veya renk değiştiyse)
                        if has_text or (current_span and color != current_span["excel_color"]):
                            if current_span:
                                reservations.append(current_span)
                            start_date = dt.date(year, month, day)
                            current_span = {
                                "sheet": sheet_name,
                                "room_number": room_num,
                                "check_in": start_date,
                                "check_out": start_date + dt.timedelta(days=1),
                                "excel_color": color,
                                "raw_text": txt or f"Oda {room_num} Blokaj",
                            }
                        elif current_span and color == current_span["excel_color"]:
                            # Aynı renkle devam eden isimsiz gün -> konaklamayı uzat
                            current_span["check_out"] = dt.date(year, month, day) + dt.timedelta(days=1)

                    if current_span:
                        reservations.append(current_span)

            elif sheet_name.strip().upper() == "KASA-GELİR-GİDER":
                for r in sh.iter():
                    if not r.tag.endswith("row"):
                        continue
                    r_idx = int(r.attrib.get("r", 0))
                    if r_idx < 2:
                        continue
                    cells = {}
                    for c in r:
                        c_idx = col_to_idx(c.attrib.get("r", ""))
                        tp = c.attrib.get("t", "")
                        val = ""
                        for ch in c:
                            if ch.tag.endswith("v") and ch.text:
                                val = sst[int(ch.text)] if tp == "s" else ch.text
                        cells[c_idx] = val.strip()

                    # Gelir (F=6 tarih, G=7 tutar, H=8 ödeme tipi)
                    d_in = excel_serial_to_date(cells.get(6, ""))
                    if d_in and cells.get(7):
                        try:
                            amt = float(re.sub(r"[^\d.]", "", cells[7]))
                            if amt > 0:
                                ledger_entries.append({
                                    "entry_date": d_in.isoformat(),
                                    "entry_type": "gelir",
                                    "category": "gunluk_gelir",
                                    "amount": amt,
                                    "payment_method": cells.get(8) or "Belirtilmedi",
                                    "description": f"Excel Kasa Gelir ({sheet_name} satır {r_idx})",
                                    "external_uid": f"kasa-in-{r_idx}-{d_in.isoformat()}-{amt}",
                                })
                        except ValueError:
                            pass

                    # Gider (J=10 tarih, K=11 tutar, L=12 detay)
                    d_out = excel_serial_to_date(cells.get(10, ""))
                    if d_out and cells.get(11):
                        try:
                            amt = float(re.sub(r"[^\d.]", "", cells[11]))
                            if amt > 0:
                                ledger_entries.append({
                                    "entry_date": d_out.isoformat(),
                                    "entry_type": "gider",
                                    "category": cells.get(12) or "Genel Gider",
                                    "amount": amt,
                                    "payment_method": "Nakit/Banka",
                                    "description": cells.get(12) or f"Excel Gider ({r_idx})",
                                    "external_uid": f"kasa-out-{r_idx}-{d_out.isoformat()}-{amt}",
                                })
                        except ValueError:
                            pass

                    # Avans-Maaş (N=14 tarih, O=15 tutar, P=16 detay)
                    d_sal = excel_serial_to_date(cells.get(14, ""))
                    if d_sal and cells.get(15):
                        try:
                            amt = float(re.sub(r"[^\d.]", "", cells[15]))
                            if amt > 0:
                                ledger_entries.append({
                                    "entry_date": d_sal.isoformat(),
                                    "entry_type": "avans_maas",
                                    "category": "personel",
                                    "amount": amt,
                                    "payment_method": "Avans/Maaş",
                                    "description": cells.get(16) or f"Personel Ödemesi ({r_idx})",
                                    "external_uid": f"kasa-sal-{r_idx}-{d_sal.isoformat()}-{amt}",
                                })
                        except ValueError:
                            pass

    # Ay sonundan ertesi aya taşan aynı isimli konaklamaları birleştir & benzersiz external_uid üret
    reservations.sort(key=lambda x: (int(x["room_number"]) if x["room_number"].isdigit() else 99, x["check_in"]))
    merged = []
    for res in reservations:
        meta = parse_guest_metadata(res["raw_text"])
        res.update(meta)
        if (
            merged
            and merged[-1]["room_number"] == res["room_number"]
            and merged[-1]["check_out"] == res["check_in"]
            and merged[-1]["full_name"].lower() == res["full_name"].lower()
            and res["full_name"] != f"Oda {res['room_number']} Blokaj"
        ):
            merged[-1]["check_out"] = res["check_out"]
            merged[-1]["guest_paid_total"] = max(merged[-1]["guest_paid_total"], res["guest_paid_total"])
        else:
            merged.append(res)

    for res in merged:
        res["external_uid"] = f"excel-{res['room_number']}-{res['check_in'].isoformat()}-{res['check_out'].isoformat()}"
        res["reservation_code"] = f"MS-{res['check_in'].strftime('%Y%m%d')}-R{res['room_number']}"

    return merged, ledger_entries


def supabase_request(url: str, secret: str, method: str = "GET", payload=None, prefer: str | None = None):
    headers = {
        "apikey": secret,
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req) as resp:
        body = resp.read().decode("utf-8")
        return json.loads(body) if body else None


def push_to_supabase(reservations: list[dict], ledger_entries: list[dict], env: dict[str, str]):
    base_url = env["VITE_SUPABASE_URL"].rstrip("/")
    secret = env["SUPABASE_SECRET_KEY"]

    rooms = supabase_request(f"{base_url}/rest/v1/rooms?select=id,room_number", secret)
    room_map = {r["room_number"]: r["id"] for r in rooms}

    existing_uids = {}
    offset = 0
    while True:
        chunk = supabase_request(f"{base_url}/rest/v1/reservations?select=id,external_uid&limit=1000&offset={offset}", secret) or []
        for r in chunk:
            if r.get("external_uid"):
                existing_uids[r["external_uid"]] = r["id"]
        if len(chunk) < 1000:
            break
        offset += 1000

    guest_res_ids = set()
    offset = 0
    while True:
        chunk = supabase_request(f"{base_url}/rest/v1/reservation_guests?select=reservation_id&limit=1000&offset={offset}", secret) or []
        for g in chunk:
            guest_res_ids.add(g["reservation_id"])
        if len(chunk) < 1000:
            break
        offset += 1000

    def push_one(res: dict) -> str:
        room_id = room_map.get(res["room_number"])
        if not room_id:
            return "skip"
        if res["external_uid"] in existing_uids:
            return "exists"
        is_block = res["full_name"].startswith("Oda ") and "Blokaj" in res["full_name"]
        row = {
            "reservation_code": res["reservation_code"],
            "room_id": room_id,
            "check_in": res["check_in"].isoformat(),
            "check_out": res["check_out"].isoformat(),
            "channel": res["channel"],
            "status": "blocked" if is_block else ("checked_out" if res["check_out"] < dt.date.today() else "confirmed"),
            "guest_count": res["guest_count"],
            "guest_paid_total": res["guest_paid_total"],
            "net_payout_to_hotel": res["guest_paid_total"],
            "payment_status": res["payment_status"],
            "payment_collector": res["payment_collector"],
            "currency": res.get("currency", "TRY"),
            "raw_excel_text": res["raw_text"],
            "excel_color": res["excel_color"],
            "external_uid": res["external_uid"],
        }
        try:
            created = supabase_request(
                f"{base_url}/rest/v1/reservations?on_conflict=external_uid",
                secret,
                method="POST",
                payload=row,
                prefer="resolution=merge-duplicates,return=representation",
            )
            if created:
                res_id = created[0]["id"]
                if res_id not in guest_res_ids:
                    supabase_request(
                        f"{base_url}/rest/v1/reservation_guests",
                        secret,
                        method="POST",
                        payload={
                            "reservation_id": res_id,
                            "is_primary_guest": True,
                            "first_name": res["first_name"],
                            "last_name": res["last_name"],
                            "full_name": res["full_name"],
                            "phone": res["phone"],
                        },
                        prefer="return=minimal",
                    )
                return "ok"
        except urllib.error.HTTPError:
            return "overlap"
        return "skip"

    inserted_res = 0
    skipped_overlap = 0
    already_exists = 0
    with ThreadPoolExecutor(max_workers=20) as pool:
        futures = [pool.submit(push_one, r) for r in reservations]
        for fut in as_completed(futures):
            st = fut.result()
            if st == "ok":
                inserted_res += 1
            elif st == "overlap":
                skipped_overlap += 1
            elif st == "exists":
                already_exists += 1

    # Kasa kayıtlarını toplu gönder
    batch_size = 200
    for i in range(0, len(ledger_entries), batch_size):
        chunk = ledger_entries[i : i + batch_size]
        supabase_request(
            f"{base_url}/rest/v1/finance_ledger?on_conflict=external_uid",
            secret,
            method="POST",
            payload=chunk,
            prefer="resolution=ignore-duplicates",
        )

    print(f"Aktarım tamamlandı -> Yeni: {inserted_res}, Zaten Var: {already_exists}, Çakışma/Atlanan: {skipped_overlap}, Kasa: {len(ledger_entries)}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="Yalnızca analiz edip özet gösterir")
    parser.add_argument("--push", action="store_true", help="Supabase REST API'ye yükler")
    args = parser.parse_args()

    reservations, ledger_entries = parse_workbook(XLSX_PATH)
    print(f"Toplam Rezervasyon Bloğu: {len(reservations)}")
    print(f"Toplam Kasa/Gelir/Gider/Avans Kaydı: {len(ledger_entries)}")
    print("\n--- Örnek Son 8 Rezervasyon ---")
    for r in reservations[-8:]:
        print(
            f"Oda {r['room_number']:>2} | {r['check_in']} -> {r['check_out']} "
            f"| {r['channel']:<8} | {r['full_name'][:28]:<28} | {r['excel_color']}"
        )

    if args.push:
        env = load_env(ENV_PATH)
        push_to_supabase(reservations, ledger_entries, env)


if __name__ == "__main__":
    main()
