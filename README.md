# Real Play - Premium Tournament Platform
**Package:** `com.realplay.user` (User) + `com.realplay.admin` (Admin)  
**Location:** `E:\PlayClashClone` (as requested)  
**Gateway:** Free UPIPay 0% direct to `shubhamsehrawatoffical@oksbi`  
**Theme:** Premium Navy #0B1426 + Champagne Gold #C9A86A (not AI look)

## Structure
```
E:\PlayClashClone\
  backend\server.js      - Node + SQLite API (PocketBase alternative, FREE)
  backend\database.db     - SQLite (users, tournaments, wallet, withdraws)
  backend\init-db.js      - DB initializer
  admin\index.html        - Admin Web Panel (controls user app) - open at /admin/
  user-app\index.html     - User App PWA - open at /user/
  android-user\           - Android Studio project - WebView wrapper for user app (com.realplay.user)
  android-admin\          - Android Studio project - WebView wrapper for admin (com.realplay.admin)
  package.json
```

## Run Backend (E Drive)
```powershell
cd E:\PlayClashClone
npm install
node backend/init-db.js   # already done - creates admin/admin123 + 4 sample tournaments
node backend/server.js    # runs at http://localhost:3000
```
Open:
- User App: http://localhost:3000/user/
- Admin Panel: http://localhost:3000/admin/ (login admin / admin123)
- Health: http://localhost:3000/api/health

## How Admin Controls User App (Integrated via same DB)
1. Admin creates tournament (Title, Entry, Prize, Per Kill, Time) -> instantly appears in User App Upcoming tab
2. User joins -> coins deducted, slot count increments (live)
3. Before match: Admin sets Room ID/Pass + changes status to `ongoing` -> User sees Room ID in detail sheet
4. After match: Admin sets to `result`, sets winners -> User sees in Result tab
5. Add Money: User taps Add Money -> backend creates `upi://pay?pa=shubhamsehrawatoffical@oksbi&pn=RealPlay&am=100&tr=RP...` -> opens PhonePe/GPay directly -> Verify -> credited
6. Withdraw: User requests -> Admin panel sees request -> Admin pays manually via GPay to user's UPI -> clicks Approve with Txn ID -> user sees approved

All via free 0% UPI - no Cashfree/Razorpay fee.

## Build APKs
1. Install Android Studio
2. Open `E:\PlayClashClone\android-user` -> Change `HOME_URL` in MainActivity.java to your hosted URL or `http://YOUR_PC_IP:3000/user/` for real device test (emulator uses 10.0.2.2)
3. Build -> Generate Signed APK (package com.realplay.user)
4. Same for `android-admin` (com.realplay.admin) - HOME_URL = `http://YOUR_PC_IP:3000/admin/`

To distribute without Play Store (as researched):
- Host APK on your site `https://yourdomain.com/RealPlay.apk` + direct download link
- Share via Telegram / WhatsApp Channel
- Optional: publish to APKPure / Aptoide / F-Droid (free)

## Removed for Free Tier (as per research)
- Lottery, Shop, Crypto (TRON/BEP20), Ludo real-time, auto-payout (replaced manual), Gift Cards, Cards - all require paid services. Can be re-added when you earn.

## Premium Design Notes
- Logo: RP monogram gold gradient on navy (SVG, not AI generated)
- Font: Manrope for headings + Inter for body (clean premium, not cheap rounded AI fonts)
- Colors: Deep navy #0B1426, muted champagne gold #C9A86A, not neon/bright
- Cards: 16px radius, subtle border #1E3358, no heavy shadows

## Next Steps You Need To Provide When Hosting
- Domain + where to host backend (free: Render/Railway/Cloudflare Workers - or E drive local)
- Logo file if you have custom (currently text RP - replace in admin/user HTML)
- Any color tweak?

Backend is running at E:\PlayClashClone\backend\database.db - ready to test.
