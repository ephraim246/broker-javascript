import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ejs from 'ejs';

test('admin navigation uses registered pages, existing settings tabs and POST logout',async()=>{
  const html=await ejs.renderFile('views/admin/sidebar.ejs',{admin:null});
  const routes=readFileSync('routes/admin.js','utf8');
  const links=[...html.matchAll(/<a href="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(links).size,links.length);
  for(const href of links){
    const url=new URL(href,'http://localhost');
    assert.ok(routes.includes('router.get("'+url.pathname+'"'),href);
    if(url.search){
      const page=url.pathname==='/admin/settings/app'?'AppSettings':'PaymentSettings';
      const markup=readFileSync('views/admin/Settings/'+page+'/show.ejs','utf8');
      assert.ok(markup.includes('href="#'+url.searchParams.get('tab')+'"'),href);
    }
  }
  for(const href of ['/admin/settings/app?tab=email','/admin/settings/app?tab=info','/admin/dashboard/active-loans','/admin/signal-subscribers','/admin/dashboard/mtask','/admin/properties'])assert.ok(links.includes(href));
  assert.match(html,/<form method="post" action="\/adminlogin\/logout"/);
});


test('login as user keeps authenticated POST and opens a new tab',()=>{
  const view=readFileSync('views/admin/Users/userdetails.ejs','utf8');
  assert.ok(view.includes('<form method="post" action="/admin/dashboard/switchuser/<%= user.id %>" target="_blank" rel="noopener">'));
  const routes=readFileSync('routes/admin.js','utf8');
  assert.ok(routes.indexOf('router.post("/admin/dashboard/switchuser/:id", switchManagedUser)') > routes.indexOf('router.use("/admin", requireAdmin)'));
});
