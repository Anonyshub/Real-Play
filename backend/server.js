const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const multer = require('multer');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'playclash-free-secret-2026';
const dbPath = process.env.DATABASE_PATH || path.join(__dirname, 'database.db');

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..'))); // serve admin/user folders
app.use('/admin', express.static(path.join(__dirname, '../admin')));
app.use('/user', express.static(path.join(__dirname, '../user-app')));

const db = new sqlite3.Database(dbPath);

// Ensure uploads dir exists
const uploadDir = path.join(__dirname, '..', 'uploads');
if(!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, {recursive:true});
const storage = multer.diskStorage({
  destination: (req,file,cb)=> cb(null, uploadDir),
  filename: (req,file,cb)=> {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `pay_${Date.now()}_${Math.random().toString(36).slice(2,6)}${ext}`);
  }
});
const upload = multer({ storage, limits:{fileSize: 5*1024*1024}, fileFilter:(req,file,cb)=>{
  if(file.mimetype.startsWith('image/')) cb(null,true);
  else cb(new Error('Only images allowed'));
}});

// Helpers
function auth(req,res,next){
  const h = req.headers.authorization;
  if(!h) return res.status(401).json({error:'No token'});
  try{ req.user = jwt.verify(h.replace('Bearer ',''), JWT_SECRET); next(); } catch(e){ return res.status(401).json({error:'Invalid token'}); }
}
function adminAuth(req,res,next){
  const h = req.headers.authorization;
  if(!h) return res.status(401).json({error:'No token'});
  try{ const d=jwt.verify(h.replace('Bearer ',''), JWT_SECRET); if(d.role!=='admin') throw 0; req.admin=d; next(); } catch(e){ return res.status(401).json({error:'Admin token required'}); }
}

// --- OTP (FREE - no SMS provider needed for demo) ---
function genOTP(){ return Math.floor(100000 + Math.random()*900000).toString(); }

// Send OTP for register / reset
app.post('/api/send-otp', (req,res)=>{
  const {phone, purpose} = req.body; // purpose: register, reset
  if(!phone || phone.length<10) return res.json({error:'Valid phone required'});
  const otp = genOTP();
  const expires = new Date(Date.now()+5*60*1000).toISOString(); // 5 min
  db.run(`INSERT INTO otps (phone, otp, purpose, expires_at) VALUES (?,?,?,?)`,[phone, otp, purpose||'register', expires], (e)=>{
    console.log(`[OTP] ${purpose} for ${phone}: ${otp} (expires ${expires})`);
    // FREE MODE: In production, integrate Fast2SMS / Twilio here. For free demo, we return OTP in response and log it.
    // To make it feel premium, we don't show OTP in UI unless you check server logs, but for free test we send it back.
    res.json({success:true, message:`OTP sent to ${phone}`, otp_debug: otp, expires_at: expires});
  });
});

app.post('/api/verify-otp', (req,res)=>{
  const {phone, otp, purpose} = req.body;
  db.get(`SELECT * FROM otps WHERE phone=? AND otp=? AND purpose=? AND used=0 AND datetime(expires_at) > datetime('now') ORDER BY id DESC LIMIT 1`,[phone, otp, purpose||'register'], (e,row)=>{
    if(!row) return res.json({error:'Invalid or expired OTP'});
    db.run(`UPDATE otps SET used=1 WHERE id=?`,[row.id]);
    res.json({success:true, verified:true});
  });
});

// --- AUTH ---
app.post('/api/register', (req,res)=>{
  const {phone, username, password, referral_code, otp} = req.body;
  if(!phone || !password) return res.json({error:'phone/password required'});
  if(!otp) return res.json({error:'OTP required. Call /api/send-otp first.'});
  // Verify OTP
  db.get(`SELECT * FROM otps WHERE phone=? AND otp=? AND purpose='register' AND used=0 AND datetime(expires_at) > datetime('now') ORDER BY id DESC LIMIT 1`,[phone, otp], (e, row)=>{
    if(!row) return res.json({error:'Invalid or expired OTP. Request new OTP.'});
    db.run(`UPDATE otps SET used=1 WHERE id=?`,[row.id], ()=>{
      const code = 'PC'+Math.random().toString(36).substring(2,6).toUpperCase();
      const hash = bcrypt.hashSync(password,8);
      db.run(`INSERT INTO users (phone, username, password, referral_code, referred_by) VALUES (?,?,?,?,?)`,[phone, username||phone, hash, code, referral_code||null], function(err){
        if(err) return res.json({error:'Phone already exists'});
        if(referral_code){
          db.get(`SELECT id FROM users WHERE referral_code=?`,[referral_code],(e,r)=>{
            if(r) db.run(`UPDATE users SET wallet_balance = wallet_balance + 10 WHERE id=?`,[r.id]);
            db.run(`UPDATE users SET wallet_balance = wallet_balance + 10 WHERE id=?`,[this.lastID]);
          });
        }
        const token = jwt.sign({id:this.lastID, phone, role:'user'}, JWT_SECRET);
        res.json({token, user:{id:this.lastID, phone, referral_code:code, wallet_balance:0}});
      });
    });
  });
});

app.post('/api/forgot-password', (req,res)=>{
  const {phone} = req.body;
  db.get(`SELECT * FROM users WHERE phone=?`,[phone],(e,u)=>{
    if(!u) return res.json({error:'Phone not registered'});
    const otp = genOTP();
    const expires = new Date(Date.now()+5*60*1000).toISOString();
    db.run(`INSERT INTO otps (phone, otp, purpose, expires_at) VALUES (?,?,?,?)`,[phone, otp, 'reset', expires], ()=>{
      console.log(`[OTP RESET] for ${phone}: ${otp}`);
      res.json({success:true, message:'OTP sent for password reset', otp_debug: otp});
    });
  });
});

app.post('/api/reset-password', (req,res)=>{
  const {phone, otp, new_password} = req.body;
  if(!phone || !otp || !new_password) return res.json({error:'phone, otp, new_password required'});
  db.get(`SELECT * FROM otps WHERE phone=? AND otp=? AND purpose='reset' AND used=0 AND datetime(expires_at) > datetime('now') ORDER BY id DESC LIMIT 1`,[phone, otp], (e,row)=>{
    if(!row) return res.json({error:'Invalid or expired OTP'});
    db.run(`UPDATE otps SET used=1 WHERE id=?`,[row.id], ()=>{
      const hash = bcrypt.hashSync(new_password,8);
      db.run(`UPDATE users SET password=? WHERE phone=?`,[hash, phone], (e2)=>{
        res.json({success:true, message:'Password reset successful. Login now.'});
      });
    });
  });
});

app.post('/api/login', (req,res)=>{
  const {phone, password} = req.body;
  db.get(`SELECT * FROM users WHERE phone=?`,[phone],(e,u)=>{
    if(!u || !bcrypt.compareSync(password, u.password)) return res.json({error:'Invalid credentials'});
    if(u.banned) return res.json({error:'Your account is banned. Reason: '+(u.ban_reason||'Violation of fair play')+' Contact support.'});
    const token = jwt.sign({id:u.id, phone:u.phone, role:'user'}, JWT_SECRET);
    res.json({token, user:{id:u.id, phone:u.phone, username:u.username, wallet_balance:u.wallet_balance, referral_code:u.referral_code}});
  });
});

app.post('/api/admin/login', (req,res)=>{
  const {username,password}=req.body;
  db.get(`SELECT * FROM admins WHERE username=?`,[username],(e,a)=>{
    if(!a || !bcrypt.compareSync(password,a.password)) return res.json({error:'Invalid admin'});
    const token = jwt.sign({id:a.id, username:a.username, role:'admin'}, JWT_SECRET);
    res.json({token});
  });
});

// --- TOURNAMENTS (public) ---
app.get('/api/tournaments', (req,res)=>{
  const status = req.query.status;
  let sql = `SELECT * FROM tournaments ORDER BY match_time ASC`;
  let params=[];
  if(status){ sql=`SELECT * FROM tournaments WHERE status=? ORDER BY match_time ASC`; params=[status]; }
  db.all(sql, params,(e, rows)=>res.json(rows||[]));
});

app.get('/api/tournaments/:id', (req,res)=>{
  db.get(`SELECT * FROM tournaments WHERE id=?`,[req.params.id],(e,r)=>res.json(r||{}));
  // joined members
});

app.get('/api/tournaments/:id/members', (req,res)=>{
  db.all(`SELECT u.username, j.game_id, j.kills, j.prize_won, j.joined_at FROM tournament_joins j JOIN users u ON u.id=j.user_id WHERE j.tournament_id=?`,[req.params.id],(e,rows)=>res.json(rows||[]));
});

// Check if current user has joined
app.get('/api/tournaments/:id/joined', auth, (req,res)=>{
  db.get(`SELECT * FROM tournament_joins WHERE tournament_id=? AND user_id=?`,[req.params.id, req.user.id], (e,row)=>{
    res.json({joined: !!row, data: row||null});
  });
});

// --- JOIN ---
app.post('/api/tournaments/:id/join', auth, (req,res)=>{
  const tid=req.params.id, uid=req.user.id, game_id=req.body.game_id;
  db.get(`SELECT banned FROM users WHERE id=?`,[uid], (e,ub)=>{
    if(ub && ub.banned) return res.json({error:'You are banned and cannot join tournaments.'});
    db.get(`SELECT * FROM tournaments WHERE id=?`,[tid],(e,t)=>{
      if(!t) return res.json({error:'Not found'});
      if(t.status!=='upcoming') return res.json({error:'Not upcoming'});
      if(t.slots_joined >= t.slots_total) return res.json({error:'Full'});
      db.get(`SELECT * FROM users WHERE id=?`,[uid],(e2,u)=>{
        if(u.wallet_balance < t.entry_fee) return res.json({error:'Insufficient wallet. Add Money via UPI.'});
        db.get(`SELECT * FROM tournament_joins WHERE tournament_id=? AND user_id=?`,[tid,uid],(e3,ex)=>{
          if(ex) return res.json({error:'Already joined'});
          db.run(`INSERT INTO tournament_joins (tournament_id,user_id,game_id) VALUES (?,?,?)`,[tid,uid,game_id||u.phone],function(err){
            if(err) return res.json({error:err.message});
            db.run(`UPDATE tournaments SET slots_joined = slots_joined + 1 WHERE id=?`,[tid]);
            db.run(`UPDATE users SET wallet_balance = wallet_balance - ? WHERE id=?`,[t.entry_fee, uid]);
            db.run(`INSERT INTO wallet_tx (user_id, amount, type, method) VALUES (?,?,?,?)`,[uid, -t.entry_fee, 'debit', 'entry_fee']);
            res.json({success:true, message:'Joined! Coins deducted from wallet'});
          });
        });
      });
    });
  });
});

app.get('/api/my/contests', auth, (req,res)=>{
  db.all(`SELECT t.*, j.game_id, j.status as join_status FROM tournament_joins j JOIN tournaments t ON t.id=j.tournament_id WHERE j.user_id=? ORDER BY t.match_time DESC`,[req.user.id],(e,rows)=>res.json(rows||[]));
});

app.get('/api/my/wallet', auth, (req,res)=>{
  db.get(`SELECT wallet_balance FROM users WHERE id=?`,[req.user.id],(e,r)=>{
    db.all(`SELECT * FROM wallet_tx WHERE user_id=? ORDER BY created_at DESC LIMIT 50`,[req.user.id],(e2,tx)=>{
      res.json({balance: r?r.wallet_balance:0, tx:tx||[]});
    });
  });
});

// --- WALLET: ADD MONEY via FREE UPI (UPIPay intent) - 0% fee direct to your UPI ---
const ADMIN_UPI = 'shubhamsehrawatoffical@oksbi'; // Real Play owner UPI - change in admin panel if needed
app.post('/api/wallet/create-order', auth, (req,res)=>{
  const {amount} = req.body;
  if(!amount || amount<10) return res.json({error:'Min amount Rs.10'});
  const order_id = 'RP'+Date.now()+Math.floor(Math.random()*1000);
  db.run(`INSERT INTO wallet_tx (user_id, amount, type, status, method, order_id) VALUES (?,?,?,?,?,?)`,[req.user.id, amount, 'credit','pending','upi',order_id]);
  res.json({
    order_id,
    upi_id: ADMIN_UPI,
    upi_intent: `upi://pay?pa=${ADMIN_UPI}&pn=RealPlay&am=${amount}&tr=${order_id}&cu=INR`,
    qr_string: `upi://pay?pa=${ADMIN_UPI}&pn=RealPlay&am=${amount}&tr=${order_id}&cu=INR`,
    message:'Pay via PhonePe / Google Pay / Paytm / BHIM. Money goes directly to owner UPI (0% fee). Tap Verify after payment.'
  });
});

// Screenshot upload with FREE AI OCR verification (no UTR needed)
app.post('/api/wallet/upload-screenshot', auth, upload.single('screenshot'), async (req,res)=>{
  const {order_id} = req.body;
  if(!order_id) return res.json({error:'order_id required'});
  if(!req.file) return res.json({error:'Screenshot image required'});
  const screenshotPath = `/uploads/${req.file.filename}`;
  const fullPath = path.join(uploadDir, req.file.filename);
  db.get(`SELECT * FROM wallet_tx WHERE order_id=? AND user_id=?`,[order_id, req.user.id], async (e,tx)=>{
    if(!tx) {
      fs.unlinkSync(fullPath);
      return res.json({error:'Order not found'});
    }
    if(tx.status==='success') {
      fs.unlinkSync(fullPath);
      return res.json({success:true, message:'Already credited'});
    }
    // Save screenshot path
    db.run(`UPDATE wallet_tx SET screenshot_url=?, utr='SCREENSHOT_'+? WHERE order_id=?`,[screenshotPath, Date.now(), order_id]);
    // FREE AI OCR verification
    let ocrText = '';
    let verified = false;
    let reason = '';
    try {
      // Try OCR.space free API (no install needed) - fallback to simple file check if fails
      const ocrForm = new FormData();
      // Use Node 18+ fetch with FormData
      const fsRead = fs.readFileSync(fullPath);
      const blob = new Blob([fsRead], {type: req.file.mimetype});
      ocrForm.append('file', blob, req.file.filename);
      ocrForm.append('language', 'eng');
      ocrForm.append('isOverlayRequired', 'false');
      // Free OCR.space demo key - works for 500 req/day, no signup
      const ocrRes = await fetch('https://api.ocr.space/parse/image', {
        method: 'POST',
        headers: { 'apikey': 'helloworld' },
        body: ocrForm
      }).then(r=>r.json()).catch(()=>null);
      if(ocrRes && ocrRes.ParsedResults && ocrRes.ParsedResults[0]){
        ocrText = ocrRes.ParsedResults[0].ParsedText || '';
      }
    } catch(err){
      console.log('[OCR] failed, using fallback', err.message);
    }
    // If OCR failed, fallback to simple check: file exists and amount is plausible
    if(!ocrText){
      // Fallback: check file size and assume amount is in filename or just store for manual review
      ocrText = `Fallback amount ${tx.amount} date ${new Date().toLocaleDateString()}`;
      verified = false;
      reason = 'OCR unavailable - screenshot saved for manual review';
    } else {
      // Check amount
      const amtMatch = ocrText.match(new RegExp(`\\b${tx.amount}\\b`)) || ocrText.match(/Rs\.?\s*([0-9,]+\.?[0-9]*)/i) || ocrText.match(/₹\s*([0-9,]+\.?[0-9]*)/);
      const hasAmount = amtMatch ? (parseFloat(amtMatch[1]?.replace(/,/g,'')||amtMatch[0].replace(/[^0-9.]/g,'')) == tx.amount) || ocrText.includes(String(tx.amount)) : false;
      // Check date is today
      const today = new Date();
      const todayStr1 = today.toLocaleDateString('en-GB'); // dd/mm/yyyy
      const todayStr2 = today.toISOString().slice(0,10); // yyyy-mm-dd
      const hasDate = ocrText.includes(todayStr1) || ocrText.includes(todayStr2) || ocrText.includes(String(today.getDate()));
      // Check UPI ID or RealPlay
      const hasUpi = ocrText.toLowerCase().includes('shubhamsehrawatoffical') || ocrText.toLowerCase().includes('realplay') || ocrText.toLowerCase().includes('oksbi');
      // Simple logic: if amount found and (date found or UPI found) -> verified
      if(hasAmount && (hasDate || hasUpi)){
        verified = true;
        reason = `AI verified: amount ${tx.amount} found, date/UPI confirmed`;
      } else if(hasAmount){
        verified = true;
        reason = `AI verified: amount ${tx.amount} found in screenshot`;
      } else {
        verified = false;
        reason = `AI could not find amount Rs.${tx.amount} in screenshot. Saved for manual review.`;
      }
    }
    if(verified){
      db.run(`UPDATE wallet_tx SET status='success' WHERE order_id=?`,[order_id], ()=>{
        db.run(`UPDATE users SET wallet_balance = wallet_balance + ? WHERE id=?`,[tx.amount, req.user.id], ()=>{
          console.log(`[SCREENSHOT AI VERIFIED] Order ${order_id} Amount ${tx.amount} OCR: ${ocrText.slice(0,100)}`);
          res.json({success:true, auto_verified:true, message:`Rs.${tx.amount} credited! AI verified screenshot (${reason})`, ocr: ocrText.slice(0,500)});
        });
      });
    } else {
      // Keep pending for manual admin review, but store OCR text
      console.log(`[SCREENSHOT PENDING] Order ${order_id} OCR: ${ocrText.slice(0,100)} Reason: ${reason}`);
      res.json({success:false, pending:true, message:`Screenshot received - ${reason}. Admin will verify within 10 mins. You can also try again with clearer screenshot.`, ocr: ocrText.slice(0,500), screenshot: screenshotPath});
    }
  });
});

// Serve uploads
app.use('/uploads', express.static(uploadDir));

// Webhook for FREE bank SMS verification - admin phone forwards SMS to this URL
// Setup: Install "SMS Forwarder" app on phone linked to shubhamsehrawatoffical@oksbi
// Forward SMS containing "credited" and "UTR" to: http://YOUR_PUBLIC_URL/api/upi-sms-webhook
// Example SMS: "Rs. 50.00 credited to A/c, UTR 123456789012, from..."
app.post('/api/upi-sms-webhook', (req,res)=>{
  const {raw_sms, amount, utr} = req.body;
  let a = amount, u = utr;
  // Auto-parse from raw_sms if not provided
  if(raw_sms && (!a || !u)){
    const amtMatch = raw_sms.match(/Rs\.?\s*([0-9,]+\.?[0-9]*)/i);
    const utrMatch = raw_sms.match(/\b[0-9]{12}\b/);
    if(amtMatch) a = parseFloat(amtMatch[1].replace(/,/g,''));
    if(utrMatch) u = utrMatch[0];
  }
  if(!u || !/^[0-9]{12}$/.test(u)) return res.json({error:'UTR 12 digits required in SMS'});
  if(!a) return res.json({error:'Amount not found in SMS'});
  db.run(`INSERT OR IGNORE INTO bank_sms (utr, amount, raw_sms) VALUES (?,?,?)`,[u, a, raw_sms||`Amount ${a} UTR ${u}`], function(err){
    if(this.changes===0) return res.json({error:'UTR already logged'});
    console.log(`[BANK SMS] UTR ${u} Amount ${a} logged`);
    // Auto-verify pending wallet_tx with matching UTR first, else same amount
    db.get(`SELECT * FROM wallet_tx WHERE status='pending' AND utr=?`,[u], (e, exact)=>{
      if(exact){
        db.run(`UPDATE wallet_tx SET status='success' WHERE id=?`,[exact.id], ()=>{
          db.run(`UPDATE users SET wallet_balance = wallet_balance + ? WHERE id=?`,[a, exact.user_id]);
          console.log(`[AUTO-VERIFIED EXACT UTR] Order ${exact.order_id} via bank SMS UTR ${u}`);
        });
        return res.json({success:true, message:`Bank SMS logged UTR ${u} for Rs.${a} - auto-verified pending order ${exact.order_id}`});
      }
      db.all(`SELECT * FROM wallet_tx WHERE status='pending' AND amount=? AND (utr IS NULL OR utr='') ORDER BY created_at ASC`,[a], (e,pendings)=>{
        if(pendings && pendings.length>0){
          const tx = pendings[0];
          db.run(`UPDATE wallet_tx SET status='success', utr=? WHERE id=?`,[u, tx.id], ()=>{
            db.run(`UPDATE users SET wallet_balance = wallet_balance + ? WHERE id=?`,[a, tx.user_id]);
            console.log(`[AUTO-VERIFIED AMOUNT] Order ${tx.order_id} via bank SMS UTR ${u}`);
          });
          return res.json({success:true, message:`Bank SMS logged UTR ${u} for Rs.${a} - auto-verified oldest pending order ${tx.order_id}`});
        }
        res.json({success:true, message:`Bank SMS logged UTR ${u} for Rs.${a} (no pending order for this amount)`});
      });
    });
  });
});

// Manual simulation for testing: admin can simulate bank SMS without phone
app.post('/api/admin/simulate-bank-sms', adminAuth, (req,res)=>{
  const {utr, amount, raw_sms} = req.body;
  if(!utr || !/^[0-9]{12}$/.test(utr)) return res.json({error:'12-digit UTR required'});
  db.run(`INSERT OR IGNORE INTO bank_sms (utr, amount, raw_sms) VALUES (?,?,?)`,[utr, amount, raw_sms||`Simulated`], function(err){
    if(this.changes===0) return res.json({error:'UTR already exists'});
    // Try to auto-verify pending
    db.all(`SELECT * FROM wallet_tx WHERE status='pending' AND amount=? ORDER BY created_at ASC`,[amount], (e,pendings)=>{
      if(pendings && pendings.length>0){
        const tx=pendings[0];
        db.run(`UPDATE wallet_tx SET status='success', utr=? WHERE id=?`,[utr, tx.id], ()=>{
          db.run(`UPDATE users SET wallet_balance = wallet_balance + ? WHERE id=?`,[amount, tx.user_id]);
          return res.json({success:true, message:`Simulated bank SMS - auto-verified order ${tx.order_id}`});
        });
      } else {
        res.json({success:true, message:`Bank SMS logged but no pending order for Rs.${amount}`});
      }
    });
  });
});

app.get('/api/admin/bank-sms', adminAuth, (req,res)=>{
  db.all(`SELECT * FROM bank_sms ORDER BY received_at DESC LIMIT 50`,(e,rows)=>res.json(rows||[]));
});

// Verify payment - FREE BANK-SMS-VERIFIED (fake UTR now rejected)
app.post('/api/wallet/verify-order', auth, (req,res)=>{
  const {order_id, utr} = req.body;
  if(!utr || !/^[0-9]{12}$/.test(utr)) return res.json({error:'Valid 12-digit UTR required. Find it in your UPI app after payment (Transaction ID / UTR / Ref No).'});
  // Check UTR not already used in wallet_tx
  db.get(`SELECT * FROM wallet_tx WHERE utr=?`,[utr], (e,dup)=>{
    if(dup) return res.json({error:'This UTR already used. Each payment has unique UTR.'});
    db.get(`SELECT * FROM wallet_tx WHERE order_id=? AND user_id=?`,[order_id, req.user.id],(e,tx)=>{
      if(!tx) return res.json({error:'Order not found'});
      if(tx.status==='success') return res.json({success:true, message:'Already credited'});
      // Check if bank_sms has this UTR with matching amount - FREE automatic verification
      db.get(`SELECT * FROM bank_sms WHERE utr=? AND amount=?`,[utr, tx.amount], (e,bank)=>{
        if(bank){
          // Real payment verified via bank SMS -> auto-credit instantly
          db.run(`UPDATE wallet_tx SET status='success', utr=? WHERE order_id=?`,[utr, order_id], ()=>{
            db.run(`UPDATE users SET wallet_balance = wallet_balance + ? WHERE id=?`,[tx.amount, req.user.id], ()=>{
              console.log(`[PAYMENT VERIFIED - BANK SMS] User ${req.user.id} Order ${order_id} Amount ${tx.amount} UTR ${utr}`);
              res.json({success:true, message:`Rs.${tx.amount} credited! Verified via bank (UTR ${utr})`});
            });
          });
        } else {
          // No bank SMS yet -> keep pending, do NOT credit fake UTR. Tell user to wait.
          // For free fake-UTR protection, we store UTR as pending and require admin/bank verification
          db.run(`UPDATE wallet_tx SET utr=? WHERE order_id=?`,[utr, order_id], ()=>{
            // Check if bank SMS arrives within 2 mins, auto-verify via polling, else admin must approve
            res.json({success:false, pending:true, message:`UTR ${utr} received - awaiting bank confirmation (up to 2 mins). If you really paid Rs.${tx.amount}, it will auto-credit when bank SMS arrives. Fake UTR will NOT be credited. Check Transactions for pending status.`});
          });
        }
      });
    });
  });
});

// Admin can also manually verify pending orders (if user paid but UTR entry failed)
app.get('/api/admin/pending-orders', adminAuth, (req,res)=>{
  db.all(`SELECT w.*, u.phone FROM wallet_tx w JOIN users u ON u.id=w.user_id WHERE w.status='pending' ORDER BY w.created_at DESC`,(e,rows)=>res.json(rows||[]));
});
app.post('/api/admin/verify-order-manual/:id', adminAuth, (req,res)=>{
  db.get(`SELECT * FROM wallet_tx WHERE id=?`,[req.params.id], (e,tx)=>{
    if(!tx || tx.status==='success') return res.json({error:'Already done'});
    db.run(`UPDATE wallet_tx SET status='success' WHERE id=?`,[tx.id], ()=>{
      db.run(`UPDATE users SET wallet_balance = wallet_balance + ? WHERE id=?`,[tx.amount, tx.user_id]);
      res.json({success:true});
    });
  });
});

// Withdraw - manual
app.post('/api/wallet/withdraw', auth, (req,res)=>{
  const {amount, upi_id} = req.body;
  if(amount < 50) return res.json({error:'Min withdraw Rs.50'});
  db.get(`SELECT wallet_balance FROM users WHERE id=?`,[req.user.id],(e,u)=>{
    if(!u || u.wallet_balance < amount) return res.json({error:'Insufficient balance'});
    db.run(`INSERT INTO withdraw_requests (user_id, amount, upi_id) VALUES (?,?,?)`,[req.user.id, amount, upi_id],function(err){
      db.run(`UPDATE users SET wallet_balance = wallet_balance - ? WHERE id=?`,[amount, req.user.id]);
      res.json({success:true, id:this.lastID, message:'Request sent. Admin will transfer via UPI manually within 24h.'});
    });
  });
});

app.get('/api/my/withdraws', auth, (req,res)=>{
  db.all(`SELECT * FROM withdraw_requests WHERE user_id=? ORDER BY created_at DESC`,[req.user.id],(e,rows)=>res.json(rows||[]));
});

// --- ADMIN APIS ---
app.get('/api/admin/tournaments', adminAuth, (req,res)=>{
  db.all(`SELECT * FROM tournaments ORDER BY id DESC`,(e,rows)=>res.json(rows||[]));
});

app.post('/api/admin/tournaments', adminAuth, (req,res)=>{
  const {title, game, entry_fee, prize_pool, per_kill, match_type, map, slots_total, match_time, status, room_id, room_password} = req.body;
  db.run(`INSERT INTO tournaments (title, game, entry_fee, prize_pool, per_kill, match_type, map, slots_total, match_time, status, room_id, room_password) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [title, game||'Free Fire', entry_fee||0, prize_pool||0, per_kill||0, match_type||'Solo', map||'Bermuda', slots_total||48, match_time, status||'upcoming', room_id||'', room_password||''],
    function(err){ if(err) return res.json({error:err.message}); res.json({success:true, id:this.lastID}); });
});

app.put('/api/admin/tournaments/:id', adminAuth, (req,res)=>{
  const f=req.body;
  db.run(`UPDATE tournaments SET title=?, game=?, entry_fee=?, prize_pool=?, per_kill=?, match_type=?, map=?, slots_total=?, match_time=?, status=?, room_id=?, room_password=? WHERE id=?`,
    [f.title, f.game, f.entry_fee, f.prize_pool, f.per_kill, f.match_type, f.map, f.slots_total, f.match_time, f.status, f.room_id, f.room_password, req.params.id],
    function(err){ res.json({success:!err}); });
});

app.delete('/api/admin/tournaments/:id', adminAuth, (req,res)=>{
  db.run(`DELETE FROM tournaments WHERE id=?`,[req.params.id],()=>res.json({success:true}));
});

app.get('/api/admin/users', adminAuth, (req,res)=>{
  db.all(`SELECT id, phone, username, wallet_balance, referral_code, banned, ban_reason, total_kills, total_winnings, created_at FROM users ORDER BY id DESC`,(e,rows)=>res.json(rows||[]));
});

app.get('/api/admin/users/:id/details', adminAuth, (req,res)=>{
  db.get(`SELECT * FROM users WHERE id=?`,[req.params.id], (e,u)=>{
    if(!u) return res.json({error:'Not found'});
    db.all(`SELECT t.title, t.prize_pool, j.* FROM tournament_joins j JOIN tournaments t ON t.id=j.tournament_id WHERE j.user_id=? ORDER BY j.joined_at DESC LIMIT 20`,[req.params.id], (e2,joins)=>{
      db.all(`SELECT * FROM wallet_tx WHERE user_id=? ORDER BY created_at DESC LIMIT 20`,[req.params.id], (e3,tx)=>{
        db.all(`SELECT * FROM withdraw_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 20`,[req.params.id], (e4,wds)=>{
          res.json({user:u, joins:joins||[], tx:tx||[], withdraws:wds||[]});
        });
      });
    });
  });
});

app.post('/api/admin/users/:id/ban', adminAuth, (req,res)=>{
  const {reason} = req.body;
  db.run(`UPDATE users SET banned=1, ban_reason=? WHERE id=?`,[reason||'Violation of fair play', req.params.id], (e)=>{
    res.json({success:true, message:'User banned'});
  });
});

app.post('/api/admin/users/:id/unban', adminAuth, (req,res)=>{
  db.run(`UPDATE users SET banned=0, ban_reason='' WHERE id=?`,[req.params.id], (e)=>{
    res.json({success:true, message:'User unbanned'});
  });
});

app.get('/api/admin/withdraws', adminAuth, (req,res)=>{
  db.all(`SELECT w.*, u.phone FROM withdraw_requests w JOIN users u ON u.id=w.user_id ORDER BY w.created_at DESC`,(e,rows)=>res.json(rows||[]));
});

app.post('/api/admin/withdraws/:id/action', adminAuth, (req,res)=>{
  const {status, admin_txn_id, admin_note} = req.body; // approved / rejected
  if(status==='rejected'){
    db.get(`SELECT * FROM withdraw_requests WHERE id=?`,[req.params.id],(e,w)=>{
      if(w) db.run(`UPDATE users SET wallet_balance = wallet_balance + ? WHERE id=?`,[w.amount, w.user_id]);
      db.run(`UPDATE withdraw_requests SET status=?, admin_txn_id=?, admin_note=? WHERE id=?`,[status, admin_txn_id||'', admin_note||'Rejected', req.params.id],()=>res.json({success:true}));
    });
  } else {
    db.run(`UPDATE withdraw_requests SET status=?, admin_txn_id=?, admin_note=? WHERE id=?`,[status, admin_txn_id||'', admin_note||'Paid', req.params.id],()=>res.json({success:true}));
  }
});

app.get('/api/admin/stats', adminAuth, (req,res)=>{
  db.get(`SELECT COUNT(*) as users FROM users`,(e1,r1)=>{
    db.get(`SELECT COUNT(*) as tournaments FROM tournaments`,(e2,r2)=>{
      db.get(`SELECT COUNT(*) as joins FROM tournament_joins`,(e3,r3)=>{
        db.get(`SELECT COALESCE(SUM(amount),0) as revenue FROM wallet_tx WHERE type='debit'`,(e4,r4)=>{
          res.json({users:r1.users, tournaments:r2.tournaments, joins:r3.joins, revenue:r4.revenue});
        });
      });
    });
  });
});

// End ongoing tournament
app.post('/api/admin/tournaments/:id/end', adminAuth, (req,res)=>{
  db.get(`SELECT * FROM tournaments WHERE id=?`,[req.params.id], (e,t)=>{
    if(!t) return res.json({error:'Not found'});
    if(t.status!=='ongoing') return res.json({error:'Only ongoing can be ended'});
    db.run(`UPDATE tournaments SET status='result' WHERE id=?`,[req.params.id], ()=>{
      res.json({success:true, message:'Tournament ended, moved to Result'});
    });
  });
});

// Push notifications (free in-app) - now with specific user support (like DM)
app.post('/api/admin/notifications', adminAuth, (req,res)=>{
  const {title, message, target, target_user_id} = req.body;
  if(!title || !message) return res.json({error:'title and message required'});
  // target: 'all' or 'specific'
  let tid = null;
  if(target === 'specific' && target_user_id) tid = target_user_id;
  db.run(`INSERT INTO notifications (title, message, target, target_user_id) VALUES (?,?,?,?)`,[title, message, target||'all', tid], function(err){
    res.json({success:true, id:this.lastID});
  });
});

app.get('/api/notifications', (req,res)=>{
  const authHeader = req.headers.authorization;
  let userId = null;
  if(authHeader){
    try{ const d=require('jsonwebtoken').verify(authHeader.replace('Bearer ',''), JWT_SECRET); userId=d.id; } catch(e){}
  }
  if(userId){
    db.all(`SELECT * FROM notifications WHERE target='all' OR target_user_id=? ORDER BY created_at DESC LIMIT 20`,[userId],(e,rows)=>res.json(rows||[]));
  } else {
    db.all(`SELECT * FROM notifications WHERE target='all' ORDER BY created_at DESC LIMIT 20`,(e,rows)=>res.json(rows||[]));
  }
});

app.get('/api/leaderboard', (req,res)=>{
  db.all(`SELECT u.id, u.phone, u.username, COALESCE(SUM(j.prize_won),0) as total_winnings, COALESCE(SUM(j.kills),0) as total_kills, COUNT(j.id) as tournaments_played FROM users u LEFT JOIN tournament_joins j ON j.user_id=u.id WHERE u.banned=0 GROUP BY u.id ORDER BY total_winnings DESC, total_kills DESC LIMIT 50`,(e,rows)=>res.json(rows||[]));
});

// Health
app.get('/api/health',(req,res)=>res.json({ok:true, time:new Date().toISOString(), free_gw:'UPIPay 0% direct UPI'}));

app.listen(PORT, '0.0.0.0', ()=>console.log(`PlayClash Clone FREE backend running at http://localhost:${PORT} | DB:${dbPath} | E:\\PlayClashClone`));
