# ♛ BOGUS CHESS — Professional Shaxmat Platformasi

**Bogus Chess** — to‘liq **o‘zbek tilidagi**, zamonaviy va xalqaro darajadagi shaxmat platformasi. Hech qanday tashqi kutubxona (npm / pip) o‘rnatish talab qilinmaydi — faqat Python 3 bilan darhol ishga tushadi.

## 🚀 Ishga tushirish

1. `start.bat` faylini ikki marta bosing (yoki terminalda `python server.py` buyrug‘ini ishga tushiring).
2. Brauzer avtomatik ravishda `http://127.0.0.1:8080` manzilini ochadi.

## 🖼 Rasmiy Bogus Chess logotipi

Siz taqdim etgan rasmiy logotip o‘zgartirilmasdan quyidagi manzilga o‘rnatilgan:
```
public/assets/logo.jpg
```
Logotipning asosiy ko‘rinishi va nisbatlari (`object-fit: contain`) to‘liq saqlangan.

## ✨ Asosiy imkoniyatlar

- **100% O‘zbek tilidagi interfeys** — menyular, tugmalar, xabarlar, sozlamalar.
- **To‘liq FIDE shaxmat qoidalari**:
  - 8×8 interaktiv taxta (sichqoncha va sensor ekran orqali sudrab yurish + bosib yurish).
  - Qonuniy yurishlarni tekshirish (shox, mot, pat, bog‘lanish).
  - Rokirovka (`O-O`, `O-O-O`), En passant (yo‘l-yo‘lakay olish).
  - Piyodani Farzin, Rux, Fil yoki Otga aylantirish oynasi.
  - 50 yurish qoidasi, uch marta takrorlanish, dona yetishmasligi.
  - Yurishlar tarixi (bosib eski pozitsiyani ko‘rish mumkin), orqaga qaytish, qayta boshlash, vaqt hisoblagichi.
- **5 ta o‘yin rejimi**:
  1. Kompyuterga qarshi (6 darajali kuchli ichki AI dvigateli + Web Worker + debyut kitobi).
  2. Ikki kishilik (bitta qurilmada navbatma-navbat).
  3. Onlayn o‘yin (real vaqtda SSE orqali matchmaking + jonli chat + durang taklifi).
  4. Do‘st bilan (maxsus 6 belgili xona kodi va ulashish havolasi `?xona=KOD`).
  5. Shaxmat mashqlari (12 ta tekshirilgan taktik masala, maslahat, yechim).
- **Foydalanuvchi profili & Xavfsizlik**:
  - PBKDF2-HMAC-SHA256 tuzlangan parol shifrlash, xavfsiz sessiya tokenlari, SQLite bazasi.
  - Profil rasmini yuklash yoki tayyor shaxmat nishonini tanlash.
  - ELO reytingi, eng yuqori reyting, o‘yinlar tarixi va o‘sish grafigi.
- **Turnirlar va Reytinglar jadvali** — qo‘shilish, chiqish, yangi turnir yaratish, qidirish va podyum.
- **Procedural Web Audio tovushlar** — yurish, olish, rokirovka, shox, g‘alaba/mag‘lubiyat tovushlari (yoqish/o‘chirish tugmasi bilan).

## 🎨 Brend ranglari

- Qora: `#09090F`
- To‘q binafsha: `#321064`
- Yorqin binafsha: `#8B35FF`
- Oltin: `#D4AF37`
- Oq: `#FFFFFF`
