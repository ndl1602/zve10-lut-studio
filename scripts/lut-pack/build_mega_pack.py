#!/usr/bin/env python3
"""
Lumina Studio — ULTIMATE MEGA COLLECTION (v3.0)
Generates:
  - 300 Lightroom Presets (.xmp, PV6 ProcessVersion 15.4, SupportsAmount=True)
    across 15 curated themes (264 creative looks + 36 stackable camera/phone/lighting fixes)
  - 264 Matching 3D LUTs (.cube) in BOTH 17x17x17 (Mobile/CapCut Fast) & 33x33x33 (Cinema Pro)
  - Clean validated ZIP archives + Full Vietnamese Installation & AI Guide
  - Compact catalog JSON for the Interactive Preview Studio
"""

import copy
import json
import shutil
import subprocess
import uuid
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
PRESETS_DIR = BASE_DIR / "Presets_XMP_300"
LUTS_17_DIR = BASE_DIR / "LUTs_CUBE_264_Fast17"
LUTS_33_DIR = BASE_DIR / "LUTs_CUBE_264_Cinema33"
ZIPS_DIR = BASE_DIR / "Download_ZIPs"
LUT_BIN = BASE_DIR / "lut_engine"

NAMESPACE_UUID = uuid.UUID("7f3c9a12-4b88-4e61-a910-5c2d8f01e3b4")
NEUTRAL_CURVE = [(0, 0), (255, 255)]
HSL_CHANNELS = ["Red", "Orange", "Yellow", "Green", "Aqua", "Blue", "Purple", "Magenta"]


def clamp(v, lo, hi):
    return lo if v < lo else (hi if v > hi else v)


def make_uuid(group: str, slug: str) -> str:
    return uuid.uuid5(NAMESPACE_UUID, f"lumina-mega-v3::{group}::{slug}").hex.upper()


def fmt_signed(val, is_float=False) -> str:
    if is_float:
        if abs(val) < 1e-6:
            return "0.00"
        return f"{val:+.2f}"
    v = int(round(val))
    return "0" if v == 0 else f"{v:+d}"


def xml_escape(text: str) -> str:
    return (
        str(text)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


# ---------------------------------------------------------------------------
# 14 Creative Themes x 88 Master Looks (each expanded into 3 curated editions)
# Total Creative: 88 * 3 = 264 Presets (.xmp) + 264 Matching 3D LUTs (.cube)
# ---------------------------------------------------------------------------
THEMES = [
    ("01", "Lumina 01 - Kodak & Analog Film", "01_Kodak_And_Analog_Film", "film"),
    ("02", "Lumina 02 - Fujifilm & Leica Film", "02_Fujifilm_And_Leica_Film", "film"),
    ("03", "Lumina 03 - Korean & Japanese Portrait", "03_Korean_And_Japanese_Portrait", "portrait"),
    ("04", "Lumina 04 - Studio & Golden Portrait", "04_Studio_And_Golden_Portrait", "portrait"),
    ("05", "Lumina 05 - Wedding & Couple", "05_Wedding_And_Couple", "portrait"),
    ("06", "Lumina 06 - Hollywood Cinema", "06_Hollywood_Cinema", "cinema"),
    ("07", "Lumina 07 - Moody & Dark Aesthetic", "07_Moody_And_Dark_Aesthetic", "cinema"),
    ("08", "Lumina 08 - Vietnam & Asia Travel", "08_Vietnam_And_Asia_Travel", "travel"),
    ("09", "Lumina 09 - World Landscape & Nature", "09_World_Landscape_And_Nature", "travel"),
    ("10", "Lumina 10 - Vintage, Retro & Y2K", "10_Vintage_Retro_And_Y2K", "film"),
    ("11", "Lumina 11 - Food, Cafe & Commercial", "11_Food_Cafe_And_Commercial", "travel"),
    ("12", "Lumina 12 - Nightlife, Bar & Concert", "12_Nightlife_Bar_And_Concert", "cinema"),
    ("13", "Lumina 13 - Interior, Car & Minimal Feed", "13_Interior_Car_And_Minimal", "travel"),
    ("14", "Lumina 14 - Black & White Fine Art", "14_Black_And_White_Fine_Art", "bw"),
]
THEME_MAP = {t[0]: t for t in THEMES}

# Helper to build compact Master Look specs cleanly
def look(
    t_id, name, slug, desc, best, pal,
    exp=0.0, con=0, hi=-40, sh=20, wh=0, bl=0,
    tex=0, clar=0, deh=0, vib=0, sat=0,
    curve=None, cr=None, cg_c=None, cb=None,
    hh=None, hs=None, hl=None, gm=None,
    sh_h=0, sh_s=0, sh_l=0, mid_h=0, mid_s=0, mid_l=0,
    hi_h=0, hi_s=0, hi_l=0, blend=68, bal=0,
    sharp=18, grain=0, g_sz=25, g_fr=48, vig=-6, gray=False
):
    return {
        "t_id": t_id, "base_name": name, "base_slug": slug,
        "desc": desc, "best_for": best, "palette": pal,
        "exposure": exp, "contrast": con, "highlights": hi, "shadows": sh,
        "whites": wh, "blacks": bl, "texture": tex, "clarity": clar,
        "dehaze": deh, "vibrance": vib, "saturation": sat,
        "curve_rgb": curve or [(0, 6), (56, 50), (128, 128), (198, 204), (255, 250)],
        "curve_r": cr or NEUTRAL_CURVE,
        "curve_g": cg_c or NEUTRAL_CURVE,
        "curve_b": cb or NEUTRAL_CURVE,
        "hsl_h": hh or {}, "hsl_s": hs or {}, "hsl_l": hl or {},
        "gray_mixer": gm or {},
        "cg_sh_h": sh_h, "cg_sh_s": sh_s, "cg_sh_l": sh_l,
        "cg_mid_h": mid_h, "cg_mid_s": mid_s, "cg_mid_l": mid_l,
        "cg_hi_h": hi_h, "cg_hi_s": hi_s, "cg_hi_l": hi_l,
        "cg_blend": blend, "cg_bal": bal,
        "sharpness": sharp, "grain_amt": grain, "grain_size": g_sz,
        "grain_freq": g_fr, "vignette": vig, "grayscale": gray,
    }


MASTER_LOOKS = [
    # === 01 KODAK & ANALOG FILM (8) ===
    look("01", "Kodak Portra 400", "Kodak_Portra_400",
         "Huyền thoại film chân dung: da kem mịn hồng hào, highlight mượt, lá xanh olive dịu & hạt film hữu cơ.",
         "Chân dung ngoài trời, du lịch, đám cưới, đời thường",
         ["#E8C7A8","#C8956E","#6F7B58","#8BA6B5","#2B2724"],
         exp=0.20, con=-8, hi=-48, sh=24, wh=-6, bl=8, vib=4, sat=-2,
         curve=[(0,6),(62,56),(128,130),(196,200),(255,248)],
         cr=[(0,0),(128,131),(255,255)], cb=[(0,4),(128,125),(255,250)],
         hh={"Red":4,"Orange":-2,"Yellow":-10,"Green":-16,"Blue":-6},
         hs={"Red":6,"Orange":-8,"Yellow":-12,"Green":-22,"Aqua":-14,"Blue":-12,"Purple":-15},
         hl={"Red":4,"Orange":12,"Yellow":6,"Green":-6,"Blue":-4},
         sh_h=44, sh_s=7, mid_h=38, mid_s=4, mid_l=2, hi_h=42, hi_s=8, blend=60, bal=10,
         sharp=10, grain=24, g_sz=26, g_fr=44, vig=-6),

    look("01", "Kodak Portra 160", "Kodak_Portra_160",
         "Phiên bản hạt siêu mịn của Portra: pastel nhẹ thanh lịch, độ bão hòa thấp tinh tế, hoàn hảo cho nắng đẹp.",
         "Chân dung studio, nắng sáng, thời trang tối giản, ảnh cưới",
         ["#F0DDD0","#D4A98E","#88997E","#9CB5C4","#383430"],
         exp=0.25, con=-12, hi=-52, sh=28, wh=-4, bl=10, vib=2, sat=-5,
         curve=[(0,8),(64,62),(128,131),(196,200),(255,250)],
         hh={"Red":4,"Yellow":-6,"Green":-10,"Blue":-4},
         hs={"Red":2,"Orange":-10,"Yellow":-18,"Green":-26,"Aqua":-16,"Blue":-16},
         hl={"Orange":14,"Yellow":8,"Aqua":8,"Blue":6},
         sh_h=48, sh_s=5, mid_h=36, mid_s=3, hi_h=40, hi_s=6, blend=66, bal=10,
         sharp=10, grain=16, g_sz=20, g_fr=36, vig=-4),

    look("01", "Kodak Portra 800", "Kodak_Portra_800",
         "Film tốc độ cao ấm rực: màu vàng-cam chiều tà sâu đậm, bóng đổ giàu hạt analog đầy cảm xúc.",
         "Hoàng hôn, chụp trong nhà đèn ấm, đường phố chiều muộn",
         ["#F0BE86","#CC7C4E","#616E4C","#567891","#241E1A"],
         exp=0.10, con=8, hi=-42, sh=22, wh=-8, bl=-2, vib=6, sat=2,
         curve=[(0,10),(56,48),(128,128),(198,204),(255,246)],
         cr=[(0,2),(128,132),(255,255)], cb=[(0,2),(128,122),(255,244)],
         hh={"Red":6,"Orange":-4,"Yellow":-14,"Green":-22,"Blue":-8},
         hs={"Red":10,"Orange":4,"Yellow":4,"Green":-20,"Blue":-10},
         hl={"Orange":10,"Green":-8,"Blue":-8},
         sh_h=38, sh_s=9, mid_h=38, mid_s=5, hi_h=44, hi_s=12, blend=64, bal=12,
         sharp=9, grain=36, g_sz=34, g_fr=50, vig=-10),

    look("01", "Kodak Gold 200", "Kodak_Gold_200",
         "Sắc nắng vàng mật ong hoài niệm: highlight ấm rực, shadow ngả nâu cổ điển đậm chất thập niên 90.",
         "Nắng chiều, phố cổ, du lịch mùa hè, ảnh kỷ niệm",
         ["#F2C97D","#D68A45","#6B7445","#5C8599","#2E241C"],
         exp=0.10, con=10, hi=-38, sh=18, wh=-10, bl=-4, vib=6, sat=2,
         curve=[(0,10),(56,48),(128,128),(198,204),(255,246)],
         cr=[(0,2),(128,132),(255,255)], cb=[(0,0),(128,120),(255,242)],
         hh={"Red":6,"Orange":-4,"Yellow":-16,"Green":-28,"Aqua":-12,"Blue":-10},
         hs={"Red":8,"Orange":6,"Yellow":10,"Green":-24,"Aqua":-18,"Blue":-16},
         hl={"Orange":8,"Yellow":6,"Green":-10,"Blue":-6},
         sh_h=34, sh_s=10, sh_l=-2, mid_h=42, mid_s=6, hi_h=45, hi_s=14, blend=68, bal=15,
         sharp=10, grain=32, g_sz=30, g_fr=54, vig=-10),

    look("01", "Kodak Ultramax 400", "Kodak_Ultramax_400",
         "Film quốc dân đời thường: màu tươi vui, trời xanh rõ, tương phản gọn cùng hạt film mộc mạc.",
         "Chụp du lịch hằng ngày, bạn bè, đường phố nhiều nắng",
         ["#F0CE8E","#D96C4A","#5B8554","#3D7BB0","#22262E"],
         exp=0.05, con=16, hi=-34, sh=16, wh=4, bl=-8, vib=6, sat=2,
         curve=[(0,8),(52,44),(128,128),(200,208),(255,248)],
         hh={"Red":4,"Yellow":-8,"Green":-14,"Blue":-8},
         hs={"Red":10,"Orange":4,"Yellow":6,"Green":-12,"Blue":8},
         hl={"Orange":6,"Blue":-10},
         sh_h=208, sh_s=7, mid_h=40, mid_s=4, hi_h=44, hi_s=10, blend=66,
         sharp=10, grain=34, g_sz=30, g_fr=56, vig=-8),

    look("01", "Kodak Ektar 100", "Kodak_Ektar_100",
         "Film hạt siêu mịn với dải màu no tròn, bầu trời xanh coban sâu thẳm và sắc đỏ rực rỡ.",
         "Du lịch nắng đẹp, biển đảo, phong cảnh, kiến trúc nhiều màu",
         ["#F2B86B","#D1493B","#4B7D54","#275E99","#1B222B"],
         exp=0.05, con=18, hi=-44, sh=16, wh=6, bl=-10, vib=8, sat=4,
         curve=[(0,2),(48,36),(128,128),(206,214),(255,254)],
         hh={"Red":-4,"Orange":-4,"Yellow":-8,"Green":-12,"Aqua":-10,"Blue":-6},
         hs={"Red":14,"Orange":6,"Yellow":4,"Green":-8,"Aqua":8,"Blue":12},
         hl={"Red":-4,"Orange":6,"Green":-6,"Blue":-14},
         sh_h=218, sh_s=8, mid_h=36, mid_s=3, hi_h=42, hi_s=9, blend=75, bal=5,
         sharp=10, grain=12, g_sz=18, g_fr=35, vig=-8),

    look("01", "Kodak ColorPlus 200", "Kodak_ColorPlus_200",
         "Chất màu vàng hoài cổ mộc mạc của máy film P&S: shadow ấm nhẹ, màu đỏ cam vintage dịu mắt.",
         "Phố cũ, cà phê vỉa hè, ảnh đời thường mang chất hoài niệm",
         ["#EDD09F","#C97A4B","#757A4B","#6D8794","#2B241E"],
         exp=0.05, con=6, hi=-38, sh=20, wh=-14, bl=2, vib=2, sat=-4,
         curve=[(0,12),(58,52),(128,128),(196,198),(255,242)],
         cb=[(0,0),(128,122),(255,240)],
         hh={"Yellow":-18,"Green":-30,"Blue":-12},
         hs={"Red":6,"Yellow":6,"Green":-28,"Blue":-22},
         hl={"Orange":8,"Green":-10},
         sh_h=38, sh_s=11, mid_h=46, mid_s=5, hi_h=48, hi_s=12, blend=72,
         sharp=9, grain=30, g_sz=28, g_fr=54, vig=-10),

    look("01", "CineStill 800T", "CineStill_800T",
         "Film điện ảnh chụp đêm tungsten: bóng xanh ngọc lạnh, đèn neon đỏ-cam rực và quầng sáng mềm.",
         "Chụp đêm thành phố, biển hiệu neon, quán ăn đêm, trời mưa",
         ["#F2A365","#D94336","#2B7A8C","#1B4259","#0E1A24"],
         exp=0.05, con=14, hi=-52, sh=28, wh=-10, bl=-8, clar=-6, vib=6, sat=0,
         curve=[(0,14),(56,48),(128,128),(196,202),(255,245)],
         cr=[(0,0),(128,128),(200,208),(255,255)], cb=[(0,14),(64,70),(128,132),(255,250)],
         hh={"Red":-6,"Orange":-6,"Yellow":-14,"Green":18,"Aqua":-8,"Blue":-12},
         hs={"Red":14,"Orange":8,"Yellow":-10,"Green":-18,"Aqua":10,"Blue":8},
         hl={"Red":4,"Orange":6,"Blue":-8},
         sh_h=206, sh_s=20, sh_l=-2, mid_h=198, mid_s=6, hi_h=28, hi_s=10, blend=76, bal=-10,
         sharp=8, grain=36, g_sz=34, g_fr=56, vig=-14),

    # === 02 FUJIFILM & LEICA FILM (7) ===
    look("02", "Fujifilm Classic Chrome", "Fuji_Classic_Chrome",
         "Màu phóng sự trứ danh của Fujifilm: xanh dương trầm, xanh lá dịu, vùng tối sâu có chiều sâu báo chí.",
         "Đường phố, đời thường, du lịch thành thị, kiến trúc",
         ["#D8CFC2","#B87A5C","#4F645B","#4B6A7A","#1C2124"],
         exp=-0.05, con=16, hi=-36, sh=14, wh=-8, bl=-10, vib=-4, sat=-8,
         curve=[(0,12),(52,42),(128,126),(198,204),(255,246)],
         cb=[(0,6),(128,127),(255,250)],
         hh={"Red":-4,"Orange":-4,"Yellow":-12,"Green":-22,"Aqua":-14,"Blue":-16},
         hs={"Red":-6,"Orange":-8,"Yellow":-18,"Green":-30,"Aqua":-22,"Blue":-24,"Purple":-25},
         hl={"Red":-4,"Orange":6,"Green":-12,"Aqua":-8,"Blue":-14},
         sh_h=196, sh_s=10, sh_l=-3, mid_h=38, mid_s=4, hi_h=44, hi_s=7, blend=72, bal=-5,
         sharp=10, grain=18, g_sz=22, g_fr=42, vig=-8),

    look("02", "Fujifilm Classic Negative", "Fuji_Classic_Negative",
         "Chất màu Nhật Bản đặc trưng: đỏ trầm sâu, bóng đổ ngả xanh lục-cyan nhẹ, tương phản sắc sảo.",
         "Đường phố Nhật/Việt, quán cà phê, xe cộ, kiến trúc cũ",
         ["#E6D2BC","#B84E3E","#3B6B5E","#5A7D8C","#182422"],
         exp=-0.05, con=20, hi=-42, sh=16, wh=-6, bl=-12, vib=0, sat=-6,
         curve=[(0,10),(48,38),(128,126),(196,206),(255,248)],
         cr=[(0,0),(64,58),(128,128),(192,200),(255,255)], cg_c=[(0,4),(128,130),(255,253)],
         hh={"Red":-8,"Orange":-8,"Yellow":-14,"Green":14,"Aqua":-12,"Blue":-14},
         hs={"Red":10,"Orange":-6,"Yellow":-20,"Green":-28,"Aqua":-18,"Blue":-20},
         hl={"Red":-8,"Orange":8,"Yellow":-4,"Green":-14,"Blue":-12},
         sh_h=172, sh_s=13, sh_l=-2, mid_h=34, mid_s=4, hi_h=38, hi_s=10, blend=74,
         sharp=10, grain=24, g_sz=25, g_fr=48, vig=-10),

    look("02", "Fujifilm Pro 400H", "Fuji_Pro_400H",
         "Huyền thoại film cưới pastel xanh mint: sáng thoáng, da trắng hồng nhẹ và lá cây xanh ngọc thanh tao.",
         "Chân dung ngoài trời, ảnh cưới, nắng sớm, vườn hoa",
         ["#F0F5F2","#E5C2B2","#7FA898","#94BFD1","#3A4540"],
         exp=0.30, con=-14, hi=-50, sh=32, wh=4, bl=8, vib=2, sat=-4,
         curve=[(0,10),(64,66),(128,132),(196,200),(255,250)],
         cg_c=[(0,4),(128,130),(255,255)], cb=[(0,6),(128,130),(255,254)],
         hh={"Red":4,"Yellow":4,"Green":22,"Aqua":-8,"Blue":-10},
         hs={"Red":-6,"Orange":-10,"Yellow":-20,"Green":-22,"Aqua":-10,"Blue":-16},
         hl={"Orange":14,"Yellow":10,"Green":6,"Aqua":14,"Blue":12},
         sh_h=186, sh_s=7, sh_l=2, mid_h=190, mid_s=2, hi_h=44, hi_s=5, blend=74,
         sharp=10, grain=18, g_sz=22, g_fr=40, vig=-2),

    look("02", "Fujifilm Superia 400", "Fuji_Superia_400",
         "Cuộn film đường phố cổ điển: bóng xanh lục nhẹ, đỏ-cam nổi bật, đậm chất ảnh du lịch châu Á.",
         "Đường phố, chợ đêm, du lịch bụi, chụp đời thường",
         ["#E5DFC8","#CC5B49","#497A64","#487899","#1B2621"],
         exp=0.00, con=14, hi=-38, sh=18, wh=-6, bl=-6, vib=4, sat=-2,
         curve=[(0,10),(54,46),(128,128),(198,204),(255,248)],
         cg_c=[(0,6),(128,130),(255,252)],
         hh={"Red":-6,"Yellow":-10,"Green":16,"Aqua":-12,"Blue":-8},
         hs={"Red":10,"Orange":2,"Yellow":-10,"Green":-12,"Blue":-8},
         hl={"Orange":6,"Green":-10,"Blue":-8},
         sh_h=158, sh_s=12, mid_h=160, mid_s=3, hi_h=42, hi_s=8, blend=68,
         sharp=9, grain=32, g_sz=30, g_fr=56, vig=-10),

    look("02", "Fujifilm Velvia 50", "Fuji_Velvia_50",
         "Film dương bản phong cảnh huyền thoại: màu xanh lục bảo & trời xanh sâu, tương phản rực rỡ siêu mịn.",
         "Phong cảnh thiên nhiên, thác nước, núi rừng, bình minh",
         ["#F5BC6E","#C94A3E","#2F7D4E","#21589E","#141E26"],
         exp=0.00, con=22, hi=-46, sh=18, wh=8, bl=-12, vib=10, sat=4,
         curve=[(0,0),(46,34),(128,128),(208,216),(255,255)],
         hh={"Red":-4,"Yellow":-8,"Green":6,"Aqua":-6,"Blue":-4},
         hs={"Red":12,"Orange":8,"Yellow":6,"Green":8,"Aqua":10,"Blue":14,"Magenta":8},
         hl={"Green":-10,"Blue":-18,"Red":-4},
         sh_h=224, sh_s=7, hi_h=40, hi_s=8, blend=75,
         sharp=10, grain=8, g_sz=16, g_fr=32, vig=-8),

    look("02", "Fujifilm Nostalgic Neg", "Fuji_Nostalgic_Neg",
         "Film mô phỏng màu ảnh nghệ thuật Mỹ thập niên 70: vùng sáng hổ phách dịu, bóng đổ trầm giàu chi tiết.",
         "Chân dung ngoại cảnh, đường phố nắng chiều, kiến trúc cổ",
         ["#EED4AE","#C97E4C","#6E7554","#5E7C8C","#261E19"],
         exp=0.05, con=8, hi=-44, sh=24, wh=-10, bl=-4, vib=2, sat=-4,
         curve=[(0,10),(56,50),(128,128),(196,202),(255,246)],
         cr=[(0,2),(128,130),(255,254)], cb=[(0,4),(128,122),(255,244)],
         hh={"Red":6,"Orange":-4,"Yellow":-16,"Green":-22,"Blue":-12},
         hs={"Red":8,"Orange":4,"Yellow":-12,"Green":-28,"Blue":-20},
         hl={"Orange":10,"Green":-10,"Blue":-8},
         sh_h=34, sh_s=9, mid_h=38, mid_s=5, hi_h=42, hi_s=13, blend=70, bal=10,
         sharp=10, grain=20, g_sz=24, g_fr=44, vig=-8),

    look("02", "Leica Natural Chrome", "Leica_Natural_Chrome",
         "Chất màu máy ảnh Leica đậm khối 3D: tương phản tinh tế, sắc đỏ đặc trưng, chuyển vùng sáng-tối mượt như lụa.",
         "Đường phố, phóng sự, chân dung đời thường, kiến trúc",
         ["#E6E0D6","#B84E42","#4D6357","#3E5E7A","#16181C"],
         exp=-0.05, con=20, hi=-38, sh=16, wh=6, bl=-12, tex=6, vib=0, sat=-6,
         curve=[(0,4),(48,38),(128,127),(202,210),(255,252)],
         hh={"Red":-4,"Orange":-2,"Yellow":-10,"Green":-16,"Blue":-8},
         hs={"Red":10,"Orange":-6,"Yellow":-18,"Green":-26,"Aqua":-18,"Blue":-14},
         hl={"Red":-6,"Orange":6,"Green":-10,"Blue":-12},
         sh_h=214, sh_s=8, sh_l=-2, mid_h=34, mid_s=3, hi_h=40, hi_s=6, blend=74,
         sharp=24, grain=0, vig=-12),

    # === 03 KOREAN & JAPANESE PORTRAIT (7) ===
    look("03", "Seoul Clean Airy", "Seoul_Clean_Airy",
         "Tone Hàn Quốc trong trẻo: da sáng hồng mịn không ám vàng, bóng đổ sáng thoáng, lá xanh mint pastel.",
         "Chân dung nữ, lookbook thời trang, ảnh đôi, chụp ngoài trời",
         ["#F7E6DA","#E6B8A2","#8FB8A8","#A3C4DC","#4A4E54"],
         exp=0.35, con=-14, hi=-46, sh=34, wh=8, bl=8, tex=-4, clar=-8, deh=-4, vib=4, sat=-4,
         curve=[(0,8),(64,68),(128,134),(196,202),(255,252)],
         cb=[(0,6),(128,130),(255,255)],
         hh={"Red":6,"Orange":-2,"Yellow":8,"Green":18,"Aqua":-6,"Blue":-8},
         hs={"Red":-8,"Orange":-12,"Yellow":-24,"Green":-28,"Aqua":-14,"Blue":-16,"Purple":-18},
         hl={"Red":8,"Orange":16,"Yellow":12,"Green":6,"Aqua":14,"Blue":10},
         sh_h=210, sh_s=5, sh_l=4, mid_h=30, mid_s=3, mid_l=2, hi_h=38, hi_s=4, hi_l=2, blend=72, bal=10,
         sharp=18, grain=0, vig=0),

    look("03", "Jeju Pastel Breeze", "Jeju_Pastel_Breeze",
         "Sắc xanh gió biển đảo Jeju: trời trong nhẹ, cỏ xanh bạc hà dịu, da sáng trong veo như phim Hàn.",
         "Biển sáng, đồng cỏ, ngoại cảnh gió nắng, du lịch đôi",
         ["#EFF6F7","#EBC8B5","#8AC2B0","#8ECAE6","#3F525C"],
         exp=0.30, con=-16, hi=-50, sh=36, wh=6, bl=10, clar=-6, deh=-4, vib=6, sat=-2,
         curve=[(0,10),(64,66),(128,133),(196,202),(255,252)],
         hh={"Yellow":6,"Green":20,"Aqua":-8,"Blue":-14},
         hs={"Red":-6,"Orange":-10,"Yellow":-18,"Green":-20,"Aqua":6,"Blue":-10},
         hl={"Orange":14,"Yellow":10,"Green":8,"Aqua":18,"Blue":16},
         sh_h=196, sh_s=6, sh_l=3, hi_h=46, hi_s=5, blend=74,
         sharp=18, grain=0, vig=0),

    look("03", "Tokyo Soft Daylight", "Tokyo_Soft_Daylight",
         "Phong cách nhiếp ảnh Nhật Bản (Hamada): bầu trời xanh cyan sữa, ánh sáng mềm, da thanh xuân tinh khiết.",
         "Chân dung thanh xuân, nắng sớm, sân trường, áo dài, bãi biển",
         ["#EEF3F5","#E8C4B0","#86B5A8","#8DC2D6","#3E4A52"],
         exp=0.30, con=-18, hi=-54, sh=36, wh=-4, bl=12, clar=-6, deh=-6, vib=2, sat=-4,
         curve=[(0,12),(64,68),(128,132),(196,198),(255,248)],
         cg_c=[(0,2),(128,130),(255,255)], cb=[(0,8),(128,132),(255,255)],
         hh={"Red":4,"Orange":-4,"Yellow":6,"Green":22,"Aqua":-10,"Blue":-16},
         hs={"Red":-6,"Orange":-10,"Yellow":-20,"Green":-26,"Aqua":-12,"Blue":-18},
         hl={"Red":6,"Orange":14,"Yellow":10,"Green":8,"Aqua":20,"Blue":18},
         sh_h=195, sh_s=8, sh_l=4, mid_h=200, mid_s=3, mid_l=2, hi_h=45, hi_s=5, blend=76,
         sharp=10, grain=14, g_sz=20, g_fr=40, vig=0),

    look("03", "Kyoto Autumn Heritage", "Kyoto_Autumn_Heritage",
         "Vẻ đẹp trầm lắng cố đô Kyoto: lá phong đỏ cam ấm, gỗ trầm cổ kính, da tự nhiên pha hơi thở film Nhật.",
         "Đền chùa, phố cổ, mùa thu, trang phục truyền thống",
         ["#EADBC8","#C76946","#5E7358","#587587","#26211D"],
         exp=0.05, con=10, hi=-44, sh=24, wh=-8, bl=-4, vib=2, sat=-4,
         curve=[(0,10),(56,50),(128,128),(196,202),(255,246)],
         hh={"Red":6,"Orange":-4,"Yellow":-20,"Green":-30,"Blue":-12},
         hs={"Red":10,"Orange":2,"Yellow":-16,"Green":-30,"Blue":-22},
         hl={"Orange":10,"Green":-12,"Blue":-10},
         sh_h=188, sh_s=7, mid_h=36, mid_s=4, hi_h=42, hi_s=10, blend=72,
         sharp=10, grain=16, g_sz=22, g_fr=42, vig=-8),

    look("03", "Gangnam Editorial Chic", "Gangnam_Editorial_Chic",
         "Tông tạp chí thời trang Seoul hiện đại: nền xám-xanh sang chảnh, da sáng sắc nét, trắng tinh khiết.",
         "Thời trang đường phố, lookbook, ảnh quán café hiện đại",
         ["#F4F5F7","#E0BAA6","#7B8A84","#5D748C","#1E2229"],
         exp=0.15, con=14, hi=-36, sh=22, wh=10, bl=-8, tex=6, vib=-2, sat=-8,
         curve=[(0,2),(52,46),(128,129),(200,208),(255,254)],
         hh={"Red":4,"Yellow":-8,"Green":-16,"Blue":-6},
         hs={"Red":-8,"Orange":-10,"Yellow":-26,"Green":-34,"Aqua":-20,"Blue":-18,"Purple":-22},
         hl={"Red":6,"Orange":12,"Blue":-6},
         sh_h=216, sh_s=7, mid_h=210, mid_s=2, hi_h=40, hi_s=3, blend=74,
         sharp=24, grain=0, vig=-4),

    look("03", "Sakura Blossom Pink", "Sakura_Blossom_Pink",
         "Sắc hoa anh đào mùa xuân lãng mạn: nâng nhẹ tông hồng phấn & đỏ đào, ánh sáng mơ màng trong sáng.",
         "Hoa anh đào, vườn hoa, chân dung xuân, ảnh couple",
         ["#FCEBF0","#F2B8C6","#8FB89E","#9AC4E0","#473F44"],
         exp=0.30, con=-14, hi=-46, sh=32, wh=6, bl=8, clar=-8, deh=-4, vib=6, sat=-2,
         curve=[(0,8),(64,66),(128,133),(196,202),(255,252)],
         hh={"Red":-6,"Orange":-2,"Yellow":6,"Green":14,"Magenta":-8},
         hs={"Red":6,"Orange":-8,"Yellow":-20,"Green":-22,"Blue":-12,"Magenta":10},
         hl={"Red":12,"Orange":14,"Magenta":10,"Aqua":12,"Blue":10},
         sh_h=220, sh_s=4, sh_l=3, mid_h=340, mid_s=4, hi_h=350, hi_s=6, blend=74,
         sharp=16, grain=0, vig=0),

    look("03", "Ao Dai Luminous Grace", "Ao_Dai_Luminous_Grace",
         "Thiết kế riêng cho áo dài trắng & chụp ngoại cảnh Việt Nam: giữ chi tiết lụa trắng tinh, da hồng rạng rỡ, nền dịu.",
         "Chụp áo dài Tết, kỷ yếu, hoa sen, phố cổ, công viên",
         ["#FAF8F5","#EAC2AD","#7C997E","#89AEC4","#33302D"],
         exp=0.25, con=-8, hi=-54, sh=30, wh=4, bl=6, clar=-4, vib=4, sat=-2,
         curve=[(0,6),(60,58),(128,131),(198,204),(255,252)],
         hh={"Red":4,"Orange":-2,"Yellow":-6,"Green":-10,"Blue":-8},
         hs={"Red":4,"Orange":-8,"Yellow":-18,"Green":-24,"Aqua":-14,"Blue":-14},
         hl={"Red":6,"Orange":14,"Yellow":8,"Green":2,"Blue":4},
         sh_h=40, sh_s=4, sh_l=2, mid_h=34, mid_s=3, hi_h=42, hi_s=5, blend=70,
         sharp=20, grain=0, vig=-4),

    # === 04 STUDIO & GOLDEN PORTRAIT (6) ===
    look("04", "Golden Hour Glow", "Golden_Hour_Glow",
         "Tôn trọn ánh nắng hoàng hôn vàng mật: da nâu mật ong khỏe khoắn, ánh sáng ngược nắng mềm điện ảnh.",
         "Chụp ngược nắng chiều 16h–18h, đồng cỏ, biển hoàng hôn",
         ["#FAD18C","#D98A4E","#8A7D46","#6A8291","#2B211A"],
         exp=0.10, con=4, hi=-52, sh=28, wh=-8, bl=-4, clar=-6, deh=-8, vib=8, sat=2,
         curve=[(0,10),(58,54),(128,130),(198,204),(255,248)],
         cr=[(0,2),(128,131),(255,255)], cb=[(0,0),(128,122),(255,244)],
         hh={"Red":6,"Orange":-4,"Yellow":-18,"Green":-32,"Aqua":-8,"Blue":-8},
         hs={"Red":4,"Orange":4,"Yellow":8,"Green":-24,"Aqua":-16,"Blue":-16},
         hl={"Orange":10,"Yellow":8,"Green":-8,"Blue":-6},
         sh_h=32, sh_s=10, mid_h=38, mid_s=6, mid_l=2, hi_h=42, hi_s=15, hi_l=2, blend=74, bal=18,
         sharp=16, grain=0, vig=-8),

    look("04", "Editorial Studio Pro", "Editorial_Studio_Pro",
         "Màu tạp chí thương mại chuẩn xác: trắng sạch không ám màu, khối ánh sáng nổi bật, giữ kết cấu da tự nhiên.",
         "Chụp studio, beauty, thời trang lookbook, chân dung doanh nhân",
         ["#F4F1ED","#D9A88F","#6B7A69","#4E6A85","#1C1B1A"],
         exp=0.05, con=16, hi=-30, sh=16, wh=10, bl=-10, tex=8, clar=4, vib=4, sat=-2,
         curve=[(0,0),(54,46),(128,128),(198,206),(255,255)],
         hh={"Red":4,"Orange":-2,"Yellow":-6,"Green":-10,"Blue":-4},
         hs={"Red":-6,"Orange":-8,"Yellow":-14,"Green":-18,"Aqua":-10,"Blue":-8,"Purple":-14},
         hl={"Red":4,"Orange":10,"Yellow":4,"Green":-4,"Blue":-6},
         sh_h=215, sh_s=4, sh_l=-2, mid_h=35, mid_s=2, hi_h=40, hi_s=3, blend=65,
         sharp=32, grain=0, vig=-6),

    look("04", "Warm Coffee Cozy", "Warm_Coffee_Cozy",
         "Chuyên trị ảnh quán cà phê & trong nhà đèn vàng: khử ám vàng gắt, tạo nền nâu caramel sang trọng.",
         "Quán cà phê, nội thất gỗ, chụp trong nhà đèn ấm, lifestyle",
         ["#E8D5C4","#B8845C","#6E5540","#5B6B68","#241B16"],
         exp=0.05, con=8, hi=-42, sh=24, wh=-12, bl=-6, vib=0, sat=-6,
         curve=[(0,12),(56,50),(128,127),(196,198),(255,244)],
         cb=[(0,2),(128,124),(255,246)],
         hh={"Red":4,"Orange":-4,"Yellow":-16,"Green":-26,"Blue":-10},
         hs={"Red":-4,"Orange":-10,"Yellow":-26,"Green":-36,"Aqua":-28,"Blue":-28,"Purple":-25},
         hl={"Orange":10,"Yellow":-4,"Green":-12,"Blue":-10},
         sh_h=30, sh_s=12, sh_l=-2, mid_h=36, mid_s=6, hi_h=42, hi_s=8, blend=70, bal=5,
         sharp=10, grain=16, g_sz=22, g_fr=45, vig=-10),

    look("04", "Vogue High Fashion", "Vogue_High_Fashion",
         "Phong cách tạp chí thời trang cao cấp: tương phản điêu khắc, màu nền tiết chế để tôn trang phục & thần thái.",
         "Chụp thời trang, studio phông trơn, chân dung nghệ thuật",
         ["#EAE7E3","#C99C84","#5D6660","#425261","#141416"],
         exp=-0.05, con=22, hi=-38, sh=14, wh=8, bl=-14, tex=8, clar=4, vib=-4, sat=-10,
         curve=[(0,4),(48,38),(128,126),(202,210),(255,250)],
         hh={"Red":4,"Orange":-4,"Yellow":-14,"Green":-26,"Blue":-8},
         hs={"Red":-4,"Orange":-8,"Yellow":-26,"Green":-38,"Aqua":-28,"Blue":-22,"Purple":-26},
         hl={"Orange":8,"Green":-10,"Blue":-12},
         sh_h=218, sh_s=7, sh_l=-3, mid_h=32, mid_s=3, hi_h=40, hi_s=6, blend=74,
         sharp=28, grain=0, vig=-10),

    look("04", "Urban Street Portrait", "Urban_Street_Portrait",
         "Chân dung đường phố hiện đại: chủ thể nổi bật với tông da ấm sạch trên nền phố xanh thép mát dịu.",
         "Chụp mẫu giữa phố, cầu vượt, trung tâm thành phố",
         ["#EED9C4","#CC8E6B","#5A6E6B","#3E627A","#192026"],
         exp=0.00, con=16, hi=-42, sh=20, wh=4, bl=-10, tex=6, vib=2, sat=-4,
         curve=[(0,6),(52,44),(128,128),(200,208),(255,250)],
         hh={"Yellow":-14,"Green":-28,"Aqua":-10,"Blue":-12},
         hs={"Red":4,"Orange":-4,"Yellow":-20,"Green":-34,"Aqua":-16,"Blue":-14},
         hl={"Orange":10,"Green":-10,"Blue":-10},
         sh_h=208, sh_s=11, sh_l=-2, mid_h=34, mid_s=4, hi_h=40, hi_s=8, blend=74,
         sharp=24, grain=0, vig=-10),

    look("04", "Soft Window Light", "Soft_Window_Light",
         "Ánh sáng cửa sổ dịu dàng đầy cảm xúc: chuyển sáng-tối mượt như tranh sơn dầu, cực nịnh da cận mặt.",
         "Chân dung trong phòng bên cửa sổ, ảnh gia đình, maternity",
         ["#F5EDE4","#DCB098","#7D8576","#788E9E","#282523"],
         exp=0.15, con=-6, hi=-48, sh=30, wh=-4, bl=4, clar=-6, vib=0, sat=-6,
         curve=[(0,10),(60,58),(128,130),(196,200),(255,248)],
         hh={"Orange":-2,"Yellow":-10,"Green":-16,"Blue":-8},
         hs={"Red":-6,"Orange":-10,"Yellow":-22,"Green":-28,"Blue":-20},
         hl={"Orange":12,"Yellow":6,"Blue":4},
         sh_h=38, sh_s=6, sh_l=2, mid_h=36, mid_s=4, hi_h=42, hi_s=7, blend=70,
         sharp=10, grain=12, g_sz=20, g_fr=40, vig=-6),

    # === 05 WEDDING & COUPLE (5) ===
    look("05", "Timeless Ivory Wedding", "Timeless_Ivory_Wedding",
         "Giữ trọn chi tiết váy cưới trắng tinh khôi, lá cây xanh sage thanh lịch, da sáng mịn vượt thời gian.",
         "Ảnh cưới, lễ gia tiên, pre-wedding, kỷ yếu, gia đình",
         ["#F5F2EC","#DFBCA8","#7D8F7B","#8FA8B8","#303330"],
         exp=0.25, con=-10, hi=-58, sh=32, wh=-4, bl=6, clar=-4, vib=4, sat=-4,
         curve=[(0,8),(60,58),(128,130),(196,200),(255,250)],
         hh={"Red":4,"Orange":-2,"Yellow":-8,"Green":-14,"Aqua":-8,"Blue":-8},
         hs={"Red":-6,"Orange":-8,"Yellow":-20,"Green":-30,"Aqua":-18,"Blue":-16,"Purple":-18},
         hl={"Red":6,"Orange":12,"Yellow":6,"Green":4,"Aqua":8,"Blue":6},
         sh_h=48, sh_s=5, sh_l=2, mid_h=38, mid_s=3, hi_h=42, hi_s=6, blend=68, bal=10,
         sharp=10, grain=12, g_sz=20, g_fr=40, vig=-4),

    look("05", "Romantic Sage Garden", "Romantic_Sage_Garden",
         "Tông tiệc cưới sân vườn châu Âu: xanh lá xô thơm dịu mắt, váy trắng tinh sạch, màu da sáng hồng tự nhiên.",
         "Tiệc cưới ngoài trời, vườn cây, Đà Lạt pre-wedding",
         ["#F5F7F2","#E5C2AE","#7B9480","#8EB0BD","#2F3832"],
         exp=0.20, con=-8, hi=-54, sh=30, wh=0, bl=4, vib=2, sat=-4,
         curve=[(0,8),(58,56),(128,130),(196,202),(255,250)],
         hh={"Yellow":-6,"Green":8,"Aqua":-8,"Blue":-10},
         hs={"Red":-6,"Orange":-8,"Yellow":-22,"Green":-32,"Aqua":-16,"Blue":-16},
         hl={"Orange":12,"Green":6,"Aqua":10,"Blue":8},
         sh_h=176, sh_s=4, sh_l=2, hi_h=44, hi_s=6, blend=72,
         sharp=18, grain=0, vig=-4),

    look("05", "Sunset Elopement Gold", "Sunset_Elopement_Gold",
         "Ảnh cặp đôi lãng mạn dưới nắng chiều vàng óng: ánh sáng ấm áp điện ảnh, giàu cảm xúc tình yêu.",
         "Pre-wedding biển/đồi núi hoàng hôn, couple ngoại cảnh",
         ["#F7CE88","#D48554","#78734A","#5C7587","#261E18"],
         exp=0.10, con=8, hi=-54, sh=28, wh=-8, bl=-4, clar=-4, deh=-6, vib=6, sat=0,
         curve=[(0,10),(56,50),(128,129),(198,204),(255,248)],
         hh={"Red":6,"Orange":-4,"Yellow":-18,"Green":-34,"Blue":-10},
         hs={"Red":4,"Orange":4,"Yellow":4,"Green":-28,"Blue":-18},
         hl={"Orange":10,"Yellow":6,"Green":-10},
         sh_h=34, sh_s=10, mid_h=38, mid_s=5, hi_h=42, hi_s=14, blend=74, bal=14,
         sharp=10, grain=14, g_sz=22, g_fr=42, vig=-8),

    look("05", "Indoor Reception Clean", "Indoor_Reception_Clean",
         "Tối ưu ánh đèn tiệc cưới trong nhà hàng/sảnh tiệc: giảm ám vàng đèn sân khấu, cứu đèn cháy & sáng đều khuôn mặt.",
         "Tiệc cưới nhà hàng, lễ thành hôn trong nhà, sự kiện gia đình",
         ["#F5F0EB","#DFB7A2","#7E8278","#5A738C","#242220"],
         exp=0.15, con=8, hi=-56, sh=32, wh=4, bl=-6, vib=4, sat=-4,
         curve=[(0,4),(56,52),(128,129),(198,204),(255,252)],
         hh={"Orange":-2,"Yellow":-14,"Green":-14,"Blue":-6},
         hs={"Red":-4,"Orange":-10,"Yellow":-24,"Green":-24,"Purple":-20,"Magenta":-14},
         hl={"Orange":12,"Yellow":4,"Blue":-4},
         sh_h=214, sh_s=4, hi_h=40, hi_s=4, blend=66,
         sharp=22, grain=0, vig=-6),

    look("05", "Fine Art Medium Format", "Fine_Art_Medium_Format",
         "Cảm hứng máy film Contax 645 huyền thoại: màu sáng tinh khôi, tương phản mượt, sang trọng kiểu tạp chí cưới.",
         "Ảnh cưới cao cấp, ảnh chân dung ngoại cảnh, lookbook",
         ["#F7F5F0","#E6C5B3","#899C8E","#97B8C9","#363836"],
         exp=0.30, con=-12, hi=-56, sh=34, wh=4, bl=8, clar=-4, vib=4, sat=-4,
         curve=[(0,8),(62,62),(128,132),(196,202),(255,252)],
         hh={"Yellow":-4,"Green":6,"Aqua":-6,"Blue":-8},
         hs={"Red":-4,"Orange":-10,"Yellow":-18,"Green":-24,"Blue":-14},
         hl={"Orange":14,"Yellow":8,"Green":6,"Blue":10},
         sh_h=192, sh_s=4, sh_l=3, hi_h=44, hi_s=5, blend=70,
         sharp=10, grain=16, g_sz=20, g_fr=38, vig=0),

    # === 06 HOLLYWOOD CINEMA (7) ===
    look("06", "Blockbuster Teal & Orange", "Blockbuster_Teal_Orange",
         "Công thức điện ảnh Hollywood chuẩn đối lập màu: bóng xanh teal 208° kết hợp highlight cam hổ phách 38°.",
         "Phim ngắn, đường phố, du lịch thành thị, xe cộ, chân dung",
         ["#F0A663","#D1763E","#4A6658","#1F6E7D","#122129"],
         exp=-0.10, con=22, hi=-46, sh=24, wh=-12, bl=-12, tex=4, clar=4, deh=4, vib=4, sat=-4,
         curve=[(0,14),(56,48),(128,128),(196,200),(255,240)],
         hh={"Red":8,"Orange":-4,"Yellow":-24,"Green":-52,"Aqua":-14,"Blue":-20},
         hs={"Red":6,"Orange":8,"Yellow":-20,"Green":-40,"Aqua":8,"Blue":-16,"Purple":-30},
         hl={"Orange":10,"Yellow":-4,"Green":-14,"Aqua":-6,"Blue":-14},
         sh_h=208, sh_s=18, sh_l=-4, mid_h=36, mid_s=6, hi_h=38, hi_s=14, blend=76, bal=-5,
         sharp=24, grain=0, vig=-14),

    look("06", "Dune Epic Desert", "Dune_Epic_Desert",
         "Cảm hứng điện ảnh sử thi Dune: tông cát vàng đồng hùng vĩ, bầu trời khói dịu, bóng đổ trầm đầy uy lực.",
         "Đồi cát, sa mạc, kiến trúc đá, ngoại cảnh nắng gắt, thời trang",
         ["#F0CFA0","#C78848","#8A6B46","#5E6D75","#211A14"],
         exp=-0.05, con=18, hi=-54, sh=20, wh=-12, bl=-10, deh=4, vib=-2, sat=-8,
         curve=[(0,12),(52,44),(128,126),(198,202),(255,242)],
         cb=[(0,0),(128,120),(255,240)],
         hh={"Red":8,"Orange":-6,"Yellow":-22,"Green":-46,"Blue":-14},
         hs={"Red":4,"Orange":10,"Yellow":-10,"Green":-44,"Aqua":-32,"Blue":-34,"Purple":-38},
         hl={"Orange":8,"Yellow":4,"Blue":-12},
         sh_h=32, sh_s=14, sh_l=-3, mid_h=38, mid_s=8, hi_h=44, hi_s=16, blend=78, bal=12,
         sharp=24, grain=0, vig=-14),

    look("06", "Blade Runner Cyberpunk", "Blade_Runner_Cyberpunk",
         "Đêm đô thị Cyberpunk rực lửa: bóng xanh chàm sâu thẳm tương phản đèn neon hồng-tím và xanh cyan sắc nét.",
         "Chụp đêm Sài Gòn/Hà Nội/Tokyo, phố đi bộ, xe đêm, mưa đêm",
         ["#FF6B9D","#F2A852","#28C7D4","#24478F","#0D1121"],
         exp=-0.05, con=24, hi=-54, sh=28, wh=4, bl=-14, tex=6, clar=4, deh=8, vib=10, sat=2,
         curve=[(0,10),(50,40),(128,128),(198,208),(255,250)],
         cb=[(0,12),(128,130),(255,255)],
         hh={"Red":-10,"Orange":-8,"Yellow":-20,"Green":24,"Aqua":-10,"Blue":-14,"Purple":12,"Magenta":-10},
         hs={"Red":12,"Orange":8,"Yellow":-16,"Green":-30,"Aqua":18,"Blue":14,"Purple":20,"Magenta":22},
         hl={"Aqua":8,"Blue":-10,"Magenta":6},
         sh_h=216, sh_s=24, sh_l=-4, mid_h=210, mid_s=6, hi_h=318, hi_s=12, blend=78, bal=-10,
         sharp=22, grain=0, vig=-16),

    look("06", "Wong Kar-wai Retro HK", "Wong_Kar_Wai_HK",
         "Điện ảnh Vương Gia Vệ: bóng xanh ngọc lục bảo quyện highlight vàng hổ phách lãng mạn & hạt film 90s.",
         "Đèn huỳnh quang đêm, hành lang cũ, quán ăn đêm, chân dung tâm trạng",
         ["#F0C46E","#C9483B","#2D7A5E","#1F4F44","#12241E"],
         exp=-0.10, con=14, hi=-46, sh=24, wh=-14, bl=-6, clar=-10, vib=4, sat=-2,
         curve=[(0,16),(56,50),(128,128),(196,200),(255,240)],
         cr=[(0,0),(128,128),(200,208),(255,252)], cg_c=[(0,8),(64,70),(128,132),(255,250)], cb=[(0,6),(128,124),(255,240)],
         hh={"Red":-6,"Orange":-6,"Yellow":-12,"Green":18,"Aqua":-16,"Blue":-20},
         hs={"Red":14,"Orange":6,"Yellow":-8,"Green":8,"Aqua":-14,"Blue":-24},
         hl={"Red":-4,"Orange":8,"Green":-8,"Blue":-14},
         sh_h=156, sh_s=20, sh_l=-3, mid_h=148, mid_s=6, hi_h=44, hi_s=16, blend=72, bal=-5,
         sharp=8, grain=34, g_sz=32, g_fr=56, vig=-16),

    look("06", "Thriller Cold Cyan", "Thriller_Cold_Cyan",
         "Chất phim tâm lý/hình sự điện ảnh (Joker / Fincher): xanh lục-lạnh sắc lẹm, da vẫn giữ lực, bầu không khí kịch tính.",
         "Đường phố đêm, tàu điện ngầm, chân dung diễn xuất, kiến trúc cũ",
         ["#D9C59E","#A66B4E","#3A6B66","#264A54","#0F1A1C"],
         exp=-0.15, con=22, hi=-48, sh=20, wh=-10, bl=-14, deh=4, vib=-4, sat=-10,
         curve=[(0,10),(50,40),(128,125),(198,202),(255,242)],
         cg_c=[(0,4),(128,130),(255,252)],
         hh={"Yellow":-18,"Green":12,"Aqua":-14,"Blue":-18},
         hs={"Red":-4,"Orange":4,"Yellow":-24,"Green":-22,"Aqua":6,"Blue":-20,"Purple":-34},
         hl={"Orange":6,"Green":-14,"Blue":-16},
         sh_h=184, sh_s=20, sh_l=-4, mid_h=178, mid_s=7, hi_h=48, hi_s=10, blend=74, bal=-10,
         sharp=10, grain=22, g_sz=26, g_fr=50, vig=-16),

    look("06", "Wes Anderson Pastel", "Wes_Anderson_Pastel",
         "Thế giới màu pastel đối xứng đậm chất Wes Anderson: vàng bơ, hồng san hô & xanh bạc hà cực ăn ảnh.",
         "Kiến trúc màu sắc, quán café decor retro, du lịch châu Âu/Đà Lạt",
         ["#F7DF94","#E88B7D","#78BFB2","#82B5D6","#3D3530"],
         exp=0.15, con=-4, hi=-42, sh=28, wh=-6, bl=6, vib=8, sat=2,
         curve=[(0,10),(60,58),(128,130),(196,202),(255,248)],
         hh={"Red":10,"Orange":4,"Yellow":-8,"Green":16,"Aqua":-6,"Blue":-14},
         hs={"Red":8,"Orange":4,"Yellow":10,"Green":-10,"Aqua":12,"Blue":-8},
         hl={"Red":8,"Orange":10,"Yellow":10,"Aqua":12,"Blue":10},
         sh_h=178, sh_s=7, mid_h=46, mid_s=5, hi_h=46, hi_s=12, blend=74, bal=10,
         sharp=10, grain=16, g_sz=20, g_fr=40, vig=-6),

    look("06", "Nolan IMAX Steel", "Nolan_IMAX_Steel",
         "Chất phim IMAX sắc lạnh hùng tráng (Oppenheimer / Tenet): xanh thép sạch, tương phản mạnh, không phô trương màu.",
         "Kiến trúc hiện đại, chân dung kịch tính, du lịch đô thị, xe hơi",
         ["#E3E8ED","#C49878","#4B5F6B","#2D4A66","#11171F"],
         exp=-0.05, con=24, hi=-44, sh=18, wh=8, bl=-14, tex=8, clar=6, deh=6, vib=-6, sat=-12,
         curve=[(0,4),(48,38),(128,126),(202,210),(255,252)],
         hh={"Yellow":-14,"Green":-28,"Aqua":-10,"Blue":-8},
         hs={"Red":-6,"Orange":-4,"Yellow":-28,"Green":-40,"Aqua":-16,"Blue":-10,"Purple":-30},
         hl={"Orange":6,"Green":-12,"Blue":-14},
         sh_h=214, sh_s=14, sh_l=-3, mid_h=212, mid_s=4, hi_h=40, hi_s=6, blend=76,
         sharp=28, grain=0, vig=-12),

    # === 07 MOODY & DARK AESTHETIC (6) ===
    look("07", "Nordic Dark Forest", "Nordic_Dark_Forest",
         "Trầm lắng kiểu Bắc Âu / rừng thông sương mù: xanh rêu sâu, sắc cam đất nổi bật đầy chiều sâu nghệ thuật.",
         "Rừng thông, núi sương mù, Đà Lạt, trời âm u, camping",
         ["#D8B896","#A8683C","#364A3E","#3B5263","#141A1C"],
         exp=-0.25, con=26, hi=-58, sh=36, wh=-6, bl=-14, deh=6, vib=-2, sat=-10,
         curve=[(0,12),(52,42),(128,124),(196,198),(255,242)],
         hh={"Red":6,"Orange":-4,"Yellow":-20,"Green":-38,"Aqua":-14,"Blue":-12},
         hs={"Red":-6,"Orange":6,"Yellow":-28,"Green":-46,"Aqua":-28,"Blue":-24,"Purple":-35},
         hl={"Orange":16,"Yellow":-6,"Green":-20,"Aqua":-10,"Blue":-16},
         sh_h=218, sh_s=12, sh_l=-4, mid_l=-2, hi_h=168, hi_s=8, blend=75, bal=-10,
         sharp=10, grain=24, g_sz=28, g_fr=52, vig=-16),

    look("07", "Noir Charcoal Brass", "Noir_Charcoal_Brass",
         "Tối giản trầm mạnh: rút màu nền để tập trung vào ánh sáng, đổ bóng nâu-than sắc nét và highlight đồng ấm.",
         "Chân dung nam, xe hơi/moto, kiến trúc tối giản, streetwear",
         ["#D9C8B2","#9C7A5B","#525754","#363D42","#141414"],
         exp=-0.15, con=26, hi=-40, sh=12, wh=-4, bl=-16, tex=10, clar=6, deh=6, vib=-12, sat=-18,
         curve=[(0,8),(48,36),(128,124),(200,208),(255,246)],
         hh={"Red":4,"Orange":-4,"Yellow":-16,"Green":-30,"Blue":-10},
         hs={"Red":-10,"Orange":-8,"Yellow":-34,"Green":-48,"Aqua":-40,"Blue":-36,"Purple":-45},
         hl={"Orange":6,"Green":-16,"Blue":-18},
         sh_h=212, sh_s=8, sh_l=-4, mid_h=34, mid_s=4, mid_l=-2, hi_h=40, hi_s=10, blend=76,
         sharp=26, grain=0, vig=-18),

    look("07", "Blue Hour Twilight", "Blue_Hour_Twilight",
         "Giờ xanh chạng vạng sau hoàng hôn: trời xanh cobalt sâu hút mắt, ánh đèn đường vàng ấm nổi bật dịu dàng.",
         "Chạng vạng 18h–19h, cầu/sông thành phố, biển chiều tối",
         ["#F2C48D","#C48A5E","#4A729E","#244778","#101B33"],
         exp=0.00, con=16, hi=-48, sh=30, wh=-6, bl=-10, tex=4, deh=6, vib=6, sat=0,
         curve=[(0,10),(54,46),(128,128),(198,204),(255,248)],
         cb=[(0,10),(128,131),(255,255)],
         hh={"Orange":-4,"Yellow":-14,"Green":-10,"Aqua":-6,"Blue":-8},
         hs={"Red":4,"Orange":8,"Yellow":-10,"Green":-22,"Aqua":6,"Blue":12},
         hl={"Orange":10,"Blue":-12},
         sh_h=222, sh_s=20, sh_l=-2, mid_h=216, mid_s=7, hi_h=36, hi_s=12, blend=68, bal=-5,
         sharp=20, grain=0, vig=-12),

    look("07", "Rainy Overcast Mist", "Rainy_Overcast_Mist",
         "Biến ngày mưa âm u thành tác phẩm nghệ thuật: mặt đường ướt bóng sâu, tông xám xanh lạnh đầy tự sự.",
         "Ngày mưa, trời nhiều mây, ô dù đường phố, cửa kính đọng mưa",
         ["#DCE3E8","#A69284","#4C6361","#3A556B","#151C21"],
         exp=-0.10, con=18, hi=-48, sh=26, wh=-4, bl=-12, tex=6, deh=6, vib=-6, sat=-12,
         curve=[(0,10),(52,44),(128,126),(198,204),(255,246)],
         hh={"Yellow":-14,"Green":-18,"Aqua":-10,"Blue":-10},
         hs={"Red":-4,"Orange":-6,"Yellow":-26,"Green":-34,"Aqua":-14,"Blue":-14},
         hl={"Orange":8,"Green":-12,"Blue":-10},
         sh_h=208, sh_s=14, sh_l=-2, mid_h=205, mid_s=5, hi_h=200, hi_s=6, blend=72,
         sharp=22, grain=0, vig=-14),

    look("07", "Dark Academia Espresso", "Dark_Academia_Espresso",
         "Cổ điển thư viện châu Âu: tông nâu espresso trầm ấm, vàng đồng cũ, hợp chụp sách, cà phê & kiến trúc gỗ.",
         "Quán cà phê cổ, thư viện, bảo tàng, thời trang thu đông",
         ["#E0CCA8","#A8744B","#5E4A36","#47524C","#1C1510"],
         exp=-0.15, con=18, hi=-46, sh=18, wh=-14, bl=-12, vib=-6, sat=-12,
         curve=[(0,12),(52,44),(128,124),(196,198),(255,240)],
         cb=[(0,0),(128,122),(255,242)],
         hh={"Red":4,"Orange":-4,"Yellow":-18,"Green":-32,"Blue":-12},
         hs={"Red":-6,"Orange":-4,"Yellow":-26,"Green":-44,"Aqua":-38,"Blue":-38,"Purple":-36},
         hl={"Orange":6,"Green":-16,"Blue":-18},
         sh_h=30, sh_s=14, sh_l=-4, mid_h=36, mid_s=7, hi_h=42, hi_s=11, blend=74,
         sharp=10, grain=20, g_sz=24, g_fr=48, vig=-16),

    look("07", "Stormy Slate Coast", "Stormy_Slate_Coast",
         "Biển giông & vách đá hùng vĩ kiểu Iceland: nước biển xám xanh đá phiến, mây vần vũ đầy kịch tính.",
         "Biển ngày mây, núi đá, hồ nước, du lịch phiêu lưu",
         ["#D8DFE3","#A88F7A","#455C59","#2E4A61","#121920"],
         exp=-0.15, con=24, hi=-56, sh=28, wh=6, bl=-14, tex=8, clar=6, deh=10, vib=-4, sat=-12,
         curve=[(0,8),(50,40),(128,125),(200,208),(255,248)],
         hh={"Yellow":-18,"Green":-28,"Aqua":-10,"Blue":-12},
         hs={"Red":-8,"Orange":2,"Yellow":-28,"Green":-40,"Aqua":-16,"Blue":-18},
         hl={"Orange":8,"Green":-14,"Blue":-16},
         sh_h=212, sh_s=14, sh_l=-3, hi_h=198, hi_s=6, blend=76,
         sharp=26, grain=0, vig=-14),

    # === 08 VIETNAM & ASIA TRAVEL (6) ===
    look("08", "Dalat Mist Highland", "Dalat_Mist_Highland",
         "Cao nguyên, rừng thông & sương sớm Đà Lạt: xanh lục trầm thanh tao, sương mát dịu, gỗ và da ấm áp.",
         "Đà Lạt, Sapa, Mộc Châu, đồi chè, homestay gỗ",
         ["#DFE6E8","#C4956E","#486B58","#5E8291","#1E2B26"],
         exp=0.05, con=10, hi=-46, sh=28, wh=-4, bl=-8, tex=4, clar=-2, deh=4, vib=0, sat=-6,
         curve=[(0,10),(56,50),(128,128),(198,202),(255,248)],
         hh={"Orange":-2,"Yellow":-16,"Green":-18,"Aqua":-10,"Blue":-12},
         hs={"Red":-4,"Orange":4,"Yellow":-24,"Green":-28,"Aqua":-18,"Blue":-18},
         hl={"Orange":10,"Green":-12,"Aqua":4,"Blue":-6},
         sh_h=192, sh_s=10, sh_l=-2, mid_h=42, mid_s=3, hi_h=205, hi_s=7, blend=72,
         sharp=20, grain=0, vig=-10),

    look("08", "Phu Quoc Turquoise", "Phu_Quoc_Turquoise",
         "Nước biển xanh ngọc bích trong vắt, cát trắng vàng nắng ấm, mây trời nổi khối rõ nét không cháy sáng.",
         "Phú Quốc, Nha Trang, Côn Đảo, Quy Nhơn, resort, hồ bơi",
         ["#F7E4C6","#E6B07A","#4BA89E","#2B8EB0","#1D455C"],
         exp=0.15, con=10, hi=-54, sh=28, wh=8, bl=-6, tex=6, clar=4, deh=4, vib=10, sat=2,
         curve=[(0,4),(58,52),(128,130),(198,206),(255,252)],
         hh={"Yellow":-10,"Green":10,"Aqua":-6,"Blue":-18},
         hs={"Red":4,"Orange":6,"Yellow":-8,"Green":-14,"Aqua":18,"Blue":8},
         hl={"Orange":10,"Yellow":6,"Aqua":10,"Blue":-6},
         sh_h=196, sh_s=8, mid_h=40, mid_s=3, hi_h=44, hi_s=10, blend=74, bal=10,
         sharp=24, grain=0, vig=-6),

    look("08", "Hoi An Lantern Gold", "Hoi_An_Lantern_Gold",
         "Tôn sắc tường vàng Hội An & đèn lồng rực rỡ: vàng nghệ ấm sang, bóng đổ trầm ấm cổ kính.",
         "Phố cổ Hội An, Huế, Hà Nội 36 phố phường, chùa chiền",
         ["#F5D27A","#D97B38","#B83D32","#4B6B73","#261C16"],
         exp=0.05, con=14, hi=-46, sh=24, wh=-8, bl=-6, vib=6, sat=0,
         curve=[(0,8),(54,48),(128,128),(198,204),(255,248)],
         hh={"Red":4,"Orange":-4,"Yellow":-12,"Green":-24,"Blue":-12},
         hs={"Red":12,"Orange":10,"Yellow":8,"Green":-22,"Blue":-16},
         hl={"Orange":8,"Yellow":6,"Green":-10,"Blue":-10},
         sh_h=30, sh_s=10, mid_h=38, mid_s=5, hi_h=44, hi_s=12, blend=72, bal=10,
         sharp=10, grain=16, g_sz=22, g_fr=44, vig=-10),

    look("08", "Ha Giang Epic Pass", "Ha_Giang_Epic_Pass",
         "Hùng vĩ đèo núi Tây Bắc / Hà Giang: xuyên sương mù nhẹ, xanh núi rừng sâu thẳm và mây trời nổi khối.",
         "Hà Giang, đèo Mã Pí Lèng, Tà Xùa, săn mây, phượt núi",
         ["#EBF0F2","#C79468","#3D6E4E","#2D5C8F","#182129"],
         exp=0.00, con=20, hi=-58, sh=34, wh=8, bl=-12, tex=8, clar=6, deh=10, vib=6, sat=0,
         curve=[(0,4),(50,42),(128,128),(200,208),(255,252)],
         hh={"Yellow":-12,"Green":-16,"Aqua":-8,"Blue":-6},
         hs={"Red":6,"Orange":8,"Yellow":-10,"Green":-16,"Aqua":6,"Blue":8},
         hl={"Orange":8,"Green":-12,"Blue":-16},
         sh_h=214, sh_s=9, hi_h=42, hi_s=8, blend=74,
         sharp=28, grain=0, vig=-10),

    look("08", "Saigon Tropical Sun", "Saigon_Tropical_Sun",
         "Nắng sáng sôi động đô thị nhiệt đới: sạch sẽ, tươi tắn, làm dịu bóng nắng gắt buổi trưa Sài Gòn.",
         "Du lịch thành phố, cà phê bệt, kiến trúc nhiệt đới, vlog",
         ["#F7EFE2","#DE945E","#588C64","#3B82B8","#232629"],
         exp=0.10, con=10, hi=-52, sh=28, wh=6, bl=-6, tex=4, vib=6, sat=0,
         curve=[(0,6),(56,50),(128,130),(198,206),(255,252)],
         hh={"Yellow":-10,"Green":-12,"Aqua":-8,"Blue":-12},
         hs={"Red":6,"Orange":4,"Yellow":-10,"Green":-18,"Aqua":6,"Blue":4},
         hl={"Orange":10,"Green":-6,"Blue":-6},
         sh_h=202, sh_s=6, hi_h=44, hi_s=8, blend=70,
         sharp=22, grain=0, vig=-6),

    look("08", "Ha Long Emerald Bay", "Ha_Long_Emerald_Bay",
         "Màu nước ngọc bích & núi đá vôi huyền ảo của Vịnh Hạ Long / Ninh Bình / Tràng An.",
         "Vịnh Hạ Long, Ninh Bình, sông núi, du thuyền, flycam",
         ["#E6EFEF","#C9A57C","#3A8578","#2F6D85","#19292B"],
         exp=0.05, con=14, hi=-52, sh=30, wh=4, bl=-8, tex=6, deh=8, vib=6, sat=-2,
         curve=[(0,6),(54,48),(128,128),(198,204),(255,250)],
         hh={"Yellow":-10,"Green":8,"Aqua":-8,"Blue":-14},
         hs={"Orange":6,"Yellow":-14,"Green":-12,"Aqua":14,"Blue":-4},
         hl={"Orange":8,"Green":-10,"Aqua":4,"Blue":-10},
         sh_h=188, sh_s=10, hi_h=44, hi_s=7, blend=72,
         sharp=24, grain=0, vig=-8),

    # === 09 WORLD LANDSCAPE & NATURE (6) ===
    look("09", "Sunrise Horizon Vivid", "Sunrise_Horizon_Vivid",
         "Tối ưu dải tương phản động (DR) cho ảnh phong cảnh rộng: cứu sáng bầu trời, kéo chi tiết tiền cảnh.",
         "Bình minh, hoàng hôn, flycam/drone, núi non, ruộng bậc thang",
         ["#F7C472","#D97542","#4B7D52","#2861A8","#182840"],
         exp=0.05, con=16, hi=-60, sh=38, wh=12, bl=-10, tex=8, clar=8, deh=8, vib=10, sat=4,
         curve=[(0,0),(50,40),(128,128),(202,212),(255,255)],
         hh={"Red":4,"Orange":-4,"Yellow":-12,"Green":-14,"Aqua":-8,"Blue":-6},
         hs={"Red":10,"Orange":12,"Yellow":6,"Green":-10,"Aqua":8,"Blue":10},
         hl={"Orange":8,"Yellow":4,"Green":-6,"Blue":-16},
         sh_h=218, sh_s=8, mid_h=38, mid_s=4, hi_h=42, hi_s=12, blend=74, bal=8,
         sharp=30, grain=0, vig=-8),

    look("09", "Autumn Amber & Rust", "Autumn_Amber_Rust",
         "Chuyển sắc lá xanh-vàng sang tông thu vàng hổ phách và đồng đỏ ấm áp như mùa thu Hà Nội/Hàn/Nhật.",
         "Mùa thu, công viên nhiều cây, rừng lá vàng, ngoại cảnh",
         ["#EBC17A","#C76332","#8A5E36","#5D7885","#291D16"],
         exp=0.00, con=14, hi=-44, sh=22, wh=-8, bl=-8, tex=8, deh=4, vib=4, sat=-2,
         curve=[(0,8),(54,46),(128,128),(198,204),(255,248)],
         cb=[(0,2),(128,124),(255,246)],
         hh={"Red":8,"Orange":-6,"Yellow":-26,"Green":-56,"Aqua":-10,"Blue":-12},
         hs={"Red":12,"Orange":12,"Yellow":6,"Green":-32,"Aqua":-24,"Blue":-20},
         hl={"Red":-4,"Orange":6,"Yellow":-4,"Green":-16,"Blue":-10},
         sh_h=30, sh_s=10, sh_l=-2, mid_h=36, mid_s=6, hi_h=44, hi_s=12, blend=72, bal=12,
         sharp=24, grain=0, vig=-10),

    look("09", "Alpine Winter Snow", "Alpine_Winter_Snow",
         "Giữ tuyết trắng xanh tinh khiết không bị xám xỉn, bầu trời xanh băng trong vắt và độ sắc nét tuyệt đối.",
         "Núi tuyết, du lịch mùa đông, trượt tuyết, cảnh băng giá",
         ["#F7FAFC","#C9DFED","#6D9DC2","#366899","#192636"],
         exp=0.25, con=12, hi=-44, sh=28, wh=16, bl=-8, tex=6, deh=4, vib=4, sat=-4,
         curve=[(0,2),(54,50),(128,130),(202,210),(255,255)],
         hh={"Aqua":-6,"Blue":-8},
         hs={"Yellow":-18,"Green":-18,"Aqua":8,"Blue":6},
         hl={"Aqua":10,"Blue":-8},
         sh_h=214, sh_s=10, hi_h=208, hi_s=4, blend=72,
         sharp=28, grain=0, vig=-4),

    look("09", "Desert Terracotta", "Desert_Terracotta",
         "Nổi bật sắc đất nung, đá đỏ hẻm núi & cát nắng vàng ấm, cân bằng tuyệt đẹp với nền trời xanh sâu.",
         "Đồi cát Mũi Né, sa mạc, hẻm núi, kiến trúc đất nung",
         ["#F2CE99","#CC6D3D","#9E4E2E","#3B6D99","#241914"],
         exp=0.00, con=18, hi=-52, sh=24, wh=4, bl=-10, tex=8, deh=6, vib=6, sat=0,
         curve=[(0,4),(52,44),(128,128),(200,208),(255,250)],
         hh={"Red":6,"Orange":-6,"Yellow":-18,"Green":-36,"Blue":-8},
         hs={"Red":12,"Orange":12,"Yellow":-4,"Green":-30,"Blue":4},
         hl={"Orange":6,"Blue":-14},
         sh_h=28, sh_s=8, hi_h=40, hi_s=12, blend=74,
         sharp=26, grain=0, vig=-8),

    look("09", "Lush Rainforest Emerald", "Lush_Rainforest_Emerald",
         "Biến rừng cây nhiệt đới thành xanh ngọc lục bảo sâu dày, không bị xanh neon chói mắt của ảnh số.",
         "Rừng nhiệt đới, thác nước, suối, vườn thực vật, trekking",
         ["#DCE8DC","#A88B68","#2B6E4B","#214F42","#101F18"],
         exp=-0.05, con=16, hi=-48, sh=28, wh=-2, bl=-10, tex=6, deh=6, vib=4, sat=-4,
         curve=[(0,6),(52,46),(128,128),(198,204),(255,250)],
         hh={"Yellow":-14,"Green":12,"Aqua":-10,"Blue":-10},
         hs={"Orange":6,"Yellow":-20,"Green":-10,"Aqua":-10,"Blue":-16},
         hl={"Orange":8,"Green":-16,"Blue":-12},
         sh_h=168, sh_s=10, sh_l=-2, hi_h=46, hi_s=5, blend=72,
         sharp=24, grain=0, vig=-10),

    look("09", "Drone Aerial Panorama", "Drone_Aerial_Panorama",
         "Cân chỉnh chuyên cho góc nhìn từ trên cao (flycam): khử mù không khí, rõ địa hình, cân bằng trời & đất.",
         "Flycam DJI, toàn cảnh biển/núi/thành phố từ trên cao",
         ["#E8F0F5","#D1A173","#447A5E","#296BA3","#172636"],
         exp=0.05, con=18, hi=-54, sh=28, wh=8, bl=-10, tex=6, clar=6, deh=12, vib=8, sat=0,
         curve=[(0,2),(50,42),(128,128),(202,210),(255,254)],
         hh={"Yellow":-10,"Green":-12,"Aqua":-8,"Blue":-10},
         hs={"Red":6,"Orange":8,"Yellow":-10,"Green":-16,"Aqua":12,"Blue":8},
         hl={"Orange":6,"Green":-8,"Blue":-12},
         sh_h=210, sh_s=7, hi_h=42, hi_s=8, blend=74,
         sharp=24, grain=0, vig=-6),

    # === 10 VINTAGE, RETRO & Y2K (6) ===
    look("10", "Faded 90s Shoebox", "Faded_90s_Shoebox",
         "Cảm giác ảnh in giấy mờ thập niên 90: nén hai đầu sáng-tối kiểu giấy in cũ, trời xanh nhạt & hạt analog.",
         "Ảnh kỷ niệm, phố cũ, thời trang vintage/retro, du lịch",
         ["#E6D8C3","#C79767","#7D7A58","#8C9EA3","#36302B"],
         exp=-0.05, con=4, hi=-32, sh=30, wh=-28, bl=8, clar=-4, deh=-4, vib=-6, sat=-10,
         curve=[(0,18),(64,62),(128,128),(192,192),(255,236)],
         cr=[(0,4),(128,130),(255,250)], cg_c=[(0,2),(128,128),(255,246)], cb=[(0,0),(128,120),(255,236)],
         hh={"Red":6,"Orange":-4,"Yellow":-18,"Green":-26,"Blue":-14},
         hs={"Red":-8,"Orange":-6,"Yellow":-24,"Green":-36,"Aqua":-30,"Blue":-38,"Purple":-30},
         hl={"Orange":8,"Blue":16,"Aqua":12},
         sh_h=34, sh_s=12, sh_l=2, mid_h=46, mid_s=6, hi_h=44, hi_s=10, blend=80, bal=10,
         sharp=8, grain=36, g_sz=34, g_fr=60, vig=-12),

    look("10", "Warm Polaroid SX-70", "Warm_Polaroid_SX70",
         "Sắc ảnh chụp lấy liền Polaroid SX-70: bóng ngả lục cổ điển, vùng sáng hồng đào ấm dịu, mềm mại mơ màng.",
         "Ảnh đời sống, tiệc bạn bè, hoa lá, chân dung cận cảnh",
         ["#F2DEC9","#D9A389","#6C826E","#7B9499","#2C332D"],
         exp=0.15, con=-14, hi=-42, sh=28, wh=-18, bl=6, clar=-10, deh=-6, vib=-2, sat=-8,
         curve=[(0,18),(64,64),(128,130),(192,194),(255,240)],
         cr=[(0,2),(128,130),(255,252)], cg_c=[(0,6),(128,129),(255,248)], cb=[(0,4),(128,123),(255,240)],
         hh={"Red":8,"Orange":-4,"Yellow":-10,"Green":-10,"Aqua":-14,"Blue":-16},
         hs={"Red":-6,"Orange":-8,"Yellow":-16,"Green":-22,"Aqua":-22,"Blue":-26},
         hl={"Orange":10,"Yellow":6,"Blue":8},
         sh_h=146, sh_s=10, sh_l=2, mid_h=44, mid_s=5, hi_h=34, hi_s=14, blend=76, bal=12,
         sharp=8, grain=28, g_sz=28, g_fr=52, vig=-14),

    look("10", "Y2K Digicam CCD", "Y2K_Digicam_CCD",
         "Cảm biến CCD máy ảnh số du lịch 2000s (Canon IXUS / Sony Cybershot): tương phản gọn, đỏ-xanh tươi, flash cực chất.",
         "Chụp flash ban đêm, tiệc tối, street style Gen Z, quán bar",
         ["#F4F2E8","#E06D53","#4F9B8F","#3B70B8","#18202C"],
         exp=0.05, con=22, hi=-24, sh=12, wh=14, bl=-10, vib=8, sat=4,
         curve=[(0,6),(52,42),(128,128),(200,210),(255,252)],
         cg_c=[(0,2),(128,129),(255,255)], cb=[(0,8),(128,129),(255,252)],
         hh={"Red":-4,"Orange":-4,"Yellow":4,"Green":12,"Aqua":-8,"Blue":-8},
         hs={"Red":12,"Orange":4,"Yellow":6,"Green":-6,"Aqua":10,"Blue":10},
         hl={"Orange":6,"Blue":-6},
         sh_h=198, sh_s=12, hi_h=50, hi_s=8, blend=62,
         sharp=10, grain=20, g_sz=20, g_fr=62, vig=-16),

    look("10", "1970s Kodachrome", "1970s_Kodachrome",
         "Màu slide Kodachrome K-14 cổ điển thập niên 70: sắc đỏ-vàng đậm đà, xanh trầm lịch lãm, đậm chất National Geographic.",
         "Du lịch đường dài, xe cổ, phố cổ, phóng sự đời sống",
         ["#F0CE8B","#C94834","#526E4B","#345B82","#1E1A16"],
         exp=0.00, con=20, hi=-42, sh=16, wh=-8, bl=-10, vib=4, sat=0,
         curve=[(0,8),(50,40),(128,128),(200,208),(255,246)],
         cr=[(0,2),(128,131),(255,254)], cb=[(0,0),(128,123),(255,244)],
         hh={"Red":4,"Orange":-6,"Yellow":-14,"Green":-20,"Blue":-10},
         hs={"Red":14,"Orange":6,"Yellow":4,"Green":-22,"Blue":-14},
         hl={"Red":-4,"Orange":6,"Green":-12,"Blue":-12},
         sh_h=34, sh_s=9, mid_h=38, mid_s=4, hi_h=44, hi_s=12, blend=72,
         sharp=10, grain=18, g_sz=20, g_fr=42, vig=-12),

    look("10", "Lomo Cross-Process", "Lomo_Cross_Process",
         "Hiệu ứng tráng chéo phim E6→C41 đầy cá tính: bóng xanh ngọc, midtone vàng-lục cổ điển & highlight ánh hồng nhẹ.",
         "Chụp nghệ thuật sáng tạo, street style, lễ hội, âm nhạc",
         ["#F2D8C9","#E3B562","#4B9E82","#2A6E82","#152B29"],
         exp=0.00, con=22, hi=-38, sh=18, wh=-6, bl=-8, vib=6, sat=0,
         curve=[(0,12),(52,42),(128,128),(200,208),(255,246)],
         cg_c=[(0,6),(128,132),(255,250)],
         hh={"Yellow":-12,"Green":16,"Aqua":-12,"Blue":-16},
         hs={"Red":8,"Yellow":10,"Green":6,"Aqua":12,"Blue":-10},
         sh_h=168, sh_s=22, mid_h=72, mid_s=8, hi_h=330, hi_s=12, blend=48,
         sharp=9, grain=32, g_sz=30, g_fr=56, vig=-18),

    look("10", "Sepia Heirloom", "Sepia_Heirloom",
         "Đơn sắc nâu đồng cổ điển quý phái như ảnh lưu trữ bảo tàng: chuyển sắc mượt mà, chi tiết sâu.",
         "Chân dung cổ điển, kiến trúc di sản, ảnh gia đình, nghệ thuật",
         ["#EDE0CE","#C7A987","#8F7356","#574331","#211912"],
         gray=True, exp=0.05, con=14, hi=-36, sh=22, wh=-10, bl=-6,
         curve=[(0,14),(56,48),(128,128),(196,202),(255,244)],
         gm={"Red":14,"Orange":12,"Yellow":8,"Green":-6,"Aqua":-8,"Blue":-16,"Purple":-6,"Magenta":-4},
         sh_h=34, sh_s=18, mid_h=38, mid_s=14, hi_h=42, hi_s=14, blend=70, bal=5,
         sharp=10, grain=26, g_sz=26, g_fr=50, vig=-14),

    # === 11 FOOD, CAFE & COMMERCIAL (6) ===
    look("11", "Japanese Omakase", "Japanese_Omakase",
         "Ẩm thực Nhật tinh tế: sashimi tươi bóng tự nhiên, nền gỗ ấm dịu, đĩa sứ trắng sạch không ám vàng.",
         "Sushi, sashimi, ramen, ẩm thực Nhật/Á, nhà hàng cao cấp",
         ["#F7F4EE","#E67A5B","#C49A6C","#5B785A","#26211D"],
         exp=0.12, con=10, hi=-34, sh=22, wh=10, bl=-6, tex=10, clar=4, vib=6, sat=2,
         curve=[(0,4),(56,50),(128,130),(198,206),(255,254)],
         hh={"Red":4,"Orange":-4,"Yellow":-6,"Green":-8,"Blue":-6},
         hs={"Red":12,"Orange":10,"Yellow":-12,"Green":-6,"Aqua":-14,"Blue":-16},
         hl={"Red":4,"Orange":8,"Yellow":6,"Green":-4,"Blue":-6},
         sh_h=34, sh_s=5, mid_h=40, mid_s=2, hi_h=44, hi_s=4, hi_l=2, blend=65, bal=10,
         sharp=28, grain=0, vig=-8),

    look("11", "Matcha & Bakery Pastel", "Matcha_Bakery_Pastel",
         "Sáng trong kiểu quán bánh Hàn/Nhật: xanh matcha thanh dịu, bánh nướng vàng giòn, bàn đá cẩm thạch sáng thoáng.",
         "Trà sữa, matcha, bánh ngọt, cà phê sáng, flatlay đồ uống",
         ["#FAF7F2","#E3B878","#769E6B","#A6BFC4","#3B3732"],
         exp=0.28, con=-8, hi=-42, sh=30, wh=10, bl=4, tex=6, clar=-2, vib=6, sat=0,
         curve=[(0,8),(62,62),(128,132),(198,206),(255,254)],
         hh={"Orange":-2,"Yellow":-6,"Green":8,"Blue":-8},
         hs={"Red":6,"Orange":6,"Yellow":-10,"Green":10,"Aqua":-10,"Blue":-16},
         hl={"Orange":10,"Yellow":8,"Green":6,"Aqua":10,"Blue":8},
         sh_h=42, sh_s=4, sh_l=2, mid_h=38, mid_s=2, mid_l=2, hi_h=45, hi_s=5, hi_l=2, blend=70, bal=12,
         sharp=24, grain=0, vig=-4),

    look("11", "Fine Dining Dark Moody", "Fine_Dining_Dark",
         "Tông tối sang trọng kiểu nhà hàng Michelin: nền gỗ/đá đen sâu, nổi bật độ bóng nước sốt, rượu vang & steak.",
         "Fine dining, steak, rượu vang, cà phê espresso, đồ ăn nền tối",
         ["#E6C291","#B54A32","#6E4B32","#3A4742","#141210"],
         exp=-0.15, con=22, hi=-40, sh=14, wh=4, bl=-16, tex=10, clar=6, deh=4, vib=4, sat=-4,
         curve=[(0,6),(50,38),(128,124),(200,208),(255,248)],
         hh={"Red":4,"Orange":-4,"Yellow":-12,"Green":-18},
         hs={"Red":12,"Orange":8,"Yellow":-16,"Green":-20,"Aqua":-28,"Blue":-30},
         hl={"Red":-4,"Orange":8,"Green":-10,"Blue":-16},
         sh_h=28, sh_s=10, sh_l=-4, mid_h=34, mid_s=5, hi_h=42, hi_s=8, blend=72,
         sharp=26, grain=0, vig=-18),

    look("11", "Street Food Appetizing", "Street_Food_Appetizing",
         "Làm món ăn đường phố, phở, bún, đồ nướng tươi ngon bắt mắt: đỏ-cam ấm kích thích vị giác, đĩa sạch.",
         "Ẩm thực đường phố, review đồ ăn, nhà hàng, đồ nướng",
         ["#F7F2EB","#E08946","#B84232","#5D8753","#2B201A"],
         exp=0.15, con=12, hi=-36, sh=24, wh=8, bl=-8, tex=10, clar=4, vib=8, sat=4,
         curve=[(0,4),(56,50),(128,130),(198,206),(255,254)],
         hh={"Red":4,"Orange":-4,"Yellow":-8,"Green":-6,"Blue":-8},
         hs={"Red":12,"Orange":10,"Yellow":-6,"Green":6,"Aqua":-16,"Blue":-20,"Purple":-14},
         hl={"Red":4,"Orange":8,"Yellow":6,"Green":-4,"Blue":-10},
         sh_h=32, sh_s=6, mid_h=38, mid_s=3, hi_h=42, hi_s=5, hi_l=2, blend=65, bal=10,
         sharp=28, grain=0, vig=-10),

    look("11", "Luxury Commercial Crisp", "Luxury_Commercial_Crisp",
         "Chuẩn thương mại điện tử & lookbook sản phẩm: giữ trung thực màu gốc sản phẩm, nền sạch, chi tiết sắc nét.",
         "Mỹ phẩm, đồng hồ, trang sức, túi xách, công nghệ, bán hàng online",
         ["#FFFFFF","#E6E3DE","#B5A89A","#5C6873","#1A1B1C"],
         exp=0.10, con=14, hi=-28, sh=18, wh=14, bl=-10, tex=12, clar=6, deh=2, vib=4, sat=0,
         curve=[(0,0),(52,46),(128,128),(202,210),(255,255)],
         hs={"Yellow":-6,"Green":-6,"Purple":-8}, hl={"Orange":4,"Blue":-4},
         blend=50, sharp=36, grain=0, vig=-4),

    look("11", "Coffee Caramel Roast", "Coffee_Caramel_Roast",
         "Tông màu quán cà phê rang xay specialty: sắc nâu rang ấm áp, bọt sữa kem mịn, khử màu lạnh khó chịu.",
         "Cà phê latte art, pour-over, quán specialty coffee, bánh ngọt",
         ["#F0E0CE","#C48E5E","#7D5234","#4E5954","#1F1712"],
         exp=0.05, con=12, hi=-42, sh=22, wh=-8, bl=-8, tex=8, vib=2, sat=-4,
         curve=[(0,10),(54,48),(128,128),(198,202),(255,246)],
         hh={"Orange":-4,"Yellow":-16,"Green":-24,"Blue":-10},
         hs={"Red":4,"Orange":6,"Yellow":-18,"Green":-32,"Aqua":-28,"Blue":-28},
         hl={"Orange":8,"Yellow":-4,"Green":-12,"Blue":-12},
         sh_h=30, sh_s=11, sh_l=-2, mid_h=36, mid_s=5, hi_h=42, hi_s=9, blend=70,
         sharp=24, grain=0, vig=-12),

    # === 12 NIGHTLIFE, BAR & CONCERT (6) ===
    look("12", "Cocktail Lounge Amber", "Cocktail_Lounge_Amber",
         "Không khí quán bar/lounge ấm áp sang trọng: đèn hổ phách mượt mắt, khử cháy sáng ly thủy tinh & giữ da đẹp.",
         "Hidden bar, rooftop lounge, hẹn hò buổi tối, tiệc đèn vàng",
         ["#F2BA72","#C46E3D","#6E4638","#2B4459","#121114"],
         exp=0.05, con=14, hi=-56, sh=28, wh=-8, bl=-10, clar=-4, vib=4, sat=-2,
         curve=[(0,12),(54,46),(128,128),(196,200),(255,244)],
         cb=[(0,4),(128,124),(255,246)],
         hh={"Red":4,"Orange":-4,"Yellow":-16,"Green":-18,"Blue":-10},
         hs={"Red":8,"Orange":6,"Yellow":-18,"Green":-28,"Aqua":-14,"Blue":-12},
         hl={"Orange":10,"Yellow":-4,"Blue":-10},
         sh_h=215, sh_s=10, sh_l=-2, mid_h=34, mid_s=6, hi_h=40, hi_s=14, blend=74, bal=5,
         sharp=10, grain=22, g_sz=26, g_fr=48, vig=-16),

    look("12", "Club Neon Magenta", "Club_Neon_Magenta",
         "Chuyên trị đèn LED bar/club/festival: tách sạch hai cực hồng-tím và xanh cyan điện tử, không bệt khuôn mặt.",
         "Bar/club, lễ hội âm nhạc EDM, chụp đêm đèn LED đa sắc",
         ["#FF5EA8","#9D5CFF","#29D3E0","#1E3A8A","#0B0D1A"],
         exp=0.05, con=20, hi=-58, sh=32, wh=4, bl=-12, tex=6, clar=4, deh=6, vib=10, sat=2,
         curve=[(0,10),(52,44),(128,128),(198,206),(255,248)],
         cb=[(0,10),(128,130),(255,255)],
         hh={"Red":-8,"Orange":-6,"Green":20,"Aqua":-10,"Blue":-12,"Purple":10,"Magenta":-8},
         hs={"Red":8,"Orange":6,"Yellow":-16,"Green":-26,"Aqua":18,"Blue":14,"Purple":18,"Magenta":20},
         hl={"Orange":8,"Aqua":8,"Blue":-8,"Magenta":6},
         sh_h=228, sh_s=20, sh_l=-3, mid_h=250, mid_s=5, hi_h=324, hi_s=12, blend=76, bal=-5,
         sharp=20, grain=0, vig=-16),

    look("12", "Live Concert Spotlight", "Live_Concert_Spotlight",
         "Cứu đèn spotlight sân khấu cực mạnh (Highlights -66), giữ tia sáng khói sân khấu & nghệ sĩ sắc nét.",
         "Concert, liveshow ca nhạc, sân khấu biểu diễn, sự kiện đêm",
         ["#FFE3A3","#E86F51","#3D85C6","#23395B","#0D1117"],
         exp=0.00, con=22, hi=-66, sh=38, wh=-6, bl=-14, tex=8, clar=8, deh=10, vib=8, sat=0,
         curve=[(0,6),(50,42),(128,128),(198,206),(255,248)],
         hh={"Orange":-4,"Yellow":-10,"Aqua":-6,"Blue":-8},
         hs={"Red":8,"Orange":4,"Yellow":-10,"Green":-18,"Aqua":10,"Blue":10},
         hl={"Orange":8,"Blue":-10},
         sh_h=218, sh_s=14, sh_l=-2, hi_h=40, hi_s=8, blend=72, bal=-5,
         sharp=26, grain=0, vig=-14),

    look("12", "Flash Party Paparazzi", "Flash_Party_Paparazzi",
         "Chụp flash trực tiếp tiệc đêm thời thượng: dịu vùng sáng flash trên da, hậu cảnh tối sâu đầy nghệ thuật.",
         "Chụp bật flash điện thoại/máy ảnh, sinh nhật, after-party",
         ["#F7EFE6","#D9A489","#A84A42","#475866","#111214"],
         exp=-0.05, con=24, hi=-48, sh=10, wh=-4, bl=-16, vib=0, sat=-6,
         curve=[(0,10),(50,38),(128,126),(198,204),(255,246)],
         hh={"Red":-4,"Orange":-4,"Yellow":-14,"Green":-20,"Blue":-10},
         hs={"Red":8,"Orange":-10,"Yellow":-24,"Green":-30,"Aqua":-22,"Blue":-20},
         hl={"Red":4,"Orange":6,"Blue":-12},
         sh_h=204, sh_s=8, sh_l=-3, mid_h=34, mid_s=3, hi_h=42, hi_s=6, blend=70,
         sharp=10, grain=24, g_sz=24, g_fr=52, vig=-18),

    look("12", "Neon Street Rain", "Neon_Street_Rain",
         "Phố đêm ẩm ướt phản chiếu ánh đèn đỏ-xanh: cân bằng bóng đêm sâu và độ rực biển hiệu cực hút mắt.",
         "Đi dạo đêm, phố đi bộ, xe máy dưới mưa, quán ăn vỉa hè đêm",
         ["#FF8552","#E63946","#2EC4B6","#1D4E89","#0B132B"],
         exp=0.05, con=18, hi=-58, sh=30, wh=-4, bl=-12, tex=6, deh=6, vib=8, sat=2,
         curve=[(0,8),(52,44),(128,128),(198,206),(255,248)],
         hh={"Red":-6,"Orange":-6,"Yellow":-14,"Green":16,"Aqua":-10,"Blue":-12},
         hs={"Red":12,"Orange":10,"Yellow":-12,"Green":-20,"Aqua":16,"Blue":12},
         hl={"Orange":8,"Aqua":6,"Blue":-10},
         sh_h=210, sh_s=18, sh_l=-2, mid_h=204, mid_s=4, hi_h=34, hi_s=10, blend=74,
         sharp=22, grain=0, vig=-14),

    look("12", "Starry Night Astro", "Starry_Night_Astro",
         "Dành cho phơi sáng đêm, dải Ngân Hà & bầu trời sao: nâng tương phản bầu trời đêm sạch, xanh vũ trụ sâu.",
         "Phơi sáng bầu trời sao, Milky Way, camping đêm, pháo hoa",
         ["#F5E6CA","#96B5E8","#3B6BB8","#1B336B","#070B1A"],
         exp=0.15, con=22, hi=-38, sh=26, wh=18, bl=-16, tex=6, clar=8, deh=10, vib=8, sat=2,
         curve=[(0,0),(46,36),(128,128),(204,214),(255,255)],
         hh={"Aqua":-6,"Blue":-6,"Purple":6},
         hs={"Orange":6,"Yellow":-10,"Aqua":8,"Blue":14,"Purple":10},
         hl={"Blue":-10},
         sh_h=228, sh_s=12, hi_h=40, hi_s=6, blend=70,
         sharp=24, grain=0, vig=-10),

    # === 13 INTERIOR, CAR & MINIMAL FEED (6) ===
    look("13", "Real Estate Bright Airy", "Real_Estate_Bright",
         "Chuyên chụp nội thất, căn hộ, homestay: cứu sáng cửa sổ, kéo sáng góc phòng, tường trắng sạch và gỗ ấm sang.",
         "Nội thất, homestay, Airbnb, khách sạn, bất động sản",
         ["#FAFAFA","#E6D7C3","#B8946E","#7D96A8","#303338"],
         exp=0.25, con=8, hi=-62, sh=42, wh=12, bl=-6, tex=8, clar=4, deh=2, vib=4, sat=-4,
         curve=[(0,2),(56,54),(128,130),(200,208),(255,254)],
         hh={"Orange":-4,"Yellow":-10,"Green":-10,"Blue":-6},
         hs={"Orange":-8,"Yellow":-24,"Green":-18,"Aqua":-10,"Blue":-12,"Purple":-20},
         hl={"Orange":6,"Yellow":8,"Blue":4},
         sh_h=210, sh_s=3, sh_l=2, hi_h=40, hi_s=3, blend=65,
         sharp=30, grain=0, vig=0),

    look("13", "Urban Architecture Steel", "Urban_Architecture_Steel",
         "Sắc nét tinh gọn cho kiến trúc hiện đại: bê tông/kính trung tính mát mẻ, đường nét nổi khối không bị HDR giả.",
         "Kiến trúc, tòa nhà cao tầng, nội thất tối giản, công nghệ",
         ["#EAECEF","#B8C0C8","#6B7C8C","#3A536B","#1A2026"],
         exp=0.05, con=18, hi=-38, sh=22, wh=10, bl=-12, tex=12, clar=8, deh=4, vib=-4, sat=-8,
         curve=[(0,0),(50,42),(128,128),(200,208),(255,255)],
         hh={"Yellow":-8,"Green":-18,"Aqua":-8,"Blue":-8},
         hs={"Red":-6,"Orange":-8,"Yellow":-20,"Green":-30,"Aqua":-14,"Blue":-12,"Purple":-24},
         hl={"Blue":-10,"Aqua":-4},
         sh_h=214, sh_s=9, sh_l=-2, mid_h=210, mid_s=3, hi_h=42, hi_s=4, blend=70, bal=-5,
         sharp=34, grain=0, vig=-8),

    look("13", "Automotive Glossy Paint", "Automotive_Glossy_Paint",
         "Chụp ô tô & mô tô cực ngầu: tôn nước sơn bóng kim loại, làm nổi đường gân thân xe, dìm nền đường nhựa trầm.",
         "Ô tô, mô tô phân khối lớn, xe độ, garage, đường đèo",
         ["#E8ECEF","#D94E3B","#52697D","#2E3A46","#12151A"],
         exp=-0.10, con=26, hi=-44, sh=24, wh=12, bl=-16, tex=10, clar=10, deh=8, vib=2, sat=-6,
         curve=[(0,4),(48,36),(128,126),(202,212),(255,252)],
         hh={"Red":-4,"Yellow":-16,"Green":-30,"Blue":-10},
         hs={"Red":12,"Orange":4,"Yellow":-26,"Green":-42,"Aqua":-18,"Blue":-10,"Purple":-30},
         hl={"Red":-4,"Green":-14,"Blue":-14},
         sh_h=214, sh_s=14, sh_l=-3, mid_h=210, mid_s=4, hi_h=38, hi_s=6, blend=76, bal=-5,
         sharp=32, grain=0, vig=-14),

    look("13", "Fitness & Sport Impact", "Fitness_Sport_Impact",
         "Tôn khối ánh sáng & cơ bắp khỏe khoắn: micro-contrast gọn chắc, da rám nắng tự nhiên, tương phản năng động.",
         "Gym, chạy bộ, thể thao ngoài trời, chân dung mạnh mẽ",
         ["#E8D4C0","#C4845C","#4F6473","#2A343D","#121518"],
         exp=-0.05, con=24, hi=-42, sh=26, wh=10, bl=-14, tex=12, clar=12, deh=6, vib=0, sat=-8,
         curve=[(0,4),(48,38),(128,126),(202,212),(255,252)],
         hh={"Red":4,"Orange":-4,"Yellow":-14,"Green":-24,"Blue":-10},
         hs={"Red":-4,"Orange":6,"Yellow":-24,"Green":-36,"Aqua":-20,"Blue":-18},
         hl={"Orange":6,"Green":-12,"Blue":-14},
         sh_h=212, sh_s=12, sh_l=-2, mid_h=34, mid_s=4, hi_h=38, hi_s=8, blend=74,
         sharp=30, grain=0, vig=-14),

    look("13", "Minimal Beige IG Feed", "Minimal_Beige_IG_Feed",
         "Tông be-trắng-xám tối giản giúp đồng nhất màu cả trang cá nhân Instagram/TikTok cực sang trọng và tinh gọn.",
         "Đồng bộ feed Instagram, lifestyle, OOTD, cà phê tối giản, flatlay",
         ["#F5F1EB","#D9C9B6","#9E8D7B","#7A8287","#2B2927"],
         exp=0.15, con=-4, hi=-44, sh=28, wh=-6, bl=4, tex=4, clar=-2, vib=-8, sat=-14,
         curve=[(0,10),(58,56),(128,130),(196,200),(255,248)],
         hh={"Orange":-2,"Yellow":-12,"Green":-20,"Blue":-10},
         hs={"Red":-12,"Orange":-14,"Yellow":-34,"Green":-44,"Aqua":-34,"Blue":-32,"Purple":-38},
         hl={"Orange":10,"Yellow":8,"Green":-4,"Blue":4},
         sh_h=36, sh_s=6, sh_l=2, mid_h=38, mid_s=4, hi_h=42, hi_s=6, blend=72, bal=10,
         sharp=20, grain=0, vig=-4),

    look("13", "Streetwear Desat Pop", "Streetwear_Desat_Pop",
         "Phong cách streetwear thời thượng: dìm màu môi trường xuống xám lạnh, giữ sắc da & điểm nhấn màu áo/sneaker.",
         "Outfit streetwear, sneaker, trượt ván, ảnh thời trang đường phố",
         ["#E6E8EB","#CC7E5E","#5C666E","#36414A","#14171A"],
         exp=-0.05, con=22, hi=-40, sh=18, wh=8, bl=-14, tex=8, clar=6, vib=-6, sat=-14,
         curve=[(0,6),(48,38),(128,126),(200,208),(255,250)],
         hh={"Yellow":-18,"Green":-34,"Blue":-10},
         hs={"Red":8,"Orange":-4,"Yellow":-36,"Green":-52,"Aqua":-34,"Blue":-24,"Purple":-36},
         hl={"Orange":8,"Green":-16,"Blue":-14},
         sh_h=214, sh_s=10, sh_l=-2, hi_h=40, hi_s=4, blend=74,
         sharp=26, grain=0, vig=-12),

    # === 14 BLACK & WHITE FINE ART (6) ===
    look("14", "Kodak Tri-X 400 B&W", "Kodak_TriX_400_BW",
         "Huyền thoại film đen trắng đường phố Kodak Tri-X 400: tương phản đanh chắc, trời trầm & hạt muối tiêu.",
         "Nhiếp ảnh đường phố, phóng sự, khoảnh khắc đời thường",
         ["#F0F0F0","#B8B8B8","#757575","#383838","#121212"],
         gray=True, exp=0.00, con=32, hi=-34, sh=16, wh=14, bl=-18,
         curve=[(0,6),(48,34),(128,128),(202,214),(255,250)],
         gm={"Red":16,"Orange":10,"Yellow":12,"Green":-10,"Aqua":-12,"Blue":-22,"Purple":-8,"Magenta":-6},
         blend=50, sharp=8, grain=46, g_sz=32, g_fr=62, vig=-14),

    look("14", "Leica Monochrom Silk", "Leica_Monochrom_Silk",
         "Đen trắng nghệ thuật siêu mượt cảm hứng Leica Monochrom: chuyển sắc xám bạc tinh tế, đen sâu chủ đích.",
         "Chân dung nghệ thuật, kiến trúc tối giản, ánh sáng ven",
         ["#FAFAFA","#C4C4C4","#828282","#3D3D3D","#0E0E0E"],
         gray=True, exp=0.05, con=24, hi=-30, sh=18, wh=12, bl=-16,
         curve=[(0,0),(46,36),(128,128),(206,214),(255,255)],
         gm={"Red":12,"Orange":14,"Yellow":8,"Green":-8,"Aqua":-10,"Blue":-16,"Purple":-6,"Magenta":-4},
         sh_h=215, sh_s=3, hi_h=40, hi_s=2, blend=55, sharp=10, grain=14, g_sz=18, g_fr=40, vig=-10),

    look("14", "Ilford HP5 Reportage", "Ilford_HP5_Reportage",
         "Dải midtone xám giàu cảm xúc của Ilford HP5+: dễ tính với mọi ánh sáng, bóng đổ dịu đậm chất phim tài liệu.",
         "Đời thường, gia đình, sự kiện, phóng sự du lịch",
         ["#EAEAEA","#B5B5B5","#7D7D7D","#474747","#1C1C1C"],
         gray=True, exp=0.05, con=10, hi=-44, sh=32, wh=-4, bl=-4,
         curve=[(0,12),(56,50),(128,128),(198,202),(255,246)],
         gm={"Red":10,"Orange":8,"Yellow":10,"Green":-4,"Aqua":-6,"Blue":-12,"Purple":-4,"Magenta":-4},
         blend=50, sharp=10, grain=34, g_sz=26, g_fr=54, vig=-8),

    look("14", "High-Key Portrait B&W", "High_Key_Portrait_BW",
         "Đen trắng sáng trong cho chân dung: nâng kênh Đỏ & Cam giúp làn da sáng mịn như ảnh tạp chí thời trang.",
         "Chân dung cận mặt, ảnh cưới đen trắng, beauty, studio sáng",
         ["#FFFFFF","#DEDEDE","#A6A6A6","#616161","#242424"],
         gray=True, exp=0.25, con=-6, hi=-42, sh=34, wh=12, bl=4, tex=-4, clar=-6,
         curve=[(0,10),(64,66),(128,134),(198,206),(255,254)],
         gm={"Red":22,"Orange":18,"Yellow":10,"Green":-6,"Aqua":-4,"Blue":-8,"Purple":0,"Magenta":4},
         blend=50, sharp=18, grain=0, vig=0),

    look("14", "Ansel Dramatic Landscape B&W", "Ansel_Landscape_BW",
         "Cảm hứng bậc thầy Ansel Adams: bầu trời xanh chuyển sang đen sâu kịch tính, mây trắng nổi khối sắc sảo.",
         "Phong cảnh núi non, biển mây, kiến trúc đồ sộ, thiên nhiên",
         ["#F7F7F7","#BFBFBF","#6E6E6E","#2B2B2B","#0A0A0A"],
         gray=True, exp=0.00, con=34, hi=-42, sh=22, wh=16, bl=-20, tex=8, clar=8, deh=8,
         curve=[(0,0),(44,30),(128,128),(206,218),(255,255)],
         gm={"Red":14,"Orange":12,"Yellow":18,"Green":6,"Aqua":-18,"Blue":-36,"Purple":-20,"Magenta":-8},
         blend=50, sharp=28, grain=0, vig=-12),

    look("14", "Film Noir 1950s B&W", "Film_Noir_1950s_BW",
         "Đen trắng điện ảnh cổ điển thập niên 50: ánh sáng ven sắc lạnh, bóng tối sâu hút hồn & hạt bạc tinh tế.",
         "Chân dung ánh sáng gắt, chụp đêm, bóng đổ kiến trúc, café tối",
         ["#EDEDED","#ADADAD","#636363","#292929","#0C0C0C"],
         gray=True, exp=-0.10, con=30, hi=-38, sh=8, wh=8, bl=-22,
         curve=[(0,10),(48,34),(128,122),(200,210),(255,246)],
         gm={"Red":12,"Orange":8,"Yellow":6,"Green":-12,"Aqua":-14,"Blue":-24,"Purple":-12,"Magenta":-8},
         sh_h=210, sh_s=4, blend=55, sharp=9, grain=32, g_sz=28, g_fr=58, vig=-18),
]


# ---------------------------------------------------------------------------
# Expand each of the 88 Master Looks into 3 Curated Lighting/Mood Editions
# ---------------------------------------------------------------------------
EDITION_PROFILES = {
    "film": [
        ("I", "Signature", "sig", "Bản chuẩn đặc trưng cân bằng hoàn hảo cho mọi ánh sáng.", {}),
        ("II", "Soft Matte", "matte", "Phiên bản mờ film dịu nhẹ, nâng bóng & highlight mềm (hợp nắng gắt / ngược sáng).",
         {"exp": 0.12, "con": -8, "hi": -10, "sh": 10, "bl": 4, "grain": 6, "lift": 6}),
        ("III", "Deep Pushed", "deep", "Phiên bản đẩy lực (+1 stop contrast), đen sâu & màu đậm cá tính hơn.",
         {"exp": -0.08, "con": 10, "sh": -6, "bl": -8, "cg_s": 4, "vig": -4}),
    ],
    "portrait": [
        ("I", "Signature", "sig", "Bản chuẩn tôn da tự nhiên, cân bằng sáng-tối hài hòa.", {}),
        ("II", "Bright Airy", "airy", "Phiên bản sáng trong hơn (+Light), bóng thoáng & da mịn rạng rỡ.",
         {"exp": 0.18, "con": -8, "hi": -8, "sh": 12, "oL": 4, "lift": 4}),
        ("III", "Warm Moody", "moody", "Phiên bản ấm sâu giàu khối ánh sáng & highlight vàng dịu.",
         {"exp": -0.08, "con": 10, "bl": -6, "hi_s": 5, "vig": -5}),
    ],
    "cinema": [
        ("I", "Signature", "sig", "Bản màu điện ảnh chuẩn rạp cân bằng nhất.", {}),
        ("II", "Soft Haze", "haze", "Phiên bản ánh sáng mềm mơ màng, giảm gắt highlight & nâng nhẹ bóng mờ.",
         {"exp": 0.10, "con": -10, "hi": -10, "sh": 10, "clar": -4, "lift": 6}),
        ("III", "Deep IMAX", "imax", "Phiên bản tương phản điện ảnh mạnh, đen sâu & tách màu đậm nét hơn.",
         {"exp": -0.08, "con": 10, "bl": -6, "deh": 4, "cg_s": 5, "vig": -4}),
    ],
    "travel": [
        ("I", "Signature", "sig", "Bản chuẩn cân bằng màu sắc & chi tiết chân thực.", {}),
        ("II", "Bright Clean", "clean", "Phiên bản sáng thoáng hơn (hợp ngày nhiều mây, chụp trong nhà / bóng râm).",
         {"exp": 0.16, "con": -6, "sh": 10, "wh": 4, "bl": 4}),
        ("III", "Vivid Punch", "punch", "Phiên bản tăng lực nổi khối, cứu mây trời & tăng độ trong sắc nét.",
         {"exp": -0.05, "con": 10, "hi": -10, "bl": -6, "tex": 4, "deh": 4, "vib": 4}),
    ],
    "bw": [
        ("I", "Signature", "sig", "Bản đen trắng chuẩn mực giàu chuyển sắc xám.", {}),
        ("II", "High Contrast", "hc", "Phiên bản tương phản mạnh, đen sâu kịch tính & trắng nổi bật.",
         {"con": 12, "wh": 6, "bl": -8, "vig": -4}),
        ("III", "Soft Silver Matte", "matte", "Phiên bản xám bạc mờ cổ điển, tương phản dịu nhẹ đầy tự sự.",
         {"exp": 0.08, "con": -12, "sh": 10, "lift": 8}),
    ],
}


def apply_curve_lift(pts, lift):
    if not lift:
        return list(pts)
    out = []
    for i, (x, y) in enumerate(pts):
        if i == 0:
            ny = clamp(y + lift, 0, 32)
        elif x < 100:
            ny = clamp(y + int(lift * 0.5), 0, 255)
        elif i == len(pts) - 1:
            ny = clamp(y - int(lift * 0.4), 220, 255)
        else:
            ny = y
        out.append((x, ny))
    # Ensure monotonicity
    for i in range(1, len(out)):
        if out[i][1] < out[i - 1][1]:
            out[i] = (out[i][0], out[i - 1][1])
    return out


def expand_creative_presets() -> list[dict]:
    from vi_names import VI_THEMES, VI_EDITIONS, VI_LOOKS
    expanded = []
    per_theme_idx = {}
    for base in MASTER_LOOKS:
        t_id, _old_group, _old_folder, mode = THEME_MAP[base["t_id"]]
        group_name, folder_name = VI_THEMES[t_id]
        vi_base_name, vi_base_slug = VI_LOOKS[base["base_slug"]]
        editions = EDITION_PROFILES[mode]
        vi_eds = VI_EDITIONS[mode]
        for (roman_old, _ed_old, _slug_old, ed_desc, delta), (roman, ed_label, ed_slug) in zip(editions, vi_eds):
            idx = per_theme_idx.get(t_id, 0) + 1
            per_theme_idx[t_id] = idx
            p = copy.deepcopy(base)
            p["group"] = group_name
            p["folder"] = folder_name
            p["sort"] = f"{idx:02d}"
            p["name"] = f"{idx:02d} {vi_base_name} — {ed_label}"
            p["slug"] = f"{idx:02d}_{vi_base_slug}_{ed_slug}"
            p["desc"] = f"{base['desc']} ({ed_desc})"
            p["edition"] = ed_label

            # Apply curated deltas safely
            p["exposure"] = round(clamp(p["exposure"] + delta.get("exp", 0.0), -1.0, 1.0), 2)
            p["contrast"] = int(clamp(p["contrast"] + delta.get("con", 0), -40, 45))
            p["highlights"] = int(clamp(p["highlights"] + delta.get("hi", 0), -80, 30))
            p["shadows"] = int(clamp(p["shadows"] + delta.get("sh", 0), -30, 65))
            p["whites"] = int(clamp(p["whites"] + delta.get("wh", 0), -40, 30))
            p["blacks"] = int(clamp(p["blacks"] + delta.get("bl", 0), -30, 25))
            p["texture"] = int(clamp(p["texture"] + delta.get("tex", 0), -15, 20))
            p["clarity"] = int(clamp(p["clarity"] + delta.get("clar", 0), -15, 16))
            p["dehaze"] = int(clamp(p["dehaze"] + delta.get("deh", 0), -15, 16))
            p["vibrance"] = int(clamp(p["vibrance"] + delta.get("vib", 0), -20, 20))
            p["vignette"] = int(clamp(p["vignette"] + delta.get("vig", 0), -24, 0))

            if delta.get("cg_s") and p["cg_sh_s"] > 0:
                p["cg_sh_s"] = int(clamp(p["cg_sh_s"] + delta["cg_s"], 0, 28))
            if delta.get("hi_s"):
                if p["cg_hi_h"] == 0:
                    p["cg_hi_h"] = 42
                p["cg_hi_s"] = int(clamp(p["cg_hi_s"] + delta["hi_s"], 0, 24))
            if delta.get("oL") and not p["grayscale"]:
                p["hsl_l"]["Orange"] = int(clamp(p["hsl_l"].get("Orange", 0) + delta["oL"], -30, 30))
            if delta.get("grain") and p["grain_amt"] > 0:
                p["grain_amt"] = int(clamp(p["grain_amt"] + delta["grain"], 0, 60))
            if delta.get("lift"):
                p["curve_rgb"] = apply_curve_lift(p["curve_rgb"], delta["lift"])
                # Prevent double-fade muddy shadow wash
                if p["curve_rgb"][0][1] >= 14 and p["blacks"] > 4:
                    p["blacks"] = 0

            # Enforce hard color-science safety invariants:
            # 1. Grain vs Sharpness rule
            if p["grain_amt"] > 0:
                p["sharpness"] = min(p["sharpness"], 10)
            # 2. Vibrance-Saturation gap <= 8
            if abs(p["vibrance"] - p["saturation"]) > 8:
                if p["vibrance"] > p["saturation"]:
                    p["saturation"] = p["vibrance"] - 8
                else:
                    p["vibrance"] = p["saturation"] - 8
            # 3. HSL saturation caps +-60
            for ch in list(p["hsl_s"].keys()):
                p["hsl_s"][ch] = int(clamp(p["hsl_s"][ch], -60, 60))

            expanded.append(p)
    return expanded


# ---------------------------------------------------------------------------
# GROUP 15: 36 STACKABLE DEVICE, CAMERA, DRONE & LIGHTING TOOLKITS
# ---------------------------------------------------------------------------
def dev_kit(num, name, slug, desc, best, pal, attrs, key=""):
    from vi_names import VI_THEMES, VI_DEVICES
    dkey = key or slug.lower()
    vi_group, vi_folder = VI_THEMES["15"]
    vi_name, vi_slug = VI_DEVICES[dkey]
    return {
        "t_id": "15",
        "group": vi_group,
        "folder": vi_folder,
        "sort": f"{num:02d}",
        "name": f"{num:02d} {vi_name}",
        "slug": f"{num:02d}_{vi_slug}",
        "stackable": True,
        "device_key": dkey,
        "desc": f"[Cộng dồn] {desc}",
        "best_for": best,
        "palette": pal,
        "attrs": attrs,
    }


DEVICE_TOOLKITS = [
    # --- Cameras (14) ---
    dev_kit(1, "Sony Alpha — Fix Green-Yellow Skin", "Dev_Sony_Fix_Skin",
            "Khử ám xanh-vàng trên da đặc trưng của Sony A7III/A7IV/A7C/A6400/ZV-E10, kéo da hồng ấm tự nhiên.",
            "Sony Alpha RAW/JPEG — bấm cộng dồn với mọi màu",
            ["#F0C4A8","#D48B6E","#6B7D65","#486E8A","#22252A"],
            {"crs:ShadowTint":"+4","crs:RedHue":"+6","crs:RedSaturation":"+4","crs:GreenHue":"+8","crs:GreenSaturation":"-8","crs:BlueHue":"-6","crs:BlueSaturation":"+4"}, "sony"),
    dev_kit(2, "Sony S-Log / Flat Picture — Quick Base", "Dev_Sony_Flat_Base",
            "Kéo lực tương phản & sắc nét nền cho ảnh chụp Picture Profile phẳng / RAW thiếu tương phản của Sony.",
            "Sony RAW / PP phẳng ngoài trời",
            ["#E8D5C4","#C48E72","#5A7564","#3F688A","#1B2026"],
            {"crs:ShadowTint":"+3","crs:RedHue":"+5","crs:GreenSaturation":"-6","crs:Dehaze":"+6","crs:Texture":"+6","crs:Sharpness":"24","crs:SharpenEdgeMasking":"25"}, "sony_flat"),
    dev_kit(3, "Canon EOS R — Classic Warm Skin", "Dev_Canon_EOS_R",
            "Tối ưu Canon mirrorless (R5/R6/R8/R10/RP): giữ da hồng ấm đặc trưng, giảm nhẹ đỏ tím gắt.",
            "Canon EOS R-series RAW (.CR3) & JPEG",
            ["#F2C9B8","#D97F6B","#5E7D5E","#466F96","#241E1E"],
            {"crs:ShadowTint":"-2","crs:RedHue":"+4","crs:RedSaturation":"+4","crs:GreenHue":"+2","crs:GreenSaturation":"-4","crs:BlueHue":"-4","crs:BlueSaturation":"+4"}, "canon"),
    dev_kit(4, "Canon Classic DSLR — 5D/6D Tone", "Dev_Canon_DSLR_5D",
            "Cân chỉnh cho cảm biến Canon DSLR (5DIII/5DIV/6D/80D): độ sâu shadow sạch & giảm nhiễu màu vùng tối.",
            "Canon DSLR RAW (.CR2) & JPEG",
            ["#EED0BE","#CF8A72","#637A63","#4B6D8C","#211C1C"],
            {"crs:ShadowTint":"-2","crs:RedHue":"+3","crs:BlueHue":"-3","crs:LuminanceSmoothing":"10","crs:ColorNoiseReduction":"25","crs:Sharpness":"24","crs:SharpenEdgeMasking":"25"}, "canon_dslr"),
    dev_kit(5, "Fujifilm X-Trans — Anti-Worm Detail", "Dev_Fuji_XTrans_Detail",
            "Trị lỗi sắc nét 'giun' đặc trưng của Lightroom trên cảm biến Fujifilm X-Trans (X-T4/X-T5/X100VI/X-S20).",
            "Mọi máy ảnh Fujifilm X-Trans RAW (.RAF)",
            ["#DFD8CC","#A68068","#4A6B5C","#426378","#1C2422"],
            {"crs:Sharpness":"22","crs:SharpenRadius":"+0.8","crs:SharpenDetail":"50","crs:SharpenEdgeMasking":"35","crs:LuminanceSmoothing":"8","crs:ColorNoiseReduction":"20","crs:RedHue":"+2","crs:BlueHue":"-3"}, "fuji"),
    dev_kit(6, "Fujifilm Bayer / GFX — Crisp Clean", "Dev_Fuji_Bayer_GFX",
            "Tối ưu sắc nét & chuyển sắc mềm cho cảm biến Fujifilm GFX Medium Format & dòng X-T200/X-A.",
            "Fujifilm GFX & Fujifilm Bayer RAW/JPEG",
            ["#EAE5DC","#B8947C","#567568","#496C82","#1E2424"],
            {"crs:Sharpness":"28","crs:SharpenRadius":"+1.0","crs:SharpenDetail":"30","crs:SharpenEdgeMasking":"25","crs:Texture":"+4","crs:RedHue":"+2"}, "fuji_gfx"),
    dev_kit(7, "Nikon Z Mirrorless — Natural Warm", "Dev_Nikon_Z_Warm",
            "Cân bằng shadow hơi ám lạnh-xanh trên Nikon Z (Z6/Z7/Z8/Zf/Z50), tôn da ấm & bầu trời sâu.",
            "Nikon Z RAW (.NEF) & JPEG",
            ["#EBD2B7","#C48A64","#55785E","#34628F","#1B2229"],
            {"crs:ShadowTint":"+3","crs:RedHue":"+4","crs:RedSaturation":"+3","crs:GreenHue":"+4","crs:GreenSaturation":"-6","crs:BlueHue":"-6","crs:BlueSaturation":"+6"}, "nikon"),
    dev_kit(8, "Nikon DSLR — D750/D850 Clean", "Dev_Nikon_DSLR",
            "Khử nhẹ ám vàng-xanh trên Nikon DSLR (D750/D810/D850/D7500), giữ dải tương phản động đặc trưng.",
            "Nikon DSLR RAW (.NEF)",
            ["#E8CEB2","#BF8862","#58755C","#3B668F","#1D2229"],
            {"crs:ShadowTint":"+4","crs:RedHue":"+5","crs:GreenHue":"+6","crs:GreenSaturation":"-8","crs:BlueHue":"-5","crs:Sharpness":"24","crs:SharpenEdgeMasking":"25"}, "nikon_dslr"),
    dev_kit(9, "Leica M/Q/SL — Optical Micro-Contrast", "Dev_Leica_Optical",
            "Tôn chất quang học ống kính Leica: micro-contrast tinh tế, tối góc quang học tự nhiên, sắc nét sạch.",
            "Leica Q2/Q3, M10/M11, SL2/SL3",
            ["#E5E0D8","#A68B72","#59635B","#455663","#181A1C"],
            {"crs:Texture":"+8","crs:Sharpness":"24","crs:SharpenRadius":"+0.9","crs:SharpenDetail":"35","crs:SharpenEdgeMasking":"25","crs:PostCropVignetteAmount":"-10","crs:PostCropVignetteMidpoint":"45","crs:PostCropVignetteFeather":"65","crs:PostCropVignetteStyle":"1"}, "leica"),
    dev_kit(10, "Ricoh GR III/IIIx — Street Snap", "Dev_Ricoh_GR_Street",
            "Độ nét gọn sắc của ống kính 28mm/40mm Ricoh GR kết hợp tối góc nhẹ đậm chất nhiếp ảnh đường phố.",
            "Ricoh GR III / GR IIIx RAW (.DNG) & JPEG",
            ["#E3DDD3","#A8856B","#52635A","#415666","#16181A"],
            {"crs:Texture":"+8","crs:Clarity2012":"+4","crs:Sharpness":"26","crs:SharpenRadius":"+0.9","crs:SharpenEdgeMasking":"25","crs:PostCropVignetteAmount":"-12","crs:PostCropVignetteMidpoint":"45","crs:PostCropVignetteFeather":"65","crs:PostCropVignetteStyle":"1"}, "ricoh"),
    dev_kit(11, "Panasonic Lumix — Clean Skin & Roll", "Dev_Panasonic_Lumix",
            "Tối ưu Lumix S5II/S9/GH6/GH7: cân chỉnh màu da tự nhiên, giảm nhẹ độ bão hòa đỏ và làm mượt chuyển sắc.",
            "Panasonic Lumix RAW (.RW2) & JPEG",
            ["#EDE0D2","#CFA082","#5B7864","#486B8A","#1F2329"],
            {"crs:ShadowTint":"+2","crs:RedHue":"+3","crs:RedSaturation":"-4","crs:GreenHue":"+4","crs:GreenSaturation":"-4","crs:BlueHue":"-4","crs:Sharpness":"22","crs:SharpenEdgeMasking":"25"}, "lumix"),
    dev_kit(12, "Olympus / OM System — M4/3 Clean", "Dev_Olympus_OM_M43",
            "Tối ưu cảm biến Micro Four Thirds (OM-1/OM-5/E-M10): khử nhiễu mịn vùng tối, giữ màu xanh Olympus trong.",
            "Olympus / OM System RAW (.ORF)",
            ["#E8EDF0","#C9A286","#547A65","#386B9E","#1B232B"],
            {"crs:Sharpness":"24","crs:SharpenRadius":"+0.9","crs:SharpenEdgeMasking":"35","crs:LuminanceSmoothing":"14","crs:LuminanceNoiseReductionDetail":"55","crs:ColorNoiseReduction":"25","crs:RedHue":"+2"}, "olympus"),
    dev_kit(13, "Hasselblad / Medium Format — Silky", "Dev_Medium_Format",
            "Tôn dải màu 16-bit & chuyển sắc siêu mượt cho máy ảnh Medium Format, không ép nét gắt.",
            "Hasselblad X2D / Phase One / Medium Format RAW",
            ["#F0ECE6","#CCA88E","#627869","#4D6D8A","#1C1F22"],
            {"crs:Sharpness":"18","crs:SharpenRadius":"+0.8","crs:SharpenDetail":"35","crs:SharpenEdgeMasking":"30","crs:Texture":"+4","crs:ColorNoiseReduction":"15"}, "hasselblad"),
    dev_kit(14, "Compact / Vintage CCD — Clean Detail", "Dev_Vintage_Compact",
            "Cân bằng file JPEG từ máy ảnh du lịch compact / máy kỹ thuật số đời cũ: khử nhiễu màu & giữ nét gọn.",
            "Canon G7X, Sony RX100, Canon IXUS, máy ảnh compact",
            ["#EAE4DA","#C99E80","#607A68","#4E7291","#212429"],
            {"crs:Sharpness":"14","crs:SharpenEdgeMasking":"40","crs:LuminanceSmoothing":"14","crs:ColorNoiseReduction":"28","crs:Texture":"-4"}, "compact"),

    # --- Smartphones (10) ---
    dev_kit(15, "iPhone ProRAW — Natural DSLR Look", "Dev_iPhone_ProRAW",
            "Tối ưu ảnh Apple ProRAW (iPhone 13–17 Pro): khử nét số dư thừa, giữ dải sáng cực mượt như máy ảnh full-frame.",
            "iPhone Apple ProRAW (.DNG)",
            ["#EEEAE3","#CCA88E","#698073","#587B99","#22262A"],
            {"crs:Texture":"-6","crs:Clarity2012":"-4","crs:Sharpness":"8","crs:SharpenRadius":"+1.0","crs:SharpenDetail":"20","crs:SharpenEdgeMasking":"35","crs:LuminanceSmoothing":"8","crs:RedHue":"+2","crs:GreenSaturation":"-4"}, "iphone_raw"),
    dev_kit(16, "iPhone HEIC / JPEG — Anti-HDR Soft", "Dev_iPhone_HEIC_AntiHDR",
            "Khử độ nét quá gắt & hiệu ứng Smart HDR phẳng lì trên ảnh thường của iPhone, trả lại khối bóng tự nhiên.",
            "iPhone chụp thường (HEIC / JPEG)",
            ["#EBE6DF","#C9A58B","#6B8074","#5B7D99","#24272B"],
            {"crs:Texture":"-8","crs:Clarity2012":"-6","crs:Sharpness":"4","crs:SharpenRadius":"+1.0","crs:SharpenDetail":"15","crs:SharpenEdgeMasking":"40","crs:LuminanceSmoothing":"10","crs:RedHue":"+2","crs:GreenSaturation":"-6"}, "iphone"),
    dev_kit(17, "iPhone Night Mode — Clean Smooth", "Dev_iPhone_Night_Clean",
            "Khử nhiễu bệt & làm dịu độ nét gai trên ảnh chụp chế độ Đêm (Night Mode) của iPhone.",
            "iPhone chụp đêm / thiếu sáng",
            ["#DDD0BE","#99867B","#506473","#2E4052","#131822"],
            {"crs:Texture":"-6","crs:Sharpness":"8","crs:SharpenEdgeMasking":"50","crs:LuminanceSmoothing":"24","crs:LuminanceNoiseReductionDetail":"55","crs:ColorNoiseReduction":"30"}, "iphone_night"),
    dev_kit(18, "Samsung Galaxy Ultra — Tame Neon", "Dev_Samsung_Tame_Neon",
            "Hạ xanh lá neon, xanh trời gắt & độ nét quá tay trên Samsung Galaxy S23–S26 Ultra để ảnh sang và thật hơn.",
            "Samsung Galaxy S-series / Z-series (JPEG)",
            ["#EAE5DC","#C79E82","#637A65","#4D7396","#232629"],
            {"crs:Texture":"-6","crs:Clarity2012":"-4","crs:Sharpness":"6","crs:SharpenEdgeMasking":"35","crs:RedSaturation":"-6","crs:GreenSaturation":"-14","crs:BlueSaturation":"-10"}, "samsung"),
    dev_kit(19, "Samsung Expert RAW — Balanced Base", "Dev_Samsung_ExpertRAW",
            "Cân bằng file Samsung Expert RAW 16-bit: khử nhẹ độ rực kênh xanh-đỏ & giữ độ mịn chi tiết cao.",
            "Samsung Expert RAW (.DNG)",
            ["#EDE8E0","#CBA288","#617A68","#4E7596","#212529"],
            {"crs:Texture":"-4","crs:Sharpness":"12","crs:SharpenEdgeMasking":"35","crs:LuminanceSmoothing":"10","crs:GreenSaturation":"-8","crs:BlueSaturation":"-6"}, "samsung_raw"),
    dev_kit(20, "Xiaomi Leica Vibrant — Smooth Fix", "Dev_Xiaomi_Leica_Vibrant",
            "Cân bằng chế độ Xiaomi Leica Vibrant: giảm đỏ rực & tương phản gắt, trả lại dải chuyển mịn màng.",
            "Xiaomi 13/14/15/16 Ultra (Leica Vibrant)",
            ["#E8E2D8","#C48A74","#5B7363","#4B6982","#1F2124"],
            {"crs:Texture":"-4","crs:Sharpness":"8","crs:SharpenEdgeMasking":"35","crs:LuminanceSmoothing":"8","crs:RedSaturation":"-8","crs:GreenHue":"+4","crs:BlueSaturation":"-6"}, "xiaomi"),
    dev_kit(21, "Xiaomi Leica Authentic — Lift Base", "Dev_Xiaomi_Leica_Auth",
            "Mở nhẹ độ chi tiết vùng tối & cân bằng tối góc mạnh trên chế độ Xiaomi Leica Authentic.",
            "Xiaomi 13/14/15/16 Ultra (Leica Authentic)",
            ["#E5DFD5","#BF8E76","#5A7060","#4A667D","#1D2024"],
            {"crs:Sharpness":"10","crs:SharpenEdgeMasking":"35","crs:LuminanceSmoothing":"10","crs:RedSaturation":"-4","crs:PostCropVignetteAmount":"+6"}, "xiaomi_auth"),
    dev_kit(22, "Oppo Hasselblad — Smooth Natural", "Dev_Oppo_Hasselblad",
            "Tinh chỉnh cho Oppo Find X (Hasselblad): mượt chuyển sáng-tối, giữ da tự nhiên không quá hồng.",
            "Oppo Find X6/X7/X8/X9 Pro & Ultra",
            ["#EDE5DC","#CF9E88","#5E7A69","#4B6E8C","#212429"],
            {"crs:Texture":"-5","crs:Sharpness":"6","crs:SharpenEdgeMasking":"38","crs:LuminanceSmoothing":"8","crs:RedHue":"+3","crs:RedSaturation":"-5","crs:GreenSaturation":"-6"}, "oppo"),
    dev_kit(23, "Vivo Zeiss / Huawei XMAGE — Balance", "Dev_Vivo_Huawei_Balance",
            "Cân bằng độ sắc nét AI và màu sắc đậm trên Vivo X-series Zeiss & Huawei Pura/Mate XMAGE.",
            "Vivo X100/X200 Pro/Ultra, Huawei Pura/Mate",
            ["#EBE4DC","#C99982","#5E7868","#486E8C","#1F2329"],
            {"crs:Texture":"-6","crs:Clarity2012":"-4","crs:Sharpness":"6","crs:SharpenEdgeMasking":"38","crs:RedSaturation":"-6","crs:BlueSaturation":"-6"}, "vivo"),
    dev_kit(24, "Google Pixel — Warm Up Cool HDR+", "Dev_Google_Pixel_HDR",
            "Làm ấm vùng bóng hơi lạnh & tương phản mạnh của thuật toán HDR+ trên Google Pixel để da và cảnh tự nhiên hơn.",
            "Google Pixel 7/8/9/10 Pro (JPEG & RAW)",
            ["#EDE2D5","#CFA082","#657B6D","#54748F","#24272B"],
            {"crs:Texture":"-6","crs:Clarity2012":"-6","crs:Sharpness":"6","crs:ShadowTint":"+3","crs:RedHue":"+3","crs:RedSaturation":"+5","crs:BlueSaturation":"-6"}, "pixel"),

    # --- Drones & Action Cams (4) ---
    dev_kit(25, "DJI Drone — Natural Sky & Anti-Sharp", "Dev_DJI_Drone_Fix",
            "Dành riêng cho Flycam DJI (Mini 4 Pro / Air 3 / Mavic 3): giảm nét số gắt, khử xanh lá giả, trời trong.",
            "DJI Flycam DNG & JPEG",
            ["#DFEBF2","#C7A37E","#527858","#326CA6","#1D2A36"],
            {"crs:Texture":"-4","crs:Dehaze":"+6","crs:Sharpness":"12","crs:SharpenEdgeMasking":"35","crs:LuminanceSmoothing":"12","crs:GreenHue":"+4","crs:GreenSaturation":"-10","crs:BlueHue":"-4"}, "dji"),
    dev_kit(26, "DJI Osmo Pocket 3 — Clean Skin Tone", "Dev_DJI_Pocket3_Skin",
            "Khử ám vàng-xanh nhẹ của cảm biến 1-inch Osmo Pocket 3 / Action 5 Pro, giúp da mịn sáng hơn.",
            "DJI Osmo Pocket 3 / Osmo Action",
            ["#EFE0D0","#D19A7C","#5C7A65","#476E8F","#21262B"],
            {"crs:ShadowTint":"+3","crs:RedHue":"+4","crs:GreenHue":"+6","crs:GreenSaturation":"-8","crs:Texture":"-4","crs:Sharpness":"12"}, "pocket3"),
    dev_kit(27, "GoPro Hero — Tame Wide Contrast", "Dev_GoPro_Tame",
            "Làm dịu tương phản gắt & màu quá rực trên GoPro Hero để ảnh phượt, biển, thể thao tự nhiên như máy ảnh.",
            "GoPro Hero 10/11/12/13",
            ["#E6EEF2","#D49B74","#4D7D6E","#2D78A8","#1A252E"],
            {"crs:Texture":"-6","crs:Clarity2012":"-4","crs:Sharpness":"8","crs:SharpenEdgeMasking":"35","crs:RedSaturation":"-8","crs:GreenSaturation":"-12","crs:BlueSaturation":"-8"}, "gopro"),
    dev_kit(28, "Insta360 Ace / X4 — Clean Balance", "Dev_Insta360_Balance",
            "Giảm độ nét viền số & cân bằng dải màu xanh-cam cho ảnh chụp từ Insta360 Ace Pro & X3/X4.",
            "Insta360 Ace Pro / X3 / X4",
            ["#E8EFF2","#CF9C7A","#547A6C","#3673A3","#1C252E"],
            {"crs:Texture":"-6","crs:Sharpness":"8","crs:SharpenEdgeMasking":"38","crs:LuminanceSmoothing":"10","crs:GreenSaturation":"-8","crs:BlueSaturation":"-6"}, "insta360"),

    # --- Universal Pro Lighting & Finishing Fixes (8) ---
    dev_kit(29, "Fix: Low-Light Clean Denoise", "Fix_LowLight_Denoise",
            "Khử nhiễu thông minh cho ảnh điện thoại/máy ảnh chụp thiếu sáng ISO cao mà vẫn giữ cạnh sắc sạch.",
            "Ảnh chụp đêm, quán tối, concert, ISO cao",
            ["#D8C8B4","#8A7B72","#4E606E","#2C3B4A","#121720"],
            {"crs:Sharpness":"12","crs:SharpenRadius":"+1.0","crs:SharpenDetail":"20","crs:SharpenEdgeMasking":"50","crs:LuminanceSmoothing":"28","crs:LuminanceNoiseReductionDetail":"55","crs:LuminanceNoiseReductionContrast":"10","crs:ColorNoiseReduction":"32","crs:ColorNoiseReductionDetail":"50","crs:ColorNoiseReductionSmoothness":"50"}, "lowlight"),
    dev_kit(30, "Fix: Harsh Noon Sun Softener", "Fix_Harsh_Noon_Sun",
            "Làm mềm ảnh chụp giữa trưa nắng gắt 11h–14h: hạ nét gắt, giảm Clarity để bóng đổ trên mặt dịu mắt hơn.",
            "Ảnh chụp giữa trưa nắng gắt, bóng đổ cứng",
            ["#F5EFE4","#D9B496","#6E826E","#688EA8","#2D3033"],
            {"crs:Texture":"-6","crs:Clarity2012":"-8","crs:Dehaze":"-4","crs:Sharpness":"14"}, "noon"),
    dev_kit(31, "Fix: Overcast Day Warm Rescue", "Fix_Overcast_Warm",
            "Khử cảm giác xám lạnh buồn tẻ của ảnh chụp ngày nhiều mây âm u bằng calibration ấm nhẹ & thêm độ trong.",
            "Ảnh chụp ngày mây mù, trời xám không nắng",
            ["#EDE3D5","#CCA080","#637A68","#587894","#26292E"],
            {"crs:ShadowTint":"+3","crs:RedHue":"+3","crs:RedSaturation":"+6","crs:BlueSaturation":"-6","crs:Dehaze":"+6","crs:Texture":"+4"}, "overcast"),
    dev_kit(32, "Fix: Indoor Tungsten Yellow Tame", "Fix_Indoor_Tungsten",
            "Hạ sắc vàng cam quá nồng khi chụp dưới đèn sợi đốt/đèn vàng trong quán ăn, nhà hàng, phòng ngủ.",
            "Ảnh trong nhà bị ám đèn vàng nặng",
            ["#F0E8DE","#C9A68B","#6E7A6A","#5E7A94","#262422"],
            {"crs:RedSaturation":"-8","crs:GreenSaturation":"-6","crs:BlueSaturation":"+6","crs:ShadowTint":"-2"}, "tungsten"),
    dev_kit(33, "Fix: Fluorescent Green Cast", "Fix_Fluorescent_Green",
            "Khử ám xanh lá tái mặt khi chụp dưới đèn tuýp văn phòng, siêu thị, hầm gửi xe hoặc tán cây rậm.",
            "Chụp dưới đèn huỳnh quang hoặc dưới tán cây xanh",
            ["#F2E2DC","#D49E94","#6A786D","#5A738C","#262426"],
            {"crs:ShadowTint":"+8","crs:GreenHue":"+8","crs:GreenSaturation":"-12","crs:RedHue":"+2"}, "fluorescent"),
    dev_kit(34, "Fix: Soft Skin & Dreamy Bloom", "Fix_Soft_Skin_Bloom",
            "Tạo hiệu ứng filter Black Pro-Mist nhẹ: làm mềm kết cấu da và quầng sáng dịu mà không làm mờ mắt.",
            "Chân dung cận mặt, ảnh đêm có đèn, ảnh cưới lãng mạn",
            ["#F7ECE6","#E3BDA8","#85948A","#8AA4B8","#333030"],
            {"crs:Texture":"-8","crs:Clarity2012":"-10","crs:Dehaze":"-6","crs:Sharpness":"12","crs:SharpenEdgeMasking":"45"}, "bloom"),
    dev_kit(35, "Fix: Analog Film Grain Overlay", "Fix_Film_Grain_Add",
            "Thêm lớp hạt film 35mm hữu cơ (kèm tự động hạ Sharpness về 10 để hạt không bị gai) lên bất kỳ preset nào.",
            "Bấm cộng dồn khi muốn thêm chất hạt film lên preset sạch",
            ["#E8E3DC","#B8B0A6","#7A756E","#45423E","#1C1B19"],
            {"crs:Sharpness":"10","crs:GrainAmount":"28","crs:GrainSize":"26","crs:GrainFrequency":"48"}, "grain"),
    dev_kit(36, "Fix: Flat RAW Quick Punch", "Fix_Flat_RAW_Punch",
            "Thêm lực trong trẻo & sắc nét tinh gọn tức thì cho các file RAW phẳng, hơi đục hoặc chụp ngược sáng.",
            "Ảnh RAW bị phẳng màu, ngược sáng, sương mù nhẹ",
            ["#F2F2F2","#B8A99A","#687A6E","#4A6B8A","#16181C"],
            {"crs:Texture":"+6","crs:Dehaze":"+8","crs:Sharpness":"28","crs:SharpenRadius":"+1.0","crs:SharpenDetail":"30","crs:SharpenEdgeMasking":"30","crs:ColorNoiseReduction":"25"}, "raw_punch"),
]


# ---------------------------------------------------------------------------
# XMP Generation & Validation
# ---------------------------------------------------------------------------
def render_curve_xml(tag: str, points: list[tuple[int, int]]) -> str:
    items = "\n".join(f"     <rdf:li>{x}, {y}</rdf:li>" for x, y in points)
    return f"   <{tag}>\n    <rdf:Seq>\n{items}\n    </rdf:Seq>\n   </{tag}>"


def generate_xmp(p: dict) -> str:
    uid = make_uuid(p["group"], p["slug"])
    is_stackable = p.get("stackable", False)
    is_gray = p.get("grayscale", False)

    attrs: list[tuple[str, str]] = [
        ("xmlns:crs", "http://ns.adobe.com/camera-raw-settings/1.0/"),
        ("crs:PresetType", "Normal"),
        ("crs:Cluster", ""),
        ("crs:UUID", uid),
        ("crs:SupportsAmount", "True"),
        ("crs:SupportsColor", "True"),
        ("crs:SupportsMonochrome", "True"),
        ("crs:SupportsHighDynamicRange", "True"),
        ("crs:SupportsNormalDynamicRange", "True"),
        ("crs:SupportsSceneReferred", "True"),
        ("crs:SupportsOutputReferred", "True"),
        ("crs:RequiresRGBTables", "False"),
        ("crs:CameraModelRestriction", ""),
        ("crs:Copyright", "Lumina Studio Mega Collection v3.0"),
        ("crs:ContactInfo", ""),
        ("crs:Version", "16.0"),
        ("crs:ProcessVersion", "15.4"),
    ]

    if is_stackable:
        for k, v in p["attrs"].items():
            attrs.append((k, str(v)))
        attrs.append(("crs:HasSettings", "True"))
    else:
        hsl_h = p.get("hsl_h", {})
        hsl_s = p.get("hsl_s", {})
        hsl_l = p.get("hsl_l", {})
        gm = p.get("gray_mixer", {})
        grain_amt = p.get("grain_amt", 0)
        sharpness = p.get("sharpness", 20)
        vignette = p.get("vignette", 0)

        attrs.extend([
            ("crs:Exposure2012", fmt_signed(p.get("exposure", 0.0), is_float=True)),
            ("crs:Contrast2012", fmt_signed(p.get("contrast", 0))),
            ("crs:Highlights2012", fmt_signed(p.get("highlights", 0))),
            ("crs:Shadows2012", fmt_signed(p.get("shadows", 0))),
            ("crs:Whites2012", fmt_signed(p.get("whites", 0))),
            ("crs:Blacks2012", fmt_signed(p.get("blacks", 0))),
            ("crs:Texture", fmt_signed(p.get("texture", 0))),
            ("crs:Clarity2012", fmt_signed(p.get("clarity", 0))),
            ("crs:Dehaze", fmt_signed(p.get("dehaze", 0))),
            ("crs:Vibrance", fmt_signed(p.get("vibrance", 0))),
            ("crs:Saturation", fmt_signed(p.get("saturation", 0))),
            ("crs:ParametricShadows", "0"),
            ("crs:ParametricDarks", "0"),
            ("crs:ParametricLights", "0"),
            ("crs:ParametricHighlights", "0"),
            ("crs:ParametricShadowSplit", "25"),
            ("crs:ParametricMidtoneSplit", "50"),
            ("crs:ParametricHighlightSplit", "75"),
            ("crs:Sharpness", str(int(sharpness))),
            ("crs:SharpenRadius", "+1.0"),
            ("crs:SharpenDetail", "25"),
            ("crs:SharpenEdgeMasking", "20" if sharpness > 15 else "0"),
            ("crs:LuminanceSmoothing", "0"),
            ("crs:ColorNoiseReduction", "20"),
            ("crs:ConvertToGrayscale", "True" if is_gray else "False"),
        ])

        if is_gray:
            for ch in HSL_CHANNELS:
                attrs.append((f"crs:GrayMixer{ch}", fmt_signed(gm.get(ch, 0))))
        else:
            for ch in HSL_CHANNELS:
                attrs.append((f"crs:HueAdjustment{ch}", fmt_signed(hsl_h.get(ch, 0))))
            for ch in HSL_CHANNELS:
                attrs.append((f"crs:SaturationAdjustment{ch}", fmt_signed(hsl_s.get(ch, 0))))
            for ch in HSL_CHANNELS:
                attrs.append((f"crs:LuminanceAdjustment{ch}", fmt_signed(hsl_l.get(ch, 0))))

        attrs.extend([
            ("crs:SplitToningShadowHue", str(int(p.get("cg_sh_h", 0)))),
            ("crs:SplitToningShadowSaturation", str(int(p.get("cg_sh_s", 0)))),
            ("crs:SplitToningHighlightHue", str(int(p.get("cg_hi_h", 0)))),
            ("crs:SplitToningHighlightSaturation", str(int(p.get("cg_hi_s", 0)))),
            ("crs:SplitToningBalance", fmt_signed(p.get("cg_bal", 0))),
            ("crs:ColorGradeMidtoneHue", str(int(p.get("cg_mid_h", 0)))),
            ("crs:ColorGradeMidtoneSat", str(int(p.get("cg_mid_s", 0)))),
            ("crs:ColorGradeShadowLum", fmt_signed(p.get("cg_sh_l", 0))),
            ("crs:ColorGradeMidtoneLum", fmt_signed(p.get("cg_mid_l", 0))),
            ("crs:ColorGradeHighlightLum", fmt_signed(p.get("cg_hi_l", 0))),
            ("crs:ColorGradeBlending", str(int(p.get("cg_blend", 50)))),
            ("crs:ColorGradeGlobalHue", "0"),
            ("crs:ColorGradeGlobalSat", "0"),
            ("crs:ColorGradeGlobalLum", "0"),
            ("crs:PostCropVignetteAmount", fmt_signed(vignette)),
            ("crs:PostCropVignetteMidpoint", "50"),
            ("crs:PostCropVignetteFeather", "65"),
            ("crs:PostCropVignetteRoundness", "0"),
            ("crs:PostCropVignetteStyle", "1"),
            ("crs:PostCropVignetteHighlightContrast", "0"),
            ("crs:GrainAmount", str(int(grain_amt))),
            ("crs:GrainSize", str(int(p.get("grain_size", 25)))),
            ("crs:GrainFrequency", str(int(p.get("grain_freq", 50)))),
            ("crs:ToneCurveName2012", "Custom" if p.get("curve_rgb", NEUTRAL_CURVE) != NEUTRAL_CURVE else "Linear"),
            ("crs:OverrideLookVignette", "False"),
            ("crs:HasSettings", "True"),
        ])

    attr_lines = "\n".join(f'   {k}="{xml_escape(v)}"' for k, v in attrs)
    body_parts = [
        f'   <crs:Name>\n    <rdf:Alt>\n     <rdf:li xml:lang="x-default">{xml_escape(p["name"])}</rdf:li>\n    </rdf:Alt>\n   </crs:Name>',
        '   <crs:ShortName>\n    <rdf:Alt>\n     <rdf:li xml:lang="x-default"/>\n    </rdf:Alt>\n   </crs:ShortName>',
        f'   <crs:SortName>\n    <rdf:Alt>\n     <rdf:li xml:lang="x-default">{xml_escape(p["sort"])}</rdf:li>\n    </rdf:Alt>\n   </crs:SortName>',
        f'   <crs:Group>\n    <rdf:Alt>\n     <rdf:li xml:lang="x-default">{xml_escape(p["group"])}</rdf:li>\n    </rdf:Alt>\n   </crs:Group>',
        f'   <crs:Description>\n    <rdf:Alt>\n     <rdf:li xml:lang="x-default">{xml_escape(p["desc"])}</rdf:li>\n    </rdf:Alt>\n   </crs:Description>',
    ]
    if not is_stackable:
        body_parts.extend([
            render_curve_xml("crs:ToneCurvePV2012", p.get("curve_rgb", NEUTRAL_CURVE)),
            render_curve_xml("crs:ToneCurvePV2012Red", p.get("curve_r", NEUTRAL_CURVE)),
            render_curve_xml("crs:ToneCurvePV2012Green", p.get("curve_g", NEUTRAL_CURVE)),
            render_curve_xml("crs:ToneCurvePV2012Blue", p.get("curve_b", NEUTRAL_CURVE)),
        ])

    body = "\n".join(body_parts)
    return (
        '<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 7.0-c000 1.000000, 0000/00/00-00:00:00        ">\n'
        ' <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n'
        '  <rdf:Description rdf:about=""\n'
        f'{attr_lines}>\n'
        f'{body}\n'
        '  </rdf:Description>\n'
        ' </rdf:RDF>\n'
        '</x:xmpmeta>\n'
    )


def validate_xmp(path: Path, p: dict, seen_uuids: set[str]) -> list[str]:
    errors = []
    try:
        root = ET.fromstring(path.read_text(encoding="utf-8"))
    except ET.ParseError as exc:
        return [f"{path.name}: XML error: {exc}"]
    ns = {"rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#", "crs": "http://ns.adobe.com/camera-raw-settings/1.0/"}
    desc = root.find(".//rdf:Description", ns)
    if desc is None:
        return [f"{path.name}: missing rdf:Description"]
    cp = "{http://ns.adobe.com/camera-raw-settings/1.0/}"
    uid = desc.attrib.get(f"{cp}UUID", "")
    if len(uid) != 32 or uid in seen_uuids:
        errors.append(f"{path.name}: invalid/dup UUID {uid}")
    seen_uuids.add(uid)
    if desc.attrib.get(f"{cp}ProcessVersion") != "15.4":
        errors.append(f"{path.name}: ProcessVersion != 15.4")
    if desc.attrib.get(f"{cp}SupportsAmount") != "True":
        errors.append(f"{path.name}: SupportsAmount != True")
    if not p.get("stackable", False):
        grain = int(desc.attrib.get(f"{cp}GrainAmount", "0"))
        sharp = int(desc.attrib.get(f"{cp}Sharpness", "0"))
        if grain > 0 and sharp > 10:
            errors.append(f"{path.name}: Grain={grain} with Sharp={sharp}")
        vib = int(desc.attrib.get(f"{cp}Vibrance", "0"))
        sat = int(desc.attrib.get(f"{cp}Saturation", "0"))
        if abs(vib - sat) > 10:
            errors.append(f"{path.name}: |Vib-Sat| > 10")
        for ch in HSL_CHANNELS:
            sv = int(desc.attrib.get(f"{cp}SaturationAdjustment{ch}", "0"))
            if abs(sv) > 60:
                errors.append(f"{path.name}: HSL Sat {ch}={sv}")
        for tag in ["ToneCurvePV2012", "ToneCurvePV2012Red", "ToneCurvePV2012Green", "ToneCurvePV2012Blue"]:
            pts = [tuple(int(x.strip()) for x in li.text.split(",")) for li in desc.findall(f"crs:{tag}/rdf:Seq/rdf:li", ns)]
            if len(pts) < 2:
                errors.append(f"{path.name}: {tag} < 2 pts")
            for i in range(len(pts) - 1):
                if pts[i][0] >= pts[i + 1][0] or pts[i][1] > pts[i + 1][1]:
                    errors.append(f"{path.name}: {tag} non-monotonic {pts}")
    return errors


def format_lut_row(out_path: Path, p: dict, size: int) -> str:
    def cstr(pts):
        return ";".join(f"{x},{y}" for x, y in pts)

    hh = p.get("hsl_h", {})
    hs = p.get("hsl_s", {})
    hl = p.get("hsl_l", {})
    gm = p.get("gray_mixer", {})
    cols = [
        str(out_path),
        p["name"].replace('"', "'"),
        str(size),
        "1" if p.get("grayscale", False) else "0",
        f"{p.get('exposure', 0.0):.4f}",
        str(p.get("contrast", 0)),
        str(p.get("highlights", 0)),
        str(p.get("shadows", 0)),
        str(p.get("whites", 0)),
        str(p.get("blacks", 0)),
        str(p.get("vibrance", 0)),
        str(p.get("saturation", 0)),
        *[str(hh.get(c, 0)) for c in HSL_CHANNELS],
        *[str(hs.get(c, 0)) for c in HSL_CHANNELS],
        *[str(hl.get(c, 0)) for c in HSL_CHANNELS],
        *[str(gm.get(c, 0)) for c in HSL_CHANNELS],
        str(p.get("cg_sh_h", 0)), str(p.get("cg_sh_s", 0)), str(p.get("cg_sh_l", 0)),
        str(p.get("cg_mid_h", 0)), str(p.get("cg_mid_s", 0)), str(p.get("cg_mid_l", 0)),
        str(p.get("cg_hi_h", 0)), str(p.get("cg_hi_s", 0)), str(p.get("cg_hi_l", 0)),
        str(p.get("cg_blend", 50)), str(p.get("cg_bal", 0)),
        cstr(p.get("curve_rgb", NEUTRAL_CURVE)),
        cstr(p.get("curve_r", NEUTRAL_CURVE)),
        cstr(p.get("curve_g", NEUTRAL_CURVE)),
        cstr(p.get("curve_b", NEUTRAL_CURVE)),
    ]
    return "\t".join(cols)


def validate_cube_fast(path: Path, expected_size: int) -> list[str]:
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    if f"LUT_3D_SIZE {expected_size}" not in lines[:10]:
        return [f"{path.name}: missing LUT_3D_SIZE {expected_size}"]
    data_lines = [ln for ln in lines if ln and not ln.startswith(("#", "TITLE", "DOMAIN_", "LUT_3D_SIZE"))]
    if len(data_lines) != expected_size ** 3:
        return [f"{path.name}: expected {expected_size**3} rows, got {len(data_lines)}"]
    # Spot check first, middle, last rows for valid [0,1] bounds
    for idx in (0, len(data_lines) // 2, -1):
        parts = data_lines[idx].split()
        if len(parts) != 3:
            return [f"{path.name}: malformed row"]
        vals = [float(v) for v in parts]
        if any(v < 0.0 or v > 1.0 for v in vals):
            return [f"{path.name}: out of bounds {vals}"]
    return []


def write_guide(all_presets: list[dict], creative_cnt: int) -> Path:
    guide_path = BASE_DIR / "HUONG_DAN_CAI_DAT.md"
    lines = [
        "# Bộ Sưu Tập 300 Preset & 264 LUT Lightroom (Bản Tiếng Việt)",
        "",
        f"Trọn bộ **{len(all_presets)} Preset Lightroom (`.xmp`)** chia thành **15 chủ đề Tiếng Việt** (chuẩn Adobe PV6 `ProcessVersion 15.4`, hỗ trợ thanh kéo cường độ **Amount 0–200%**) và **{creative_cnt} LUT 3D (`.cube`)** đồng bộ màu cho video & Camera Raw (gồm cả bản **17×17×17 siêu nhẹ cho Điện thoại/CapCut** và bản **33×33×33 Chuyên nghiệp cho Premiere/DaVinci/Photoshop**).",
        "",
        "---",
        "",
        "## 1. Hướng dẫn cài đặt chi tiết từng thiết bị",
        "",
        "### A. Cài vào Lightroom trên Máy tính (Windows / macOS) — 30 giây xong cả 300 màu",
        "1. Mở **Adobe Lightroom** (hoặc **Lightroom Classic** → chuyển sang mục **Develop**).",
        "2. Chọn **File → Import Profiles & Presets...** *(hoặc bấm dấu `+` / `...` trong bảng **Presets** → **Import Presets...**)*.",
        "3. Chọn thẳng file **`1_Bo_300_Preset_Lightroom_Tieng_Viet.zip`** *(**KHÔNG cần giải nén**)* → bấm **Import**.",
        "4. Toàn bộ 300 preset sẽ tự sắp xếp gọn thành **15 nhóm Tiếng Việt từ `01` → `15`**.",
        "5. Nếu dùng **Lightroom Desktop** đăng nhập tài khoản Adobe, cả 300 preset sẽ **tự động đồng bộ sang Lightroom Mobile** trên điện thoại & iPad!",
        "",
        "### B. Cài trực tiếp trên điện thoại — Lightroom Mobile (iPhone / iPad / Android)",
        "1. Lưu file **`1_Bo_300_Preset_Lightroom_Tieng_Viet.zip`** vào ứng dụng **Tệp (Files)** trên iPhone/iPad hoặc thư mục **Downloads** trên Android.",
        "2. Mở **Lightroom Mobile** → mở 1 ảnh bất kỳ → bấm **Presets (Cài sẵn)** → chọn tab **Yours (Của bạn)**.",
        "3. Bấm biểu tượng **`...`** (góc trên bên phải) → chọn **Import Presets (Nhập cài đặt sẵn)**.",
        "4. Chọn file **`1_Bo_300_Preset_Lightroom_Tieng_Viet.zip`** → chờ 5–10 giây để ứng dụng nạp đủ 15 chủ đề Tiếng Việt!",
        "5. *Mẹo nếu bản Mobile báo lỗi file `.zip` lớn:* Giải nén `.zip` ra sẽ có sẵn 15 thư mục nhỏ theo từng chủ đề (`01_Mau_Film_Kodak...` → `15_Toi_Uu_May_Anh...`), bạn chọn nạp từng nhóm mình hay dùng là vào 100%.",
        "",
        "### C. Cài & sử dụng 264 file LUT (`.cube`)",
        "- **CapCut (Điện thoại & Máy tính):** Giải nén **`2_Bo_264_LUT_Dien_Thoai_CapCut_17x17x17.zip`** → trong CapCut chọn **Điều chỉnh → LUT → Nhập** file `.cube`.",
        "- **VN Video Editor / LumaFusion / InShot:** Nhập trực tiếp file `.zip` hoặc `.cube` từ gói `17x17x17`.",
        "- **Premiere Pro:** Giải nén **`3_Bo_264_LUT_Chuyen_Nghiep_33x33x33.zip`** → mở **Lumetri Color → Creative → Look → Browse** chọn `.cube`.",
        "- **DaVinci Resolve:** Vào **Project Settings → Color Management → Open LUT Folder** → dán các thư mục từ gói `33x33x33` vào → bấm **Update Lists**.",
        "- **Biến LUT `.cube` thành Profile màu cài vào Lightroom (qua Photoshop/Camera Raw):**",
        "  1. Mở ảnh trong **Photoshop → Filter → Camera Raw Filter**.",
        "  2. Ở bảng **Presets**, giữ phím **`Alt`** (Win) / **`Option`** (Mac) rồi bấm biểu tượng **Create Preset (+)** để mở **New Profile**.",
        "  3. Tích chọn **Color Lookup Table** → chọn file `.cube` → đặt tên Tiếng Việt & lưu → tự đồng bộ sang Lightroom.",
        "",
        "---",
        "",
        "## 2. Công thức chỉnh màu 10 giây + AI Lightroom",
        "",
        "Mỗi màu trong nhóm `01` → `14` đều có sẵn **3 phiên bản ánh sáng (`Bản Chuẩn` / `Sáng-Mờ-Dịu` / `Đậm-Sâu-Nổi Khối`)** giúp bạn bấm 1 phát đẹp ngay.",
        "",
        "1. **Bước 1:** Chọn 1 preset màu trong nhóm **`01` → `14`**.",
        "2. **Bước 2:** Kéo thanh **Cường độ (Amount)** về **`65% – 100%`**.",
        "3. **Bước 3 (Cộng dồn thiết bị — KHÔNG đè màu):** Vào **`15 - Tối Ưu Máy Ảnh, Điện Thoại & Ánh Sáng`** bấm thêm 1 preset đúng máy bạn dùng (*Sony Khử Ám Da*, *Canon Da Hồng Ấm*, *Fujifilm Chống Giun Nét*, *iPhone Giảm Gắt HDR*, *Samsung Hạ Xanh Quá Rực*, *Flycam DJI*...) hoặc sửa ánh sáng (*Làm Dịu Nắng Trưa*, *Khử Ám Đèn Vàng*, *Khử Nhiễu Đêm*).",
        "4. **Bước 4 (Kết hợp AI Lightroom):**",
        "   - **Làm đẹp da mặt:** `Masking → Select People → Face Skin` → tăng `Exposure +0.15`, giảm `Texture -15`.",
        "   - **Bầu trời nổi mây:** `Masking → Select Sky` → giảm `Highlights -35`, tăng `Dehaze +10`.",
        "   - **Xóa người thừa / rác / phản chiếu kính:** Dùng **Remove → Generative AI**.",
        "   - **Xóa phông cho ảnh điện thoại:** Bật **Lens Blur (AI)** mức 30–50.",
        "",
        "---",
        "",
        f"## 3. Danh mục trọn bộ {len(all_presets)} Preset Tiếng Việt theo 15 chủ đề",
        "",
    ]

    groups_order = []
    for p in all_presets:
        if p["group"] not in groups_order:
            groups_order.append(p["group"])

    for g in groups_order:
        gp = [p for p in all_presets if p["group"] == g]
        lines.append(f"### {g} ({len(gp)} presets)")
        lines.append("| Preset | Mô tả | Phù hợp |")
        lines.append("|---|---|---|")
        for p in gp:
            lines.append(f"| **{p['name']}** | {p['desc']} | {p['best_for']} |")
        lines.append("")

    guide_path.write_text("\n".join(lines), encoding="utf-8")
    return guide_path


def main() -> None:
    # Compile high-speed C LUT engine
    print("Compiling C 3D LUT engine (gcc -O3)...")
    subprocess.run(
        ["gcc", "-O3", str(BASE_DIR / "lut_engine.c"), "-lm", "-o", str(LUT_BIN)],
        check=True,
    )

    # Clean old directories
    for d in (PRESETS_DIR, LUTS_17_DIR, LUTS_33_DIR, BASE_DIR / "Presets_XMP", BASE_DIR / "LUTs_CUBE"):
        if d.exists():
            shutil.rmtree(d)
    for d in (PRESETS_DIR, LUTS_17_DIR, LUTS_33_DIR, ZIPS_DIR):
        d.mkdir(parents=True, exist_ok=True)
    # Remove old v1 zip files
    for old_zip in ZIPS_DIR.glob("*.zip"):
        old_zip.unlink()

    creative_presets = expand_creative_presets()
    all_presets = creative_presets + DEVICE_TOOLKITS
    print(f"Total presets: {len(all_presets)} ({len(creative_presets)} creative + {len(DEVICE_TOOLKITS)} stackable device/fix)")

    seen_uuids: set[str] = set()
    all_errors: list[str] = []
    xmp_files: list[Path] = []
    lut17_files: list[Path] = []
    lut33_files: list[Path] = []
    lut_rows: list[str] = []

    for p in all_presets:
        xmp_folder = PRESETS_DIR / p["folder"]
        xmp_folder.mkdir(parents=True, exist_ok=True)
        xmp_path = xmp_folder / f"{p['slug']}.xmp"
        xmp_path.write_text(generate_xmp(p), encoding="utf-8")
        xmp_files.append(xmp_path)
        all_errors.extend(validate_xmp(xmp_path, p, seen_uuids))

        if not p.get("stackable", False):
            f17 = LUTS_17_DIR / p["folder"]
            f33 = LUTS_33_DIR / p["folder"]
            f17.mkdir(parents=True, exist_ok=True)
            f33.mkdir(parents=True, exist_ok=True)
            p17 = f17 / f"{p['slug']}.cube"
            p33 = f33 / f"{p['slug']}.cube"
            lut17_files.append(p17)
            lut33_files.append(p33)
            lut_rows.append(format_lut_row(p17, p, 17))
            lut_rows.append(format_lut_row(p33, p, 33))

    # Run C engine to generate all 528 .cube files in ~2 seconds!
    print(f"Generating {len(lut_rows)} 3D LUT (.cube) files via C engine...")
    proc = subprocess.run(
        [str(LUT_BIN)],
        input="\n".join(lut_rows) + "\n",
        text=True,
        capture_output=True,
        check=True,
    )
    print(proc.stdout.strip())

    # Validate every single .cube file
    for f in lut17_files:
        all_errors.extend(validate_cube_fast(f, 17))
    for f in lut33_files:
        all_errors.extend(validate_cube_fast(f, 33))

    if all_errors:
        print("VALIDATION FAILED:")
        for e in all_errors[:30]:
            print("  -", e)
        raise SystemExit(1)

    guide_path = write_guide(all_presets, len(creative_presets))

    # Write compact catalog for Interactive Studio
    studio_data = []
    for p in all_presets:
        item = {
            "t": p["t_id"],
            "g": p["group"],
            "f": p["folder"],
            "s": p["sort"],
            "n": p["name"],
            "sl": p["slug"],
            "d": p["desc"],
            "b": p["best_for"],
            "p": p["palette"],
        }
        if p.get("stackable"):
            item["st"] = 1
            item["dk"] = p["device_key"]
            item["a"] = p["attrs"]
        else:
            item["v"] = [
                p["exposure"], p["contrast"], p["highlights"], p["shadows"],
                p["whites"], p["blacks"], p["texture"], p["clarity"],
                p["dehaze"], p["vibrance"], p["saturation"], p["sharpness"],
                p["grain_amt"], p["grain_size"], p["grain_freq"], p["vignette"],
                1 if p["grayscale"] else 0,
                p["cg_sh_h"], p["cg_sh_s"], p["cg_sh_l"],
                p["cg_mid_h"], p["cg_mid_s"], p["cg_mid_l"],
                p["cg_hi_h"], p["cg_hi_s"], p["cg_hi_l"],
                p["cg_blend"], p["cg_bal"],
            ]
            item["c"] = p["curve_rgb"]
            if p["curve_r"] != NEUTRAL_CURVE:
                item["cr"] = p["curve_r"]
            if p["curve_g"] != NEUTRAL_CURVE:
                item["cg"] = p["curve_g"]
            if p["curve_b"] != NEUTRAL_CURVE:
                item["cb"] = p["curve_b"]
            if p["grayscale"]:
                item["gm"] = p["gray_mixer"]
            else:
                if p["hsl_h"]:
                    item["hh"] = p["hsl_h"]
                if p["hsl_s"]:
                    item["hs"] = p["hsl_s"]
                if p["hsl_l"]:
                    item["hl"] = p["hsl_l"]
        studio_data.append(item)

    (BASE_DIR / "catalog_mega_300.json").write_text(
        json.dumps(studio_data, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # Package ZIP archives (Vietnamese filenames)
    zip1 = ZIPS_DIR / "1_Bo_300_Preset_Lightroom_Tieng_Viet.zip"
    with zipfile.ZipFile(zip1, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in xmp_files:
            zf.write(f, arcname=f"{f.parent.name}/{f.name}")

    zip2 = ZIPS_DIR / "2_Bo_264_LUT_Dien_Thoai_CapCut_17x17x17.zip"
    with zipfile.ZipFile(zip2, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(guide_path, arcname="HUONG_DAN_CAI_DAT.md")
        for f in lut17_files:
            zf.write(f, arcname=f"{f.parent.name}/{f.name}")

    zip3 = ZIPS_DIR / "3_Bo_264_LUT_Chuyen_Nghiep_33x33x33.zip"
    with zipfile.ZipFile(zip3, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(guide_path, arcname="HUONG_DAN_CAI_DAT.md")
        for f in lut33_files:
            zf.write(f, arcname=f"{f.parent.name}/{f.name}")

    print("SUCCESS — ALL 300 PRESETS & 528 LUT FILES VALIDATED!")
    for z in (zip1, zip2, zip3):
        mb = z.stat().st_size / (1024 * 1024)
        print(f"  {z.name}: {mb:.2f} MB ({z.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
