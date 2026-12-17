const express = require('express');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const path = require('path');
const app = express();
app.use(express.json({limit:'32kb'}));
app.use(express.static(path.join(__dirname,'public')));
const db = new Database(process.env.DB_PATH || path.join(__dirname,'garage.db'));
db.pragma('journal_mode = WAL');
db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT NOT NULL, coins INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1, power INTEGER NOT NULL DEFAULT 1, income INTEGER NOT NULL DEFAULT 0, last_tick INTEGER NOT NULL DEFAULT 0, inviter TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS claims(user_id TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(user_id,day));`);
const BOT_TOKEN = process.env.BOT_TOKEN || '';
function validateInitData(initData){
 if(!BOT_TOKEN) throw new Error('На сервере не задан BOT_TOKEN');
 const p=new URLSearchParams(initData); const hash=p.get('hash'); if(!hash) throw new Error('Нет Telegram initData'); p.delete('hash');
 const data=[...p.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join('\n');
 const secret=crypto.createHmac('sha256','WebAppData').update(BOT_TOKEN).digest();
 const check=crypto.createHmac('sha256',secret).update(data).digest('hex');
 if(!crypto.timingSafeEqual(Buffer.from(check,'hex'),Buffer.from(hash,'hex'))) throw new Error('Не удалось проверить Telegram-пользователя');
 const authDate=Number(p.get('auth_date')||0); if(Date.now()/1000-authDate>86400) throw new Error('Сессия Telegram устарела');
 const u=JSON.parse(p.get('user')||'{}'); if(!u.id) throw new Error('Не найден пользователь Telegram'); return u;
}
function auth(req,res,next){try{req.user=validateInitData(req.headers['x-telegram-init-data']||'');next()}catch(e){res.status(401).json({error:e.message})}}
function getUser(u,start){let row=db.prepare('SELECT * FROM users WHERE id=?').get(String(u.id)); if(!row){const inviter=(start||'').match(/^ref_(\d+)$/)?.[1]; db.prepare('INSERT INTO users(id,name,coins,last_tick,inviter,created) VALUES(?,?,100,?,?,?)').run(String(u.id),String(u.first_name||'Игрок').slice(0,40),Date.now(),inviter&&inviter!==String(u.id)?inviter:null,Date.now()); if(inviter&&inviter!==String(u.id)){db.prepare('UPDATE users SET coins=coins+250 WHERE id=?').run(inviter);db.prepare('UPDATE users SET coins=coins+100 WHERE id=?').run(String(u.id));} row=db.prepare('SELECT * FROM users WHERE id=?').get(String(u.id));} return row;}
function tick(id){const u=db.prepare('SELECT * FROM users WHERE id=?').get(id);const now=Date.now();const secs=Math.max(0,Math.min(30,Math.floor((now-u.last_tick)/1000)));if(secs){db.prepare('UPDATE users SET coins=coins+?,last_tick=? WHERE id=?').run(secs*u.income,now,id);}return db.prepare('SELECT * FROM users WHERE id=?').get(id)}
app.get('/api/state',auth,(req,res)=>{const u=getUser(req.user,req.query.start||'');res.json({user:tick(u.id),top:db.prepare('SELECT name,coins,level FROM users ORDER BY coins DESC LIMIT 10').all()})});
app.post('/api/tap',auth,(req,res)=>{const u=getUser(req.user,'');const n=Math.max(1,Math.min(10,Math.floor(Number(req.body.count)||1)));db.prepare('UPDATE users SET coins=coins+? WHERE id=?').run(n*u.power,u.id);res.json({user:tick(u.id)})});
app.post('/api/upgrade',auth,(req,res)=>{const u=tick(getUser(req.user,'').id);const cost=Math.floor(50*Math.pow(1.65,u.level-1));if(u.coins<cost)return res.status(400).json({error:'Не хватает монет'});db.prepare('UPDATE users SET coins=coins-?,level=level+1,power=power+1,income=income+1 WHERE id=?').run(cost,u.id);res.json({user:db.prepare('SELECT * FROM users WHERE id=?').get(u.id)})});
app.post('/api/daily',auth,(req,res)=>{const u=getUser(req.user,'');const day=new Date().toISOString().slice(0,10);try{db.prepare('INSERT INTO claims(user_id,day) VALUES(?,?)').run(u.id,day);db.prepare('UPDATE users SET coins=coins+500 WHERE id=?').run(u.id);res.json({user:tick(u.id),message:'Получено 500 монет'})}catch{res.status(400).json({error:'Ежедневный бонус уже получен'})}});
app.get('/api/leaderboard',auth,(req,res)=>res.json({top:db.prepare('SELECT name,coins,level FROM users ORDER BY coins DESC LIMIT 50').all()}));
app.get('/health',(req,res)=>res.send('ok'));
const port=process.env.PORT||3000;app.listen(port,()=>console.log('Garage Empire listening on '+port));
