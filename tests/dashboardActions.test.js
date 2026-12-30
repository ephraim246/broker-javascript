import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../database/pool.js';
import { adminTopup } from '../controllers/adminTopupController.js';
import { preserveAdminReturnPath } from '../middleware/adminRedirect.js';
import { dashboardQuotes } from '../services/dashboardQuotes.js';

test('manage-user POST stays with its user without a referrer',()=>{
  const req={method:'POST',body:{return_user_id:'23'},get:()=>undefined,session:{adminLastPage:'/admin/dashboard/viewuser/99'}};
  const res={redirect:(...args)=>args};
  preserveAdminReturnPath(req,res,()=>{});
  assert.deepEqual(res.redirect('back'),[303,'/admin/dashboard/viewuser/23']);
  assert.deepEqual(res.redirect('/dashboard'),['/dashboard']);
  req.body.return_user_id='//invalid';
  assert.deepEqual(res.redirect('back'),['/admin/dashboard/viewuser/99']);
});

test('spot endpoint shares concurrent requests and never fabricates prices', async t=>{
  let requests=0;
  t.mock.method(globalThis,'fetch',async url=>{
    requests++;
    const base=url.includes('BTC-')?'BTC':'ETH';
    return {ok:true,json:async()=>({data:{base,currency:'USD',amount:base==='BTC'?'100':'10'}})};
  });
  const res={set(){},json:value=>value};
  const [a,b]=await Promise.all([dashboardQuotes({},res),dashboardQuotes({},res)]);
  assert.equal(requests,2);assert.deepEqual(a,b);assert.equal(a.btc,100);assert.equal(a.eth,10);
});

test('balance and history move together, starting from NULL', async t=>{
  const sqlite=await import('node:sqlite').catch(()=>null);
  if(!sqlite)return t.skip('Requires Node with SQLite support');
  const db=new sqlite.DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,account_bal REAL,roi REAL,bonus REAL,ref_bonus REAL,cstatus TEXT,updated_at TEXT);
    INSERT INTO users(id) VALUES(23);
    CREATE TABLE tp__transactions(user INTEGER,plan TEXT,amount REAL,type TEXT,created_at TEXT,updated_at TEXT);
    CREATE TABLE deposits(user INTEGER,amount REAL,payment_mode TEXT,status TEXT,plan INTEGER,created_at TEXT,updated_at TEXT);`);
  const conn={release(){},beginTransaction:async()=>db.exec('BEGIN'),commit:async()=>db.exec('COMMIT'),rollback:async()=>db.exec('ROLLBACK'),
    async query(sql,params){
      const stmt=db.prepare(sql.replace(' FOR UPDATE','').replaceAll('NOW()','CURRENT_TIMESTAMP'));
      return [sql.startsWith('SELECT')?stmt.all(...params):stmt.run(...params)];
    }};
  t.mock.method(getPool(),'getConnection',async()=>conn);
  async function apply(amount,type='balance',t_type='Credit'){
    const req={body:{amount,type,t_type,user_id:'23'},session:{}};
    const res={redirect:(code,url)=>{assert.equal(code,303);assert.equal(url,'/admin/dashboard/viewuser/23')}};
    await adminTopup(req,res,err=>{throw err});
    return req.session.flash;
  }
  const balance=()=>db.prepare('SELECT account_bal FROM users').get().account_bal;
  assert.ok((await apply('12.25')).success);assert.equal(balance(),12.25);
  await apply('2.25','balance','Debit');assert.equal(balance(),10);
  assert.ok((await apply('11','balance','Debit')).error);assert.equal(balance(),10);
  await apply('2','Bonus');await apply('2','Ref_Bonus');await apply('3','Profit');
  assert.equal(balance(),14);
  await apply('5','Deposit');assert.equal(balance(),19);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM tp__transactions').get().n,6);
  db.exec('DROP TABLE tp__transactions');
  await assert.rejects(apply('5'),/tp__transactions/);assert.equal(balance(),19);
});
