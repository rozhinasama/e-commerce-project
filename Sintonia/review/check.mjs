import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';

// Start headless Chrome with a disposable profile and --remote-debugging-port=0.
// Pass that profile directory as the first argument if it differs from the default.
const profile = process.argv[2] || '/tmp/sintonia-chrome-qa';
const port = readFileSync(profile + '/DevToolsActivePort', 'utf8').split('\n')[0];
const endpoint = 'http://127.0.0.1:' + port;
const app = new URL('../outputs/Sintonia.html', import.meta.url).href;

async function review(label, width, height, mobile) {
  const target = await fetch(endpoint + '/json/new?about:blank', {method:'PUT'}).then(res => res.json());
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, {once:true});
    socket.addEventListener('error', reject, {once:true});
  });
  let serial = 0;
  const pending = new Map();
  const errors = [];
  socket.addEventListener('message', ({data}) => {
    const message = JSON.parse(data);
    if (message.id) {
      const {resolve,reject} = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(Error(JSON.stringify(message.error)));
      else resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
  });
  const send = (method, params={}) => new Promise((resolve, reject) => {
    const id = ++serial;
    pending.set(id, {resolve,reject});
    socket.send(JSON.stringify({id,method,params}));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const pageText = selector => evaluate(query(selector) + '?.textContent.trim()');
  const assertText = async (selector, pattern) => assert.match(await pageText(selector),pattern);
  const click = async selector => {
    const point = await evaluate('(() => {const element=' + query(selector) + '; if (!element || element.disabled) throw Error("Unavailable"); element.scrollIntoView({block:"center",inline:"center"}); const r=element.getBoundingClientRect(); const x=r.left+r.width/2,y=r.top+r.height/2; const covering=document.elementFromPoint(x,y); if (!element.contains(covering)) throw Error("Covered by "+covering?.outerHTML.slice(0,150)); return {x,y};})()').catch(error => {throw Error(selector + ' ' + error.message);});
    if (mobile) {
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await new Promise(resolve => setTimeout(resolve,360));
    } else {
      await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
    }
  };
  const fill = async (selector,value) => {
    await click(selector);
    await evaluate(query(selector)+'.select()');
    await send('Input.insertText',{text:value});
    assert.equal(await evaluate(query(selector)+'.value'),value);
  };
  const nav = async route => {
    if (mobile) await click('#menu-button');
    await click('#nav a[href="#'+route+'"]');
    assert.equal(await evaluate('location.hash'),'#'+route);
    if (mobile) assert.equal(await evaluate('document.querySelector("#menu-button").getAttribute("aria-expanded")'),'false');
  };
  const shot = async name => {
    await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))) )');
    const image = await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    writeFileSync(new URL('screenshots/'+label+'-'+name+'.png', import.meta.url), Buffer.from(image.data,'base64'));
  };
  const layout = async name => {
    const value = await evaluate('({width: innerWidth, documentWidth:document.documentElement.scrollWidth, direction:getComputedStyle(document.body).direction, main:document.querySelector("main").getBoundingClientRect().width, header:document.querySelector("header").getBoundingClientRect().height})');
    console.log(label,name,JSON.stringify(value));
    assert.equal(value.width,width);
    assert.equal(value.documentWidth,width);
    assert.equal(value.direction,'rtl');
  };
  try {
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1});
    if (mobile) await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    const waitFor = async expression => {
      for (let count=0;count<100;count++) {
        try { if (await evaluate(expression)) return; } catch {}
        await new Promise(resolve => setTimeout(resolve,50));
      }
      throw Error('Timeout: '+expression);
    };
    await send('Page.navigate',{url:app});
    await waitFor('document.readyState === "complete" && !!document.querySelector(".hero")');
    await evaluate('localStorage.clear()');
    await send('Page.reload');
    await waitFor('document.readyState === "complete" && !!document.querySelector("#account-actions [data-action=login]")');
    await layout('home');
    assert.equal(await evaluate('document.querySelectorAll(".card .reason").length'),15);
    await shot('home');
    await click('.hero [data-action="new-project"]');
    await assertText('#auth',/شناسه/);
    await assertText('#dialog-content > p',/ادامه پیدا می‌کند/);
    await click('#auth [data-action="signup"]');
    const alias = 'sintonia-qa-'+label+'-'+Date.now();
    await fill('#auth [name="name"]','کاربر آزمایشی');
    await fill('#auth [name="alias"]',alias);
    await click('#auth [type="submit"]');
    assert.equal(await evaluate('location.hash'),'#dashboard');
    assert.equal(await evaluate('!!document.querySelector("#project-form")'),true);
    await click('#dialog [data-action="close"]');
    await assertText('main h1',/کاربر آزمایشی/);
    await layout('dashboard-empty');
    await nav('path');
    await assertText('main',/هنوز هدفی ثبت نشده/);
    await layout('path-empty');
    await click('#account-actions [data-action="logout"]');
    await click('#account-actions [data-action="login"]');
    await fill('#auth [name="alias"]',alias);
    await click('#auth [type="submit"]');
    assert.equal(await evaluate('location.hash'),'#dashboard');
    assert.equal(await evaluate('document.querySelector("#dialog").open'),false);
    await click('#account-actions [data-action="logout"]');
    await click('main .card [data-action="invite"]');
    const personHeading = await pageText('#dialog-title');
    assert.match(personHeading,/ورود/);
    await fill('#auth [name="alias"]',alias);
    await click('#auth [type="submit"]');
    await assertText('#dialog-title',/درخواست همکاری با/);
    await fill('#invite-form [name="message"]','برای همکاری اولیه آماده‌ام.');
    await click('#invite-form button');
    await assertText('main',/برای همکاری اولیه آماده‌ام/);
    await nav('dashboard');
    await click('main [data-action="new-project"]');
    const title = 'تمرین گروهی مکالمه';
    await fill('#project-form [name="title"]',title);
    await fill('#project-form [name="capacity"]','3');
    await fill('#project-form [name="schedule"]','پنجشنبه ساعت ۱۸');
    await fill('#project-form [name="description"]','تمرین زبان با دو همراه و مرور نتیجه');
    assert.equal(await evaluate('document.querySelector("#project-form [type=submit]").disabled'),true);
    await assertText('#capacity-warning',/پلن رایگان/);
    await click('#capacity-warning [data-action="project-pricing"]');
    assert.equal(await evaluate('location.hash'),'#pricing');
    await click('main [data-action="upgrade"]');
    await click('#dialog [data-action="confirm-upgrade"]');
    for (const [name,value] of Object.entries({title,capacity:'3',schedule:'پنجشنبه ساعت ۱۸',description:'تمرین زبان با دو همراه و مرور نتیجه'})) {
      assert.equal(await evaluate(query('#project-form [name="'+name+'"]')+'.value'),value);
    }
    await click('#project-form [type="submit"]');
    const projectHash = await evaluate('location.hash');
    assert.match(projectHash,/^#project\//);
    await assertText('main h1',/تمرین گروهی مکالمه/);
    await assertText('main .panel .tag',/۱ از ۳/);
    const invite = async message => {
      const person = await evaluate('document.querySelector("main [data-action=invite]").dataset.value');
      await click('main [data-action=invite]');
      assert.equal(await evaluate('document.querySelector("#invite-form [name=project]").value'),projectHash.split('/')[1]);
      await fill('#invite-form [name="message"]',message);
      await click('#invite-form button');
      await assertText('main .stack article:first-child',new RegExp(message));
      await click('main .stack article:first-child [data-action="accept"]');
      await assertText('main .stack article:first-child',/پذیرفته‌شده/);
      await click('main .stack article:first-child a[href^="#project/"]');
      assert.equal(await evaluate('location.hash'),projectHash);
      return person;
    };
    const departed = await invite('درخواست برای همراه اول');
    await assertText('main .panel .tag',/۲ از ۳/);
    await invite('درخواست برای همراه دوم');
    await assertText('main .panel .tag',/۳ از ۳/);
    assert.equal(await evaluate('document.querySelectorAll("main [data-action=invite]").length'),0);
    await click('main a[href^="#path/"]');
    const days = mobile ? 30 : 14;
    const field = '#make-plan [name=days]';
    await evaluate(query(field)+'.value='+days);
    assert.equal(await evaluate(query(field)+'.value'),String(days));
    await click('#make-plan button');
    assert.equal(await evaluate('document.querySelectorAll("[data-task]").length'),days);
    await click('[data-task="0"]');
    await click('[data-task="1"]');
    const pct = Math.round(200/days);
    assert.equal(await evaluate('document.querySelector("#progress").value'),pct);
    await click('main a[href^="#project/"]');
    await click('main [data-action=depart][data-value="'+departed+'"]');
    await click('#dialog [data-action=confirm-depart]');
    await assertText('main',/پیشنهاد همراه جایگزین/);
    await assertText('main .panel .tag',/۲ از ۳/);
    const suggestions = await evaluate('[...document.querySelectorAll("main .card")].map(card => ({id:card.querySelector("[data-action=invite]").dataset.value, score:Number(card.querySelector(".score").textContent.replace(/[۰-۹]/g,d=>"۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace("٪",""))}))');
    assert.ok(suggestions.length && suggestions.every(({id,score},index) => id !== departed && (!index || score <= suggestions[index-1].score)));
    assert.notEqual(await invite('درخواست برای همراه جایگزین'),departed);
    await assertText('main .panel .tag',/۳ از ۳/);
    await nav('dashboard');
    await layout('dashboard');
    await shot('dashboard');
    await nav('path');
    await layout('path');
    assert.equal(await evaluate('document.querySelector("#progress").value'),pct);
    assert.deepEqual(await evaluate('[...document.querySelectorAll("[data-task]:checked")].map(el=>el.dataset.task)'),['0','1']);
    await shot('path');
    await send('Page.reload');
    await waitFor('document.readyState === "complete" && document.querySelector("#progress")?.value === '+pct);
    assert.deepEqual(await evaluate('[...document.querySelectorAll("[data-task]:checked")].map(el=>el.dataset.task)'),['0','1']);
    assert.deepEqual(errors,[]);
    console.log(label,'all flows passed',JSON.stringify({days,pct,suggestions:suggestions.length}));
  } finally {
    socket.close();
  }
}

for (const [label,width,height,mobile] of [['desktop',1440,900,false],['mobile',390,844,true]]) {
  try {await review(label,width,height,mobile);} catch (error) {console.error(label,error);process.exitCode=1;}
}
