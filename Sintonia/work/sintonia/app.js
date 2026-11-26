
'use strict';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fa = value => Number(value).toLocaleString(displayLocale);
const percent = value => fa(value)+(locale === 'en' ? '%' : '٪');
const projectsCount = count => fa(count)+' '+(locale === 'en' && count === 1 ? 'project' : t('پروژه'));
const comma = locale === 'en' ? ', ' : '، ';
const id = () => globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
const categories = ['یادگیری زبان','هنر و موسیقی','مهارت‌آموزی','فناوری و پروژه'];
const levels = ['مبتدی','متوسط','پیشرفته'];
const times = ['۱ تا ۳ ساعت','۴ تا ۶ ساعت','۷ ساعت به بالا'];
const goals = ['تمرین و استمرار','آمادگی برای آزمون','یادگیری از پایه','تکمیل یک پروژه','ساخت نمونه‌کار / پورتفولیو','آمادگی برای اجرا'];
const modes = ['آنلاین','حضوری','هردو'];
const cities = ['تهران','شیراز','اصفهان','مشهد','تبریز','رشت','کرج','یزد'];
const slots = ['روزهای کاری','آخر هفته','هر دو'];
const commits = ['هفته‌ای یک جلسه','هفته‌ای دو جلسه','هفته‌ای سه جلسه یا بیشتر'];
const styles = ['جلسه منظم','تمرین مستقل و بازخورد','پیام و پیگیری کوتاه'];
const outputs = ['گزارش پیشرفت','نمونه‌کار','آزمون یا اجرا','پروژه قابل تحویل'];
const publicPages = {home:'خانه',discover:'کشف همراهان',guide:'راهنما',pricing:'اشتراک'};
const privatePages = {dashboard:'داشبورد',projects:'پروژه‌ها',path:'مسیر من و دستیار',requests:'درخواست‌ها',profile:'پروفایل'};
const baseline = {category:categories[0],skill:'انگلیسی',level:levels[1],time:times[1],slot:slots[1],goal:goals[0],mode:modes[0],commit:commits[1],style:styles[0],output:outputs[0]};
const portraits = __PORTRAITS__;
const additions = [
  ['نیما کاشانی','برنامه‌نویسی','فناوری و پروژه','برای ساخت یک وب‌اپ کوچک و بررسی کد دنبال همکارم.'],
  ['رها کاظمی','طراحی محصول','مهارت‌آموزی','روی یک نمونه‌کار طراحی محصول کار می‌کنم و بازخورد منظم می‌خواهم.'],
  ['مانی مهر','تحلیل داده','فناوری و پروژه','بیایید یک مجموعه داده را بررسی کنیم و نتایج را با نمودار ارائه کنیم.'],
  ['شبنم شفیعی','عکاسی','مهارت‌آموزی','هر هفته با یک موضوع عکاسی کنیم و درباره انتخاب عکس‌ها حرف بزنیم.']
];
const newSubjects = new Map([[4,additions[0]],[8,additions[1]],[17,additions[2]],[24,additions[3]]]);
const people = demoPeople.map((original, index) => {
  const alternative = newSubjects.get(index);
  const [name,skill,category,bio] = alternative || [original.name,original.skill,original.category,original.bio];
  return {...original,name,skill,category,bio,city:cities[index % cities.length],photoIndex:index,
    slot:slots[index % 3],mode:modes[Math.floor(index / 2) % 3],
    style:styles[Math.floor(index / 3) % 3],output:outputs[Math.floor(index / 2) % 4],
    interests:skill,experience:'در حال تمرین و تکمیل یک فعالیت در زمینهٔ ' + skill,
    tools:category === categories[0] ? 'تماس صوتی و سند مشترک' : 'سند مشترک و ابزارهای مرتبط با فعالیت'};
});
const online = !!$('meta[name="sintonia-online"]')?.content;
let directory = [];
let saving = false;
const key = 'sintonia:mvp:v1';
const read = (key,fallback) => {try {return JSON.parse(localStorage.getItem(key)) ?? fallback;} catch {return fallback;}};
let state = online ? {users:{},session:null} : read(key,{users:{},session:null});
const oldUsers = online ? [] : read('ham_users',[]);
const user = () => state.users[state.session] || null;
function installAccount(account) {
  state = account ? {users:{[account.id]:account},session:account.id} : {users:{},session:null};
  if (!account) directory = [];
}
async function api(path,method='GET',body={}) {
  const options = method === 'GET' ? {} : {
    method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
  };
  if (method !== 'GET' && user() && !['login','register'].includes(path)) {
    options.headers['X-Sintonia-Account'] = user().id;
  }
  const response = await fetch('/api/'+path,options);
  const data = await response.json();
  if (response.status === 412) {
    installAccount(null);
    closeDialog();
    render();
  }
  if (!response.ok) throw Object.assign(new Error(t(data.error)),{status:response.status});
  return data;
}
const errorMessage = error => error.status ? error.message : t("ارتباط با سرور برقرار نشد. دوباره امتحان کن.");
async function refreshAccount() {
  if (saving) return;
  const previous = user();
  const {account} = await api('session');
  if (saving || user() !== previous) return false;
  const accountChanged = JSON.stringify(account) !== JSON.stringify(previous);
  if (accountChanged) installAccount(account);
  if (!account) return accountChanged;
  const {people} = await api('people');
  if (user()?.id !== account.id) return accountChanged;
  const directoryChanged = JSON.stringify(people) !== JSON.stringify(directory);
  if (directoryChanged) directory = people;
  return accountChanged || directoryChanged;
}
async function mutateOnline(path,method,body,report=notify) {
  if (saving) {report(t("ثبت تغییر قبلی در حال انجام است."));return false;}
  saving = true;
  try {
    const data = await api(path,method,body);
    installAccount(data.account);
    return true;
  } catch (error) {
    if (error.status === 401) {installAccount(null);closeDialog();render();}
    if (error.status === 409) {
      try {
        const {account} = await api('session');
        installAccount(account);
      } catch {}
    }
    report(errorMessage(error));
    return false;
  } finally {
    saving = false;
  }
}
const structurallyEqual = (first,second) => JSON.stringify(first) === JSON.stringify(second);
let accountWrites = Promise.resolve();

function commit(change) {
  if (!online) return commitLocal(change);
  const accountId = user()?.id;
  const result = accountWrites.then(async () => {
    const current = user();
    if (!current || current.id !== accountId) return false;
    const next = structuredClone(current);
    change(null,next);
    const profile = Object.fromEntries([...new Set([...Object.keys(current.profile),...Object.keys(next.profile)])]
      .filter(key=>!structurallyEqual(current.profile[key],next.profile[key]))
      .map(key=>[key,next.profile[key] ?? null]));
    const originals = new Map(current.projects.map(project=>[project.id,project]));
    const projects = next.projects.filter(project=>!structurallyEqual(originals.get(project.id),project));
    const requests = next.requests.filter(request=>!request.real);
    const update = {revision:current.revision};
    if (Object.keys(profile).length) update.profile = profile;
    if (projects.length) update.projects = projects;
    if (!structurallyEqual(requests,current.requests.filter(request=>!request.real))) update.requests = requests;
    return Object.keys(update).length === 1 || await mutateOnline('account','PUT',update);
  });
  accountWrites = result.catch(()=>{});
  return result;
}
function commitLocal(change) {
  const next = JSON.parse(JSON.stringify(state));
  change(next,next.users[next.session]);
  try {localStorage.setItem(key,JSON.stringify(next));}
  catch {notify(t("ذخیره انجام نشد. فضای ذخیره‌سازی یا دسترسی مرورگر را بررسی کن."));return false;}
  state = next;
  return true;
}
let toastTimer;
function notify(message) {
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {$('#toast').textContent = '';},5000);
}
let page = 'home';
let filters = {};
let pending = null;
let draft = null;
let requestView = 'incoming';
const formDraftKey = 'sintonia:language-draft';
const draftFormIds = ['project-form','invite-form','finish','profile','edit-workspace-goal'];
let restoredDraft;
try {
  restoredDraft = JSON.parse(sessionStorage.getItem(formDraftKey));
  sessionStorage.removeItem(formDraftKey);
} catch {}
const routeDraft = () => restoredDraft && restoredDraft.accountId === user()?.id && restoredDraft.route === location.hash
  ? restoredDraft : null;
function restoreFields(form, fields) {
  if (!form) return;
  for (const [name,value] of Object.entries(fields)) {
    const field = form.elements.namedItem(name);
    if (field && field.type !== 'file' && field.type !== 'password') field.value = value;
  }
}
function rememberLanguageDraft(event) {
  if (saving || openedWorkspace?.busy) {
    event.preventDefault();
    notify(t("ثبت تغییر قبلی در حال انجام است."));
    return;
  }
  const accountId = user()?.id;
  if (!accountId) return;
  const dialog = $('#dialog');
  const form = dialog.open ? dialog.querySelector('form') :
    draftFormIds.map(id=>document.getElementById(id)).find(node=>node && !node.closest('dialog'));
  const formDraft = form && draftFormIds.includes(form.id) ? {
    id:form.id, project:form.dataset.project,
    person:form.dataset.person, item:form.dataset.id,
    fields:Object.fromEntries([...new FormData(form)].filter(([,value])=>typeof value === 'string'))
  } : null;
  const workspace = workspacePanel() && openedWorkspace ? {
    tab:openedWorkspace.tab,month:openedWorkspace.month,selected:openedWorkspace.selected,
    drafts:openedWorkspace.drafts,editing:openedWorkspace.editing
  } : null;
  try {
    sessionStorage.setItem(formDraftKey,JSON.stringify({accountId,route:location.hash,form:formDraft,workspace,draft}));
  } catch {}
}
function restoreLanguageDraft() {
  const saved = routeDraft();
  if (!saved) return;
  restoredDraft = null;
  if (saved.draft) draft = saved.draft;
  if (!saved.form || saved.form.id === 'edit-workspace-goal') return;
  const {id,fields,project,person} = saved.form;
  if (id === 'project-form') projectForm(fields,project);
  if (id === 'invite-form') invite(person,fields.project);
  if (id === 'finish') act('finish-project',{value:project});
  restoreFields(document.getElementById(id),fields);
}
const discoverablePeople = () => people.concat(directory);
const personById = personId => discoverablePeople().find(person => person.id === personId) ||
  user()?.contacts?.find(person => person.id === personId);
const personKind = person => person.real ? t("عضو سینتونیا") : t("پروفایل نمونه");
const projectById = projectId => user()?.projects.find(project => project.id === projectId);
const sc = (value,label=value) => `<option value="${esc(value)}">${esc(label)}</option>`;
function field(name,label,control,extra='') {
  return `<label class="field ${extra}"><span>${label}</span>${control}</label>`;
}
function input(name,label,value='',attributes='',extra='') {
  return field(name,label,`<input ${attributes.includes('dir=') ? '' : 'dir="auto"'} name="${name}" value="${esc(value)}" ${attributes}>`,extra);
}
function area(name,label,value='',attributes='') {
  return field(name,label,`<textarea dir="auto" name="${name}" ${attributes}>${esc(value)}</textarea>`,'full');
}
function select(name,label,options,value='',empty=null) {
  const list = (empty === null ? [] : [['',empty]]).concat(options.map(x => Array.isArray(x) ? x : [x,t(x)]));
  return field(name,label,`<select name="${name}">${list.map(([v,l]) => sc(v,l).replace('>',String(v) === String(value) ? ' selected>' : '>')).join('')}</select>`);
}
const button = (label,action,{value='',style='',project='',form='',glyph=''}={}) =>
  `<button class="btn ${style}" type="button" data-action="${action}" data-value="${esc(value)}" data-project="${esc(project)}" ${form}>${icon(glyph)}${label}</button>`;
const link = (label,page,style='outline',glyph='') => `<a class="btn ${style}" href="#${page}">${icon(glyph)}${label}</a>`;
const tag = (label,kind='') => `<span class="tag ${kind}">${esc(label)}</span>`;
const title = (heading,description,route=t("سینتونیا")) =>
  `<div class="page-title"><span class="eyebrow">${route}</span><h1 dir="auto">${heading}</h1><p dir="auto">${description}</p></div>`;
const empty = (heading,message,action='') => `<div class="empty"><h3>${heading}</h3><p class="muted">${message}</p>${action}</div>`;
function avatar(person,big=false) {
  const photos = [person.photo,portraits[person.photoIndex ?? -1]];
  const src = photos.find(value => value?.startsWith('data:image/'));
  return `<span class="avatar ${big?'big':''}">${src ? `<img src="${esc(src)}" alt="${esc(person.name)}" loading="lazy">` : esc(person.name?.charAt(0) || t("س"))}</span>`;
}
function normalize(text) {
  return String(text ?? '').trim().toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/‌/g,' ');
}
function cityKey(value) {
  const city = normalize(value);
  return cities.find(name=>[name,translate(name,'en')].some(label=>normalize(label) === city)) || city;
}
function compatibility(person,target) {
  const intersects = (first,second) => {
    if (!first || !second) return false;
    const words = value => normalize(value+' '+translate(value,'en')).split(/[،,\s/]+/).filter(word=>word.length > 2);
    const matches = new Set(words(second));
    return words(first).some(word=>matches.has(word));
  };
  const flex = (a,b,flexible) => a === b || a === flexible || b === flexible;
  const skill = intersects(person.skill,target.skill);
  const levelGap = Math.abs(levels.indexOf(person.level) - levels.indexOf(target.level));
  const rules = [
    [target.category,18,person.category === target.category,t("زمینهٔ فعالیت مشترک")],
    [target.skill,14,skill,t("مهارت یا موضوع مشترک")],
    [target.goal,15,person.goal === target.goal,t("هدف همکاری مشترک")],
    [target.level,12,levelGap === 0 ? 1 : levelGap === 1 ? .5 : 0,t("سطح مهارت نزدیک")],
    [target.time,7,person.time === target.time,t("زمان آزاد هفتگی مشابه")],
    [target.slot,10,flex(person.slot,target.slot,slots[2]),t("روزهای آزاد مشترک")],
    [target.commit,8,person.commit === target.commit,t("تعهد هفتگی مشابه")],
    [target.mode,9,flex(person.mode,target.mode,modes[2]),t("شیوهٔ همکاری سازگار")],
    [target.style,6,person.style === target.style,t("سبک پیگیری مشابه")],
    [target.output,6,person.output === target.output,t("خروجی مورد انتظار مشترک")],
    [target.interests,5,intersects(person.interests,target.interests),t("علاقهٔ مشترک")],
    [target.city && target.mode === modes[1],10,cityKey(person.city) === cityKey(target.city),t("هم‌شهری برای همکاری حضوری")]
  ].filter(([enabled]) => enabled);
  const total = rules.reduce((sum,[,weight]) => sum + weight,0);
  const matched = rules.reduce((sum,[,weight,result]) => sum + weight * Number(result),0);
  return {score:total ? Math.round(matched / total * 100) : 0,reasons:rules.filter(([, ,result]) => result).map(rule => rule[3])};
}
function targetFor(project) {
  return project ? {...user()?.profile,...project} : user()?.profile || baseline;
}
function ranked(candidates,target) {
  return candidates.map(person => ({person,...compatibility(person,target)})).sort((a,b) => b.score - a.score);
}
function displayPerson(person) {
  if (person.real) {
    const profile = {...person};
    for (const key of ['category','level','goal','time','slot','commit','mode','style','output']) profile[key] = t(person[key]);
    return profile;
  }
  const profile = Object.fromEntries(Object.entries(person).map(([key,value])=>[key,typeof value === 'string' ? t(value) : value]));
  if (locale === 'en') profile.experience = t('در حال تمرین و تکمیل یک فعالیت در زمینهٔ ')+profile.skill;
  return profile;
}
function card({person,score,reasons},project='') {
  person = displayPerson(person);
  const alreadyIn = projectById(project)?.partners.includes(person.id);
  return `<article class="card" aria-label="${esc(person.name)}">
    <div class="person-head">${avatar(person)}<div><h3>${esc(person.name)}</h3><span class="small-text muted">${esc(person.city)} · ${personKind(person)}</span></div><span class="score" title="${t("امتیاز تناسب")}">${percent(score)}</span></div>
    <div class="tags">${tag(person.skill,'alt')}${tag(person.category)}${tag(person.level)}${tag(person.mode)}</div>
    <p class="bio">${esc(person.bio)}</p>
    <div class="reason">${esc(reasons.slice(0,3).join(comma) || t("معیار مشترک دقیقی پیدا نشد."))}</div>
    <div class="actions">${button(t("جزئیات"),'person',{value:person.id,project,style:'small outline'})}${alreadyIn ? tag(t("عضو پروژه")) : button(t("درخواست همکاری"),'invite',{value:person.id,project,style:'small soft'})}</div>
  </article>`;
}
function planCards() {
  const upgrade = user()?.plus
    ? `<div class="actions">${tag(t("Plus فعال است"),'alt')}${link(t("مسیر من و دستیار"),'path','soft')}${link(t("پروژه‌های من"),'projects','outline')}</div>`
    : user()?.plusLocked ? tag(t("وضعیت Plus با مدیر حساب است")) : button(t("فعال‌سازی آزمایشی Plus"),'upgrade');
  return `<div class="plans">
    <article class="panel plan-card"><h3>${t("رایگان")}</h3><p class="price">${t("بدون هزینه")}</p><ul>
      <li>${t("کشف همراهان و ساخت پروژهٔ دونفره")}</li>${online?("<li>"+t("۵ درخواست همکاری در هر ۲۴ ساعت")+"</li>"):''}
      <li>${t("پذیرش دعوت و همکاری در پروژهٔ تیمی")}</li>
    </ul>${user() ? link(t("پروژه‌های من"),'projects') : button(t("شروع رایگان"),'signup',{style:'outline'})}</article>
    <article class="panel plan-card plus"><h3 lang="en" dir="ltr">Sintonia <b>Plus</b></h3><p class="price">${t("اشتراک آزمایشی")}</p><ul>
      <li>${t("«مسیر من و دستیار» با برنامه‌های ۷، ۱۴ و ۳۰ روزه")}</li>
      <li>${t("گروه خصوصی ۳ تا ۳۰ نفره، با احتساب سازنده")}</li>
      ${online?("<li>"+t("فایل‌های تیم، هدف‌های مشترک و تقویم پروژه")+"</li><li>"+t("۳۰ درخواست همکاری در هر ۲۴ ساعت")+"</li>"):''}
    </ul>${upgrade}</article>
  </div>`;
}
function plusRequired(heading, description) {
  return title(heading,description,'Sintonia Plus') +
    `<div class="panel entitlement"><span class="plus-label" lang="en">Plus</span>
    <h2>${t("با اشتراک Plus در دسترس است")}</h2>${link(t("مشاهدهٔ اشتراک"),'pricing','')}</div>`;
}
function invitationQuota() {
  const usage = user()?.invitationUsage;
  return usage ? `<div class="quota"><span>${t("درخواست‌های ارسالی در ۲۴ ساعت گذشته")}</span>
    <b>${fa(usage.used)} ${t("از")} ${fa(usage.limit)}</b></div>` : '';
}
function home() {
  return `<section class="hero"><div class="hero-panel"><span class="eyebrow">${t("همراه یادگیری و پروژه")}</span><h1>${t("هدف مشترک.")}<br><span>${t("قدم‌های واقعی.")}</span></h1>
    <p>${t("با کسی همراه شو که هدف، سطح و زمانش به تو می‌خورد. با هم پروژه بسازید و تا نتیجه پیش بروید.")}</p>
    <div class="actions">${link(t("کشف همراهان"),'discover','cream')}${button(t("شروع یک پروژه"),'new-project',{style:'light-outline'})}</div></div>
    <div class="hero-photo" aria-hidden="true"></div></section>
    <section class="section"><div class="section-head"><div><span class="eyebrow">${t("پیشنهادهای کشف")}</span><h2>${t("آدم‌های هم‌مسیر")}</h2><p>${user()?t("مرتب‌شده بر اساس پروفایل تو"):t("۱۵ پروفایل نمایشی، مرتب‌شده برای یک هدف نمونه")}</p></div>${link(t("مشاهده همه همراهان"),'discover')}</div>
    <div class="grid">${ranked(people,targetFor()).slice(0,15).map(entry => card(entry)).join('')}</div></section>
    <section class="section"><div class="section-head"><div><span class="eyebrow">${t("از شروع تا ادامه")}</span><h2>${t("همکاری چطور پیش می‌رود؟")}</h2></div></div>
    <div class="features">
      <article class="feature"><span class="symbol" aria-hidden="true">${icon('discover')}</span><h3>${t("تناسب را بررسی کن")}</h3><p class="muted">${t("هدف، سطح، وقت آزاد و دلیل هر پیشنهاد را ببین و درخواست همکاری بفرست.")}</p></article>
      <article class="feature"><span class="symbol" aria-hidden="true">${icon('path')}</span><h3>${t("از همین امروز شروع کن")}</h3><p class="muted">${t("با Plus برای پروژه‌ات مسیر ۷، ۱۴ یا ۳۰ روزه بساز و قدم‌های روزانه را ثبت کن.")}</p></article>
      <article class="feature"><span class="symbol" aria-hidden="true">${icon('refresh')}</span><h3>${t("از همان‌جا ادامه بده")}</h3><p class="muted">${t("اگر همراهت کنار رفت، فرد تازه‌ای پیدا کن و قدم‌های انجام‌شده را نگه دار.")}</p></article>
    </div></section>
    <section class="section"><div class="section-head"><div><span class="eyebrow">${t("اشتراک")}</span><h2>${t("دونفره یا گروهی")}</h2></div>${link(t("جزئیات اشتراک"),'pricing')}</div>${planCards()}</section>`;
}
function discover() {
  const cityOptions = new Map(cities.map(city=>[city,t(city)]));
  for (const person of directory) {
    const key = cityKey(person.city);
    if (key && !cityOptions.has(key)) cityOptions.set(key,person.city);
  }
  return title(t("کشف همراهان"),t("بر اساس هدف، سطح و زمان آزاد، همراهان را مقایسه کن.")) +
    `<form id="filters" class="panel filters" aria-label="${t("فیلتر همراهان")}">
    <div class="filters-grid">
      ${input('q',t("جست‌وجو"),filters.q,("placeholder=\""+t("نام، مهارت یا شهر")+"\" maxlength=\"100\""))}
      ${select('category',t("نوع فعالیت"),categories,filters.category,t("همه فعالیت‌ها"))}
      ${select('goal',t("هدف"),goals,filters.goal,t("همه هدف‌ها"))}
      ${select('level',t("سطح مهارت"),levels,filters.level,t("همه سطح‌ها"))}
      ${select('mode',t("شیوه همکاری"),modes,filters.mode,t("همه شیوه‌ها"))}
      ${select('slot',t("روزهای آزاد"),slots,filters.slot,t("همه روزها"))}
      ${select('time',t("زمان آزاد هفتگی"),times,filters.time,t("همه زمان‌ها"))}
      ${select('city',t("شهر"),[...cityOptions],filters.city,t("همه شهرها"))}
    </div></form><div class="results-line"><p class="muted" id="result-count" role="status"></p>${button(t("پاک کردن فیلترها"),'reset-filters',{style:'small outline'})}</div>
    <div class="grid" id="results"></div>`;
}
function updateResults() {
  const query = normalize(filters.q);
  const candidates = discoverablePeople().filter(person =>
    (!query || [person,displayPerson(person)].some(profile=>
      normalize([profile.name,profile.skill,profile.city,profile.bio].join(' ')).includes(query))) &&
    ['category','goal','level','mode','slot','time','city'].every(key => !filters[key] || (key === 'city' ? cityKey(person.city) === cityKey(filters.city) : person[key] === filters[key]) ||
      (key === 'mode' && person.mode === modes[2] && filters.mode !== modes[2]) ||
      (key === 'slot' && person.slot === slots[2] && filters.slot !== slots[2])));
  $('#result-count').textContent = fa(candidates.length) + (locale === 'en' && candidates.length === 1 ? (online ? ' profile' : ' sample profile') :
    (online ? t(" پروفایل") : t(" پروفایل نمونه"))) + t(" · مرتب‌شده بر اساس تناسب");
  $('#results').innerHTML = candidates.length ? ranked(candidates,targetFor()).map(entry => card(entry)).join('') :
    empty(t("همراهی با این ترکیب پیدا نشد"),t("یک فیلتر را تغییر بده تا گزینه‌های بیشتری ببینی."),button(t("نمایش همه همراهان"),'reset-filters',{style:'outline'}));
}
function guide() {
  const questions = [
    [t("چطور پیشنهادهای دقیق‌تری بگیرم؟"),t("در پروفایل موضوع، شهر، سطح، هدف و زمانی را بنویس که واقعاً می‌توانی برای همکاری کنار بگذاری. هر کارت بخشی از معیارهای مشترک را نشان می‌دهد.")],
    [t("چطور همکار دعوت کنم؟"),t("جزئیات فرد را باز کن و درخواست همکاری بفرست. اگر پروژه‌ای داری، آن را در فرم انتخاب کن. وضعیت درخواست از بخش درخواست‌ها قابل پیگیری است.")],
    [t("اگر هنوز همراه پیدا نکردم چه کنم؟"),t("پس از ساخت پروژه به مسیر من و دستیار برو. برنامهٔ روزانهٔ ۷، ۱۴ یا ۳۰ روزه بگیر و با علامت زدن قدم‌ها پیشرفتت را ثبت کن.")],
    [t("اگر یکی از همراهان انصراف داد چه می‌شود؟"),t("در جزئیات پروژه امکان شبیه‌سازی خروج همراه وجود دارد. دستیار همراه‌های متناسب دیگری را رتبه‌بندی می‌کند و مسیر فعلی حفظ می‌شود.")],
    [t("فرق رایگان و Plus چیست؟"),t("در حساب رایگان هر پروژه حداکثر دو نفر شامل سازنده دارد. Plus مسیر شخصی، گروه خصوصی تا ۳۰ نفر و سهمیهٔ بیشتر دعوت را فعال می‌کند.")],
    [t("حساب و اطلاعات من کجا ذخیره می‌شوند؟"),online ?
      t("حساب، پروژه‌ها و پیشرفت روی سرور ذخیره می‌شوند. برای دیده‌شدن در کشف همراهان، گزینهٔ نمایش پروفایل را فعال کن. عکس و رزومهٔ بارگذاری‌شده در حساب خودت در دسترس‌اند.") : t("این نسخه یک آزمایش محلی است. حساب، عکس، رزومه، درخواست و پروژه در مرورگر فعلی می‌مانند. از فایل‌ها و اطلاعات غیرحساس برای آزمایش استفاده کن.")]
  ];
  return title(t("راهنمای سینتونیا"),t("از کامل کردن پروفایل تا ادامهٔ پروژه پس از تغییر همراه.")) +
    `<div class="stack">${questions.map(([q,a]) => `<details class="panel"><summary>${q}</summary><p class="muted">${a}</p></details>`).join('')}</div>`;
}
function pricing() {
  return title(t("پلن‌های سینتونیا"),t("برای همکاری دونفره شروع کن یا با Plus به مسیر شخصی و ابزارهای گروهی دسترسی بگیر.")) +
    (" <p class=\"notice\">"+t("فعال‌سازی Plus در این نسخه آزمایشی و بدون دریافت هزینه است. پروژه می‌تواند بین ۲ تا ۳۰ عضو داشته باشد.")+"</p>") +
    (draft && user() ? '<div class="actions" style="margin-bottom:12px">'+button(t("بازگشت به فرم پروژه"),'resume-draft',{style:'outline'})+'</div>' : '') + planCards();
}
function openDialog(heading,content) {
  $('#dialog-title').textContent = heading;
  $('#dialog-content').innerHTML = content;
  const dialog = $('#dialog');
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  (dialog.querySelector('input:not([type=hidden]),select,textarea') || dialog.querySelector('.icon-button')).focus();
}
function closeDialog() {
  if ($('#dialog').open) $('#dialog').close();
}
function auth(mode, continuation) {
  if (continuation !== undefined) pending = continuation;
  const signup = mode === 'signup';
  openDialog(signup ? (online ? t("ساخت حساب") : t("ساخت حساب آزمایشی")) : (online ? t("ورود به حساب") : t("ورود به حساب آزمایشی")),
    `<p class="muted">${pending ? t("بعد از ورود، همان کاری که شروع کردی ادامه پیدا می‌کند. ") : ''}${online ? t("با شناسه و گذرواژه وارد شو.") : t("حساب با شناسهٔ محلی و در همین مرورگر باز می‌شود.")}</p>
    <form id="auth" class="stack" data-mode="${mode}" style="margin-top:12px">
      ${signup ? input('name',t("نام نمایشی"),'','required maxlength="55" autocomplete="nickname"') : ''}
      ${input('alias',online ? t("شناسهٔ کاربری") : t("شناسهٔ آزمایشی"),'',("required maxlength=\"80\" autocomplete=\"username\" placeholder=\""+t("مثلاً sina-demo")+"\" dir=\"auto\""))}
      ${online ? field('password',t("گذرواژه"),`<input name="password" type="password" required maxlength="128" dir="ltr" ${signup ? 'minlength="10" autocomplete="new-password"' : 'autocomplete="current-password"'}>${signup ? ("<small>"+t("دست‌کم ۱۰ نویسه")+"</small>") : ''}`) : ''}
      <p class="small-text muted" id="auth-error" role="alert"></p>
      <div class="actions"><button class="btn" type="submit">${signup?t("ساخت حساب"):t("ورود")}</button>${button(signup?t("قبلاً حساب ساخته‌ام"):t("ساخت حساب جدید"),signup?'login':'signup',{style:'outline'})}</div>
    </form>`);
}
function requireAccount(action,args={}) {
  if (user()) return true;
  auth('login',{action,args});
  return false;
}
async function submitAuth(form,data) {
  const alias = normalize(data.alias);
  const error = message => {const output = $('#auth-error'); if (output) output.textContent = message;};
  const signup = form.dataset.mode === 'signup';
  if (online) {
    const submit = form.querySelector('button[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const {account} = await api(signup ? 'register' : 'login','POST',data);
      installAccount(account);
      try {
        const {people} = await api('people');
        directory = people;
      } catch {}
      return finishAuth(signup ? t("حساب ساخته شد.") : t("وارد حساب شدی."));
    } catch (err) {error(errorMessage(err));}
    finally {submit.disabled = false;}
    return;
  }
  if (!alias || alias.length < 3 || !/^[\p{L}\p{N}_.@-]+$/u.test(alias)) return error(t("شناسه باید دست‌کم سه حرف، عدد یا نشانهٔ مجاز (نقطه، خط تیره، زیرخط یا @) داشته باشد."));
  const lookup = Object.values(state.users).find(account => account.alias === alias);
  if (signup && (!data.name?.trim() || lookup)) return error(lookup ? t("این شناسه قبلاً ثبت شده است. با همین شناسه وارد شو.") : t("نام نمایشی را وارد کن."));
  if (!signup && !lookup) return error(t("حسابی با این شناسه پیدا نشد. گزینهٔ ساخت حساب جدید را بزن."));
  const accountId = lookup?.id || id();
  const oldProfile = Array.isArray(oldUsers) && oldUsers.find(item => normalize(item.email) === alias);
  const profile = {...baseline,name:data.name?.trim(),city:'',interests:'',experience:'',tools:'',bio:''};
  if (oldProfile) Object.keys(profile).forEach(key => {if (oldProfile[key] && key !== 'name') profile[key] = oldProfile[key];});
  const sample = people[1];
  if (!await commit(next => {
    if (signup) next.users[accountId] = {id:accountId,alias,profile,plus:false,projects:[],requests:[
      {id:id(),person:sample.id,direction:'incoming',status:'pending',message:"برای تمرین منظم و مرور نتیجه با هم وقت داری؟",demoGreeting:true,project:'',created:Date.now()}
    ]};
    next.session = accountId;
  })) return;
  finishAuth(signup ? t("حساب آزمایشی ساخته شد.") : t("وارد حساب شدی."));
}
function finishAuth(message) {
  const continuation = pending;
  pending = null;
  closeDialog();
  navigate('dashboard');
  if (continuation) act(continuation.action,continuation.args);
  notify(message);
}


const progress = project => project.plan?.tasks.length ?
  Math.round(100 * project.plan.tasks.filter(task => task.done).length / project.plan.tasks.length) : 0;
const projectLink = (project,label=t("جزئیات پروژه")) => link(label,'project/'+project.id);
function discoverySetting(enabled) {
  const description = enabled
    ? t("اعضای سینتونیا می‌توانند نام نمایشی‌ات را جست‌وجو کنند و برایت درخواست بفرستند.")
    : t("پروفایل تو در «کشف همراهان» پنهان است. با فعال‌کردن نمایش، اعضا می‌توانند نام نمایشی‌ات را جست‌وجو کنند و برایت درخواست بفرستند.");
  return `<p>${description}</p><div class="form-actions">${button(enabled ? t("پنهان‌کردن پروفایل") : t("نمایش پروفایل در کشف همراهان"),'discovery-setting',{value:enabled ? 'hide' : 'show',style:enabled ? 'outline' : ''})}</div>`;
}
function dashboard() {
  const account = user();
  const {projects,shared=[]} = account;
  const ownSection = projects.length || !shared.length ? `<section class="section">
    <div class="section-head"><h2>${shared.length ? t("آخرین پروژه‌های ساخته‌شده") : t("آخرین پروژه‌ها")}</h2>${link(t("همه پروژه‌ها"),'projects')}</div>
    <div class="grid">${projects.length ? projects.slice(-3).reverse().map(projectCard).join('') : empty(t("هنوز پروژه‌ای نساخته‌ای"),t("با یک هدف کوچک و قابل پیگیری شروع کن."),button(t("تعریف اولین پروژه"),'new-project'))}</div></section>` : '';
  const incoming = account.requests.filter(request => request.direction === 'incoming' && request.status === 'pending');
  return title(t("سلام، ")+esc(account.profile.name),t("پروژه‌ها، درخواست‌ها و قدم‌های بعدی‌ات را از اینجا دنبال کن."),t("داشبورد")) +
    (online && !account.profile.discoverable ? `<section class="notice" aria-label="${t("نمایش پروفایل")}">${discoverySetting(false)}</section>` : '') +
    `<div class="dashboard-grid">
      <article class="feature"><span class="symbol" aria-hidden="true">${icon('projects')}</span><h3>${projectsCount(projects.length+shared.length)}</h3><p class="muted">${shared.length ? fa(projects.length)+t(" ساختهٔ تو · ")+fa(shared.length)+t(" مشترک") : t("هدف‌ها و همراهان پروژه‌هایت")}</p><div class="form-actions">${button(t("ساخت پروژه"),'new-project')}</div></article>
      <article class="feature"><span class="symbol" aria-hidden="true">${icon('path')}</span><h3>${account.plus ? fa(projects.filter(project => project.plan).length)+t(" مسیر شخصی") : t("مسیر شخصی")}</h3><p class="muted">${account.plus?t("تمرین‌ها و پیشرفت روزانه"):t("برنامه و پیگیری پیشرفت با Plus")}</p><div class="form-actions">${link(t("مسیر من و دستیار"),'path')}</div></article>
      <article class="feature"><span class="symbol" aria-hidden="true">${icon('requests')}</span><h3>${fa(incoming.length)} ${locale === 'en' && incoming.length === 1 ? 'new incoming request' : t("درخواست دریافتی جدید")}</h3><p class="muted">${t("پذیرش و پیگیری همکاری‌ها")}</p><div class="form-actions">${link(t("درخواست‌ها"),'requests')}</div></article>
    </div>` + sharedProjectsSection(shared.slice(-3).reverse(),link(t("همه پروژه‌ها"),'projects')) + ownSection;
}
function projectCard(project) {
  return `<article class="card"><div class="row"><h3 dir="auto">${esc(project.title)}</h3>${tag(project.archived ? t("پایان‌یافته") : project.partners.length ? t("در حال همکاری") : t("در انتظار همراه"),'alt')}</div>
    <div class="tags">${tag(project.category)}${tag(fa(project.partners.length+1)+t(" از ")+fa(project.capacity)+t(" عضو"))}</div>
    <p class="muted">${esc(project.description)}</p><div class="actions">${projectLink(project)}</div></article>`;
}
function sharedProjectsSection(projects,action='') {
  if (!projects.length) return '';
  return `<section class="section" aria-labelledby="shared-projects-title">
    <div class="section-head"><h2 id="shared-projects-title">${t("پروژه‌های مشترک")}</h2>${action}</div>
    <div class="grid">${projects.map(project => `<article class="card">
      <div class="row"><h3 dir="auto">${esc(project.title)}</h3>${project.archived ? tag(t("پایان‌یافته"),'alt') : ''}</div>
      <p class="muted">${t("سازنده ·")} ${esc(project.owner)}</p>${link(t("جزئیات پروژه"),'shared/'+project.id)}
    </article>`).join('')}</div></section>`;
}
function projectsPage() {
  const {projects,shared=[]} = user();
  return title(t("پروژه‌های من"),t("در یک پروژهٔ دونفره یا گروهی با همراهانت کار کن.")) +
    `<div class="results-line"><span class="muted">${projectsCount(projects.length)}</span>${button(t("ساخت پروژه"),'new-project')}</div>
    <div class="grid">${projects.length ? [...projects].reverse().map(projectCard).join('') :
      empty(t("پروژه‌ای ثبت نشده"),t("هدف، زمان و تعداد اعضا را مشخص کن."),button(t("ساخت پروژه"),'new-project'))}</div>` + sharedProjectsSection([...shared].reverse());
}
function sharedProject(projectId) {
  const project = user().shared?.find(item => item.id === projectId);
  if (!project) return empty(t("پروژه پیدا نشد"),t("پروژه‌های مشترک حسابت را بررسی کن."),link(t("پروژه‌ها"),'projects'));
  return title(esc(project.title),esc(project.description),t("پروژهٔ مشترک")) +
    `<div class="panel"><dl class="profile-details">${[
      [t("سازنده"),project.owner],[t("حوزه"),t(project.category)],[t("موضوع"),project.skill],[t("هدف"),t(project.goal)],
      [t("زمان‌بندی"),project.schedule],[t("روزها"),t(project.slot)],[t("شیوهٔ همکاری"),t(project.mode)],
      [t("خروجی"),t(project.output)],[t("وضعیت"),project.archived ? t("پایان‌یافته") : t("در حال همکاری")]
    ].map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
    ${link(t("پروژه‌ها"),'projects')}</div>` + workspaceEntry(project.id,project.workspace,false);
}
function profile() {
  const p = user().profile;
  return title(t("پروفایل من"),t("شهر، عکس و جزئیات همکاری‌ات را اضافه کن تا دلیل پیشنهادها دقیق‌تر شود.")) +
    (online ? `<section id="discovery-setting" class="notice" aria-label="${t("نمایش پروفایل")}">${discoverySetting(p.discoverable)}</section>` : '') +
    `<form id="profile" class="panel"><div class="person-head">${avatar(p,true)}<div><h2>${esc(p.name)}</h2><p class="muted">${esc(p.city || t("شهر هنوز مشخص نشده"))}</p></div></div>
    <div class="form-grid" style="margin-top:15px">
      ${input('name',t("نام نمایشی"),p.name,'required maxlength="55"')}
      ${input('city',t("شهر"),p.city,'required maxlength="45"')}
      ${select('category',t("حوزه اصلی"),categories,p.category)}
      ${input('skill',t("مهارت یا موضوع"),p.skill,'required maxlength="80"')}
      ${select('level',t("سطح مهارت"),levels,p.level)}${select('goal',t("هدف همکاری"),goals,p.goal)}
      ${select('time',t("زمان آزاد هفتگی"),times,p.time)}${select('slot',t("روزهای آزاد"),slots,p.slot)}
      ${select('commit',t("میزان تعهد"),commits,p.commit)}${select('mode',t("شیوه همکاری"),modes,p.mode)}
      ${select('style',t("سبک ارتباط"),styles,p.style)}${select('output',t("خروجی مورد انتظار"),outputs,p.output)}
      ${input('interests',t("علایق"),p.interests,'maxlength="160"')}
      ${input('tools',t("ابزارها و امکانات"),p.tools,'maxlength="160"')}
      ${area('experience',t("سوابق فعالیت‌ها و همکاری‌های قبلی"),p.experience,'maxlength="600"')}
      ${area('bio',t("درباره من"),p.bio,'maxlength="600"')}
      ${field('photo',t("عکس پروفایل"),("<input name=\"photo\" type=\"file\" accept=\"image/jpeg,image/png,image/webp\"><small>"+t("JPG، PNG یا WebP تا ۱ مگابایت")+"</small>"))}
      ${field('resume',t("رزومه PDF"),`<input name="resume" type="file" accept=".pdf,application/pdf"><small>${t("حداکثر ۱ مگابایت ·")} ${online?t("فقط در حساب خودت"):t("ذخیره در همین مرورگر")}</small>`)}
      ${p.resume ? `<div class="actions"><a class="btn small soft" href="${esc(p.resume.data)}" download="${esc(p.resume.name)}">${t("دانلود رزومه ذخیره‌شده")}</a>${button(t("حذف رزومه"),'remove-resume',{style:'small outline'})}</div>` : ''}
      ${p.photo ? button(t("حذف عکس"),'remove-photo',{style:'small outline'}) : ''}
    </div><p id="profile-error" class="small-text muted" role="alert"></p><div class="form-actions"><button class="btn">${t("ذخیره پروفایل")}</button></div></form>`;
}
function fileData(file) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(t("خواندن فایل ممکن نبود.")));
    reader.readAsDataURL(file);
  });
}
async function saveProfile(form,data) {
  const error = message => {const output = $('#profile-error'); if (output) output.textContent = message;};
  const accountId = user().id;
  const files = [data.photo,data.resume].filter(file => file?.size);
  if (!data.name.trim() || !data.city.trim() || !data.skill.trim()) return error(t("نام، شهر و مهارت را کامل کن."));
  if (files.some(file => file.size > 1024**2)) return error(t("حجم هر فایل باید حداکثر یک مگابایت باشد."));
  if (data.photo?.size && !['image/jpeg','image/png','image/webp'].includes(data.photo.type)) return error(t("فرمت عکس باید JPG، PNG یا WebP باشد."));
  if (data.resume?.size && (!data.resume.name.toLowerCase().endsWith('.pdf') || !/^%PDF-/.test(await data.resume.slice(0,5).text()))) return error(t("یک فایل PDF معتبر انتخاب کن."));
  const changes = {};
  for (const [key,value] of Object.entries(data)) if (typeof value === 'string') changes[key] = value.trim();
  const submit = form.querySelector('button:not([type=button])');
  submit.disabled = true;
  try {
    if (data.photo?.size) changes.photo = await fileData(data.photo);
    if (data.resume?.size) changes.resume = {name:data.resume.name,data:await fileData(new Blob([data.resume],{type:'application/pdf'}))};
    if (user()?.id !== accountId) return;
    if (await commit((_,account) => {Object.assign(account.profile,changes);})) {render();notify(t("پروفایل ذخیره شد."));}
  } catch (err) {error(err.message);}
  finally {submit.disabled = false;}
}
function projectForm(preset={}, projectId='') {
  const existing = projectById(projectId);
  if (projectId && (!existing || existing.archived)) return;
  draft = {...preset,projectId};
  const p = {...user().profile,...existing,...preset};
  openDialog(t(existing ? "ویرایش پروژه" : "تعریف پروژه"),
    `<form id="project-form" class="stack" data-project="${esc(projectId)}"><div class="form-grid">
      ${input('title',t("عنوان پروژه"),p.title,("required maxlength=\"80\" placeholder=\""+t("مثلاً تمرین مکالمه انگلیسی")+"\""))}
      ${select('category',t("نوع فعالیت"),categories,p.category)}
      ${input('skill',t("مهارت یا موضوع"),p.skill,'required maxlength="80"')}
      ${select('goal',t("هدف"),goals,p.goal)}${select('level',t("سطح موردنیاز"),levels,p.level)}
      ${input('capacity',t("تعداد اعضا، شامل خودت"),p.capacity || 2,'type="number" min="2" max="30" step="1" required')}
      ${select('mode',t("شیوه همکاری"),modes,p.mode)}${select('slot',t("روزهای مناسب"),slots,p.slot)}
      ${select('time',t("زمان آزاد هفتگی"),times,p.time)}${select('commit',t("تعهد هفتگی"),commits,p.commit)}
      ${select('style',t("شیوه ارتباط"),styles,p.style)}${select('output',t("خروجی مورد انتظار"),outputs,p.output)}
      ${input('schedule',t("زمان‌بندی پیشنهادی"),p.schedule,("required maxlength=\"110\" placeholder=\""+t("مثلاً پنجشنبه‌ها ساعت ۱۸")+"\""))}
      ${area('description',t("توضیحات پروژه"),p.description,'required maxlength="600"')}
    </div><div id="capacity-warning" class="notice warning" hidden></div>
    <p id="project-error" class="small-text muted" role="alert"></p><div class="actions"><button class="btn" type="submit">${t("ذخیره پروژه")}</button></div></form>`);
  showCapacity();
}
function showCapacity() {
  const form = $('#project-form');
  if (!form) return;
  const warning = $('#capacity-warning');
  const capacity = Number(form.elements.capacity.value);
  const current = projectById(form.dataset.project);
  warning.hidden = user().plus || capacity <= 2 || capacity === current?.capacity;
  warning.innerHTML = warning.hidden ? '' :
    t("پلن رایگان تا دو نفر، شامل خودت، را پشتیبانی می‌کند. برای ساخت گروه بزرگ‌تر، Plus آزمایشی را فعال کن. ") +
    button(t("مشاهده اشتراک"),'project-pricing',{style:'small outline'});
  form.querySelector('button[type=submit]').disabled = !warning.hidden;
}
async function saveProject(data,projectId='') {
  const capacity = Number(data.capacity);
  const current = projectById(projectId);
  const projectError = message => {const output = $('#project-error');if (output) output.textContent = message;};
  if (projectId && (!current || current.archived)) return projectError(t("پروژه پیدا نشد"));
  if (!Number.isInteger(capacity) || capacity < 2 || capacity > 30) return projectError(t("تعداد اعضا باید یک عدد بین ۲ تا ۳۰ باشد."));
  if (capacity > 2 && !user().plus && capacity !== current?.capacity) {showCapacity();return;}
  if (current && capacity <= current.partners.length) return projectError(t("ظرفیت نمی‌تواند از تعداد اعضای فعلی کمتر باشد."));
  for (const field of ['title','skill','description','schedule']) if (!data[field]?.trim()) return projectError(t("عنوان، موضوع، توضیحات و زمان‌بندی را کامل کن."));
  const changes = {...Object.fromEntries(Object.entries(data).map(([key,value])=>[key,value.trim()])),capacity};
  const project = {...changes,id:id(),partners:[],departed:[],plan:null,created:Date.now(),archived:false};
  if (!await commit((_,account) => {
    if (current) Object.assign(account.projects.find(item=>item.id === current.id),changes);
    else account.projects.push(project);
  })) return;
  draft = null;
  closeDialog();
  navigate('project/'+(current?.id || project.id));
  notify(t(current ? "تغییرات پروژه ذخیره شد." : "پروژه ساخته شد."));
}
function projectMember(project,personId) {
  const record = personById(personId);
  if (!record) return '';
  const person = displayPerson(record);
  const membership = user().plus && person.real && user().requests.find(request=>
    request.real && request.direction === 'outgoing' && request.status === 'accepted' &&
    request.project === project.id && request.person === personId);
  const viewer = membership?.workspaceRole === 'viewer';
  const role = membership ? ' · '+t(viewer ? 'فقط مشاهده' : 'مشارکت') : '';
  return `<div class="row"><div class="person-head">${avatar(person)}<div><b>${esc(person.name)}</b>
    <p class="muted small-text">${esc(person.city)} · ${person.real?t("عضو سینتونیا"):t("عضو نمونه")}${role}</p>
    </div></div><div class="actions">
    ${!project.archived && membership ? button(t(viewer ? 'اجازهٔ مشارکت' : 'تغییر به فقط مشاهده'),'workspace-member-role',
      {value:membership.id,project:viewer?'editor':'viewer',style:'small outline'}) : ''}
    ${project.archived ? '' : button(person.real?t("حذف همراه از پروژه"):t("شبیه‌سازی خروج همراه"),
      'depart',{value:personId,project:project.id,style:'small outline'})}</div></div>`;
}
function projectDetails(project) {
  const available = project.capacity > project.partners.length + 1;
  const candidates = ranked(discoverablePeople().filter(p => !project.partners.includes(p.id) && !project.departed.includes(p.id)),targetFor(project));
  const replacement = project.departed.length > 0 && available;
  const invitations = candidates.filter(entry => entry.person.category === project.category && entry.score >= 42);
  const suggestions = (replacement && !invitations.length ? candidates : invitations).slice(0,6);
  return title(esc(project.title),esc(project.description),t("پروژه‌های من")) +
    `<div class="actions">${link(t("همه پروژه‌ها"),'projects')}${project.archived ? tag(t("پایان‌یافته"),'alt') : button(t("ویرایش پروژه"),'edit-project',{value:project.id,style:'outline',glyph:'edit'})+
      button(t("ثبت پایان پروژه"),'finish-project',{value:project.id,style:'outline'})}</div>
    ${workspaceEntry(project.id,user().plus,true)}
    <section class="section"><div class="dashboard-grid">
      <div class="feature"><h3>${t("زمان‌بندی")}</h3><p class="muted">${esc(project.schedule)} · ${esc(t(project.slot))} · ${esc(t(project.mode))}</p></div>
      <div class="feature"><h3>${t("هدف همکاری")}</h3><p class="muted">${esc(t(project.goal))} · ${esc(t(project.output))} · ${esc(t(project.level))}</p></div>
      <div class="feature"><h3>${t("مسیر پروژه")}</h3><p class="muted">${user().plus ? (project.plan ? fa(progress(project))+t("٪ پیشرفت") : t("هنوز برنامه‌ای ساخته نشده")) : t("برنامهٔ شخصی با Plus")}</p><div class="form-actions">${link(t("مسیر من و دستیار"),'path/'+project.id,'soft')}</div></div>
    </div></section>
    <section class="panel"><div class="row"><h2>${t("اعضای پروژه")}</h2>${tag(fa(project.partners.length+1)+t(" از ")+fa(project.capacity)+t(" عضو"),'alt')}</div>
      <p class="muted">${esc(user().profile.name)} ${t("· سازنده")}</p>
      ${project.partners.map(personId=>projectMember(project,personId)).join('')}
      ${replacement && !project.archived ? ("<p class=\"notice\">"+t("برای جای خالی پروژه همراه تازه پیشنهاد می‌شود. پیشرفت ثبت‌شده در همان پروژه باقی می‌ماند.")+"</p>") : ''}
    </section>
    ${!project.archived && available ? `<section class="section"><div class="section-head"><div><h2>${replacement?t("پیشنهاد همراه جایگزین"):t("همراهان پیشنهادی پروژه")}</h2><p>${t("ترتیب پیشنهادها بر اساس مشخصات همین پروژه است.")}</p></div></div>
    <div class="grid">${suggestions.length ? suggestions.map(entry => card(entry,project.id)).join('') : empty(t("هنوز همراهی با تناسب کافی پیدا نشده"),t("می‌توانی قدم‌های اول پروژه را با دستیار شروع کنی."),link(t("ساخت برنامه شروع"),'path/'+project.id,'soft'))}</div></section>` : ''}`;
}
const activities = {
  'یادگیری زبان':["یک نمونهٔ کوتاه ضبط کن و سطح فعلی‌ات را بسنج.","واژه‌های مرتبط با موضوع را انتخاب و در سه جمله استفاده کن.","یک نمونه مکالمه گوش کن و پاسخ کوتاه ضبط کن.","اشتباه‌های تمرین قبلی را مرور کن و یک بار دیگر اجرا کن.","یک سناریوی گفت‌وگو بساز و برای دو نقش پاسخ بنویس.","یک نمونهٔ جدید ضبط کن و آن را با نمونهٔ اولیه مقایسه کن."],
  'هنر و موسیقی':["یک تمرین پایه اجرا کن و نمونهٔ اول را ثبت کن.","سه نمونه الهام‌بخش پیدا کن و وجه مشترکشان را بنویس.","نسخهٔ کوتاهی از اثر را تمرین یا طراحی کن.","روی یک نقطهٔ دشوار اثر کار کن و آن را دوباره ثبت کن.","دو اجرای متفاوت را امتحان و نتیجه‌ها را مقایسه کن.","بهترین نسخه را آماده کن و دو موضوع برای گرفتن بازخورد مشخص کن."],
  'مهارت‌آموزی':["مهارت را به بخش‌های کوچک تقسیم کن و یک نمونهٔ اولیه بساز.","یک منبع کوتاه مرور کن و یک تمرین عملی انجام بده.","تمرین را با یک محدودیت واقعی تکرار کن.","بازخوردی برای کار خودت بنویس و یک بخش را بهبود بده.","همان مهارت را در یک مثال تازه به کار ببر.","نمونه‌های تمرین را مرتب کن و دستاوردت را مستند کن."],
  'فناوری و پروژه':["مسئله، کاربر و کوچک‌ترین خروجی قابل تحویل را بنویس.","ورودی، خروجی و معیار موفقیت یکی از بخش‌ها را مشخص کن.","یک نمونهٔ کوچک بساز و فرض اصلی‌ات را امتحان کن.","نمونه را بررسی کن و نتیجهٔ یک آزمایش را ثبت کن.","یک بخش را کامل کن و مراحل بازتولیدش را بنویس.","یک نسخهٔ قابل ارائه آماده کن و کارهای باز را فهرست کن."]
};
function historyFor(project) {
  return [...user().projects].reverse().find(previous => previous.id !== project.id &&
    previous.category === project.category && (previous.plan?.tasks.some(task => task.done) || previous.lesson || previous.departed.length));
}
function createPlan(project,days) {
  const history = historyFor(project);
  const sequence = activities[project.category] || activities[categories[2]];
  const taskFor = (index, language) => {
    const message = text => translate(text,language);
    if (index === 0) {
      if (history?.lesson) return message('یادداشت پروژهٔ «')+history.title+
        message('» را مرور کن و این آموخته را به یک اقدام تبدیل کن. ')+history.lesson;
      if (history?.departed.length) return message('در پروژهٔ «')+history.title+
        message('» یکی از همراهان خارج شد. مسئولیت‌ها و فایل‌های لازم برای ادامهٔ کار را از همان ابتدا ثبت کن.');
      if (history) return message('از قدم‌هایی که در پروژهٔ «')+history.title+
        message('» کامل کردی، یک تمرین مشابه برای این پروژه انتخاب کن.');
      return message('وضعیت فعلی و یک معیار ساده برای سنجش پیشرفت را یادداشت کن.');
    }
    if (index === days-1) return message('برای «')+project.title+message('» نتیجه و قدم بعدی را ثبت کن.');
    if (index % 7 === 6) return message('تمرین‌های این هفته را مرور کن و زمان‌بندی هفتهٔ بعد را تنظیم کن.');
    const step = message(sequence[(index-1) % sequence.length]);
    if (language === 'en') {
      const topic = project.skill === baseline.skill ? message(baseline.skill) : project.skill;
      return (index > 6 ? 'Use a new example for “' : 'For “')+topic+'”: '+step;
    }
    return (index > 6 ? 'با یک نمونهٔ تازه برای «' : 'برای «')+project.skill+'»، '+step;
  };
  const tasks = Array.from({length:days},(_,index) => ({
    done:false, text:taskFor(index,'fa'), english:taskFor(index,'en')
  }));
  return {days,tasks,source:history?.title || ''};
}
function displayTask(task) {
  if (locale === 'fa') return task.text;
  if (task.english) return task.english;
  const exact = t(task.text);
  if (exact !== task.text) return exact;
  const exercise = /^(برای «|با یک نمونهٔ تازه برای «)(.+)»، (.+)$/.exec(task.text);
  if (exercise) {
    const topic = exercise[2] === baseline.skill ? t(baseline.skill) : exercise[2];
    return (exercise[1] === 'برای «' ? 'For “' : 'Use a new example for “')+topic+'”: '+t(exercise[3]);
  }
  for (const [before,after] of [
    ['یادداشت پروژهٔ «','» را مرور کن و این آموخته را به یک اقدام تبدیل کن. '],
    ['در پروژهٔ «','» یکی از همراهان خارج شد. مسئولیت‌ها و فایل‌های لازم برای ادامهٔ کار را از همان ابتدا ثبت کن.'],
    ['از قدم‌هایی که در پروژهٔ «','» کامل کردی، یک تمرین مشابه برای این پروژه انتخاب کن.'],
    ['برای «','» نتیجه و قدم بعدی را ثبت کن.']
  ]) {
    if (!task.text.startsWith(before)) continue;
    const boundary = task.text.indexOf(after,before.length);
    if (boundary !== -1) return t(before)+task.text.slice(before.length,boundary)+t(after)+task.text.slice(boundary+after.length);
  }
  return task.text;
}
function pathPage(project) {
  if (!user().plus) return plusRequired(t("مسیر من و دستیار"),t("برنامهٔ شخصی ۷، ۱۴ یا ۳۰ روزه بساز و قدم‌هایت را دنبال کن."));
  const projects = user().projects;
  if (!projects.length) return title(t("مسیر من و دستیار"),t("یک هدف تعریف کن تا برنامهٔ شخصی‌ات از همان روز اول شروع شود.")) +
    empty(t("هنوز هدفی ثبت نشده"),t("برای یک فعالیت یا پروژهٔ تازه هدف تعریف کن."),button(t("تعریف هدف جدید"),'new-project'));
  const chosen = project || projects[projects.length-1];
  const plan = chosen.plan;
  const pct = progress(chosen);
  return title(t("مسیر من و دستیار"),t("برای هدفت قدم‌های روزانه بساز و پیشرفتت را دنبال کن.")) +
    `<div class="panel"><div class="row">${select('path-project',t("انتخاب پروژه"),projects.map(p=>[p.id,p.title]),chosen.id)}${button(t("تعریف هدف جدید"),'new-project',{style:'outline'})}</div>
    <div class="row"><h2>${esc(chosen.title)}</h2>${projectLink(chosen,t("همراهان پروژه"))}</div>
    ${plan ? `<p class="muted" id="progress-label">${fa(pct)}${t("٪ پیشرفت ·")} ${fa(plan.tasks.filter(task=>task.done).length)} ${t("از")} ${fa(plan.days)} ${t("قدم")}</p>
      <progress class="progress" id="progress" max="100" value="${pct}" aria-labelledby="progress-label"></progress>
      ${plan.source ? `<p class="notice small-text">${t("برنامه از تجربهٔ پروژهٔ «")}${esc(plan.source)}${t("» استفاده می‌کند.")}</p>` : ''}
      <ol class="tasks">${plan.tasks.map((task,index) => `<li><label class="task"><input type="checkbox" data-task="${index}" data-project="${chosen.id}" ${task.done?'checked':''}><span><b>${t("روز")} ${fa(index+1)}</b> · ${esc(displayTask(task))}</span></label></li>`).join('')}</ol>` :
      `<p class="muted">${t("برای شروع، مدت برنامه را انتخاب کن. تمرین‌ها با موضوع پروژه و در صورت وجود، تجربهٔ پروژه‌های قبلی‌ات تنظیم می‌شوند.")}</p>
      <form id="make-plan" class="actions form-actions" data-project="${chosen.id}">${select('days',t("مدت برنامه"),[[7,t("۷ روز")],[14,t("۱۴ روز")],[30,t("۳۰ روز")]],7)}<button class="btn" style="align-self:end">${t("ساخت برنامه")}</button></form>`}
    </div>`;
}


const statusLabels = {pending:t("در انتظار پاسخ"),accepted:t("پذیرفته‌شده"),declined:t("رد شده"),cancelled:t("لغو شده"),departed:t("همکاری پایان یافت")};
function invite(personId,projectId) {
  const record = personById(personId);
  if (!record) return;
  const person = displayPerson(record);
  const selected = projectById(projectId);
  if (selected && (selected.archived || selected.partners.length + 1 >= selected.capacity)) return notify(t("این پروژه جای خالی ندارد."));
  const options = user().projects.filter(project => !project.archived && project.partners.length + 1 < project.capacity &&
    !project.partners.includes(personId) && !project.departed.includes(personId)).map(project => [project.id,project.title]);
  openDialog(t("درخواست همکاری با ")+person.name,
    `<form id="invite-form" class="stack" data-person="${personId}">
    ${person.real ? invitationQuota() : ''}
    ${select('project',t("پروژه مرتبط"),options,selected?.id || '',t("گفت‌وگوی اولیه"))}
    ${area('message',t("پیام همکاری"),'',("required maxlength=\"500\" placeholder=\""+t("هدفت و زمانی را که برای همکاری در نظر داری بنویس.")+"\""))}
    <p class="muted small-text">${person.real ? t("درخواست در حساب این عضو نمایش داده می‌شود.") : t("ارسال و پاسخ برای پروفایل نمونه شبیه‌سازی می‌شوند.")}</p>
    <p id="invite-error" role="alert"></p><div><button class="btn">${t("ارسال درخواست")}</button></div></form>`);
}
async function sendInvite(form,data) {
  const personId = form.dataset.person;
  const text = data.message.trim();
  const project = projectById(data.project);
  const fail = message => {$('#invite-error').textContent = message;};
  if (!text) return fail(t("پیام درخواست را وارد کن."));
  if (data.project && (!project || project.archived || project.partners.length + 1 >= project.capacity ||
      project.partners.includes(personId) || project.departed.includes(personId))) return fail(t("این همراه را نمی‌توان به پروژهٔ انتخابی اضافه کرد."));
  if (user().requests.some(r => r.direction === 'outgoing' && r.person === personId && r.project === data.project &&
      ['pending','accepted'].includes(r.status))) return fail(t("درخواستی فعال برای این همراه و پروژه ثبت شده است."));
  const real = personId.startsWith('u-');
  const saved = real
    ? await mutateOnline('invitations','POST',{person:personId,project:data.project,message:text},fail)
    : await commit((_,account) => account.requests.push({id:id(),direction:'outgoing',person:personId,project:data.project,message:text,status:'pending',created:Date.now()}));
  if (!saved) return;
  closeDialog();
  requestView = 'outgoing';
  navigate('requests');
  notify(real ? t("درخواست همکاری ارسال شد.") : t("درخواست آزمایشی ثبت شد."));
}
function requestsPage() {
  const requests = user().requests.filter(request => request.direction === requestView).reverse();
  return title(t("درخواست‌های همکاری"),t("درخواست‌های دریافتی و ارسالی را پیگیری کن.")) +
    `<p class="notice small-text">${online ? t("درخواست اعضای سینتونیا با پاسخ خودشان به‌روز می‌شود. پاسخ پروفایل‌های نمونه شبیه‌سازی است.") : t("درخواست‌ها و پاسخ پروفایل‌های نمونه در همین مرورگر شبیه‌سازی می‌شوند.")}</p>
    ${invitationQuota()}<div class="actions" style="margin-bottom:12px">
      ${button(t("دریافتی"),'request-view',{value:'incoming',style:requestView==='incoming'?'':'outline',form:'aria-pressed="'+(requestView==='incoming')+'"'})}
      ${button(t("ارسالی"),'request-view',{value:'outgoing',style:requestView==='outgoing'?'':'outline',form:'aria-pressed="'+(requestView==='outgoing')+'"'})}
    </div><div class="stack">${requests.length ? requests.map(requestCard).join('') :
      empty(t("درخواستی در این بخش نیست"),t("پروفایل‌ها را در بخش کشف همراهان ببین."),link(t("کشف همراهان"),'discover'))}</div>`;
}
function requestCard(request) {
  const person = displayPerson(request.contact || personById(request.person));
  const project = projectById(request.project);
  const isIncoming = request.direction === 'incoming';
  let controls = '';
  if (request.status === 'pending') {
    controls = isIncoming ?
      button(t("پذیرش"),'accept',{value:request.id})+button(t("رد درخواست"),'decline',{value:request.id,style:'outline'}) :
      (request.real ? '' : button(t("شبیه‌سازی پذیرش"),'accept',{value:request.id,style:'soft'})+
      button(t("شبیه‌سازی رد"),'decline',{value:request.id,style:'outline'}))+
      button(t("لغو درخواست"),'cancel-request',{value:request.id,style:'outline'});
  }
  if (request.status === 'accepted' && !project && (!request.real || !isIncoming)) {
    controls = button(t("افزودن به پروژه"),'attach-picker',{value:request.id,style:'soft'});
  }
  if (request.status === 'accepted' && project) controls = projectLink(project,t("پروژه مرتبط"));
  if (request.status === 'accepted' && request.real && isIncoming && request.projectTitle) {
    controls = link(t("مشاهدهٔ پروژه"),'shared/'+request.id);
  }
  return `<article class="panel"><div class="row"><div class="person-head">${avatar(person)}<div><h3>${esc(person.name)}</h3><p class="muted small-text">${esc(person.city)} · ${personKind(person)}</p></div></div>${tag(statusLabels[request.status],'alt')}</div>
    <p dir="auto">${esc(request.demoGreeting ? t(request.message) : request.message)}</p><p class="muted small-text">${esc(project?.title || request.projectTitle || t("گفت‌وگوی اولیه"))} · ${new Date(request.created).toLocaleDateString(displayLocale)}</p>
    ${controls ? `<div class="actions form-actions">${controls}</div>` : ''}</article>`;
}
async function changeRequest(requestId,status) {
  const request = user().requests.find(item => item.id === requestId && item.status === 'pending');
  if (!request) return;
  if (request.real) {
    if (await mutateOnline('invitations/'+requestId,'PATCH',{status})) {render();notify(t("وضعیت درخواست ثبت شد."));}
    return;
  }
  const project = projectById(request.project);
  if (status === 'accepted' && request.project &&
      (!project || project.archived || project.partners.length+1 >= project.capacity || project.departed.includes(request.person) || project.partners.includes(request.person))) {
    return notify(t("امکان افزودن همراه به این پروژه وجود ندارد. ظرفیت یا وضعیت پروژه را بررسی کن."));
  }
  if (await commit((_,account) => {
    account.requests.find(item => item.id === requestId).status = status;
    if (status === 'accepted' && project) account.projects.find(item => item.id === project.id).partners.push(request.person);
  })) {render();notify(t("وضعیت درخواست ثبت شد."));}
}
function attachPicker(requestId) {
  const request = user().requests.find(item => item.id === requestId && item.status === 'accepted');
  if (!request || request.project || request.real && request.direction !== 'outgoing') return;
  const options = user().projects.filter(project => !project.archived && project.partners.length + 1 < project.capacity &&
    !project.partners.includes(request.person) && !project.departed.includes(request.person));
  openDialog(t("افزودن همراه به پروژه"),options.length ?
    `<form id="attach" class="stack" data-request="${requestId}">${select('project',t("پروژه"),options.map(p=>[p.id,p.title]))}<div><button class="btn">${t("افزودن همراه")}</button></div></form>` :
    empty(t("پروژهٔ قابل انتخاب پیدا نشد"),t("یک پروژه با ظرفیت آزاد بساز و دوباره امتحان کن."),button(t("ساخت پروژه"),'new-project')));
}
async function attach(form,data) {
  const request = user().requests.find(item => item.id === form.dataset.request && item.status === 'accepted' && !item.project);
  const project = projectById(data.project);
  if (!request || !project || project.archived || project.partners.length+1 >= project.capacity ||
      project.partners.includes(request.person) || project.departed.includes(request.person)) return notify(t("افزودن همراه ممکن نیست."));
  const saved = request.real
    ? await mutateOnline('invitations/'+request.id,'PATCH',{status:'attach',project:project.id})
    : await commit((_,account) => {
    account.requests.find(item => item.id === request.id).project = project.id;
    account.projects.find(item => item.id === project.id).partners.push(request.person);
  });
  if (saved) {closeDialog();navigate('project/'+project.id);notify(t("همراه به پروژه اضافه شد."));}
}
function showPerson(personId,projectId) {
  const person = personById(personId);
  if (!person) return;
  const project = projectById(projectId);
  const match = compatibility(person,targetFor(project));
  const p = displayPerson(person);
  const fields = [[t("شهر"),p.city],[t("زمینه"),p.category],[t("مهارت"),p.skill],[t("سطح"),p.level],[t("هدف"),p.goal],[t("زمان هفتگی"),p.time],
    [t("روزها"),p.slot],[t("تعهد"),p.commit],[t("شیوه همکاری"),p.mode],[t("سبک ارتباط"),p.style],[t("خروجی"),p.output],
    [t("علایق"),p.interests],[t("سوابق"),p.experience],[t("ابزارها"),p.tools]];
  openDialog(p.name,
    `<div class="person-head">${avatar(p,true)}<div><p class="muted">${esc(p.city)} · ${personKind(p)}</p><p>${esc(p.bio)}</p></div><span class="score">${percent(match.score)}</span></div>
    <div class="notice"><b>${t("دلیل پیشنهاد")}</b><p>${esc(match.reasons.join(comma) || t("معیار مشترک دقیقی پیدا نشد."))}</p><p class="small-text">${project?t("مقایسه با مشخصات پروژه"):user()?t("مقایسه با پروفایل تو"):t("مقایسه با یک هدف نمونه برای بازدیدکنندگان")}</p></div>
    <dl class="profile-details">${fields.map(([label,value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
    <div class="actions">${project?.partners.includes(p.id) ? tag(t("عضو پروژه")) : button(t("درخواست همکاری"),'invite',{value:p.id,project:projectId})}</div>`);
}
const handlers = {
  close:closeDialog,
  login:() => auth('login'),
  signup:() => auth('signup'),
  logout:async () => {
    const signedOut = online ? await mutateOnline('logout','POST',{}) : await commit(next => {next.session=null;});
    if (signedOut) {
      draft=null;pending=null;filters={};requestView='incoming';
      closeDialog();navigate('home');notify(t("از حساب خارج شدی."));
    }
  },
  'reset-filters':() => {filters={};render();},
  person:({value,project}) => showPerson(value,project),
  invite:args => {if (requireAccount('invite',args)) invite(args.value,args.project);},
  'new-project':args => {if (requireAccount('new-project',args)) projectForm(args.draft);},
  'edit-project':({value}) => {if (user()) projectForm({},value);},
  'resume-draft':() => {if (user() && draft) projectForm(draft,draft.projectId);},
  'workspace-member-role':async ({value,project}) => {
    if (await mutateOnline('invitations/'+value,'PATCH',{workspaceRole:project})) {
      render();notify(t("دسترسی عضو به‌روز شد."));
    }
  },
  'project-pricing':() => {
    const form = $('#project-form');
    draft = {...Object.fromEntries(new FormData(form)),projectId:form.dataset.project};
    closeDialog();
    navigate('pricing');
  },
  upgrade:args => {
    if (!requireAccount('upgrade',args)) return;
    if (user().plus) return;
    openDialog(t("فعال‌سازی آزمایشی Plus"),
      `<p class="muted">${t("با فعال‌سازی، مسیر شخصی، پروژه‌های گروهی و ابزارهای همکاری Plus برای این حساب فعال می‌شوند. هزینه‌ای دریافت نمی‌شود.")}</p><div class="actions form-actions">${button(t("فعال‌سازی Plus آزمایشی"),'confirm-upgrade')}${button(t("انصراف"),'close',{style:'outline'})}</div>`);
  },
  'confirm-upgrade':async () => {
    if (!user()) return;
    const upgraded = online ? await mutateOnline('plus','POST',{}) : await commit((_,account) => {account.plus=true;});
    if (!upgraded) return;
    closeDialog();render();notify(t("Plus آزمایشی فعال شد."));
    if (draft) projectForm(draft,draft.projectId);
  },
  'discovery-setting':async ({value}) => {
    if (!online || !user()) return;
    const enabled = value === 'show';
    if (!await commit((_,account) => {account.profile.discoverable = enabled;})) return;
    const setting = $('#discovery-setting');
    if (setting) {
      setting.innerHTML = discoverySetting(enabled);
      setting.querySelector('button').focus();
    } else render();
    notify(enabled ? t("پروفایلت در کشف همراهان نمایش داده می‌شود.") : t("پروفایلت از کشف همراهان پنهان شد."));
  },
  'remove-photo':async () => {if (user() && await commit((_,account) => {delete account.profile.photo;})) {render();notify(t("عکس حذف شد."));}},
  'remove-resume':async () => {if (user() && await commit((_,account) => {delete account.profile.resume;})) {render();notify(t("رزومه حذف شد."));}},
  'request-view':({value}) => {requestView=value;render();},
  accept:({value}) => changeRequest(value,'accepted'),
  decline:({value}) => changeRequest(value,'declined'),
  'cancel-request':({value}) => changeRequest(value,'cancelled'),
  'attach-picker':({value}) => attachPicker(value),
  depart:({value,project}) => {
    const p = projectById(project);
    if (!p || p.archived || !p.partners.includes(value)) return;
    const person = displayPerson(personById(value));
    openDialog(person.real ? t("حذف همراه") : t("شبیه‌سازی خروج همراه"),
      `<p>${esc(person.name)} ${t("از اعضای پروژه حذف می‌شود و قدم‌های ثبت‌شده حفظ می‌شوند.")}</p><div class="actions form-actions">${button(person.real?t("حذف همراه"):t("ثبت خروج آزمایشی"),'confirm-depart',{value,project})}${button(t("انصراف"),'close',{style:'outline'})}</div>`);
  },
  'confirm-depart':async ({value,project}) => {
    const p = projectById(project);
    if (!p || p.archived || !p.partners.includes(value)) return;
    if (value.startsWith('u-')) {
      const request = user().requests.find(r=>r.real && r.project === project && r.person === value && r.status === 'accepted');
      if (request && await mutateOnline('invitations/'+request.id,'PATCH',{status:'departed'})) {closeDialog();render();notify(t("همراه از پروژه حذف شد."));}
      return;
    }
    if (!await commit((_,account) => {
      const current = account.projects.find(item => item.id === project);
      current.partners = current.partners.filter(person => person !== value);
      current.departed.push(value);
      account.requests.filter(r => r.project === project && r.person === value && r.status === 'accepted').forEach(r => {r.status='departed';});
    })) return;
    closeDialog();render();notify(t("خروج آزمایشی ثبت شد. همراهان جایگزین در صفحه پروژه نمایش داده می‌شوند."));
  },
  'finish-project':({value}) => {
    const project = projectById(value);
    if (!project || project.archived) return;
    openDialog(t("ثبت پایان پروژه"),`<form id="finish" class="stack" data-project="${project.id}">
      <p class="muted">${t("دستیار می‌تواند از این آموخته در برنامه‌ریزی پروژه‌های بعدی استفاده کند.")}</p>
      ${area('lesson',t("آموخته از همکاری"),'',("maxlength=\"450\" placeholder=\""+t("مثلاً جلسه‌های کوتاه‌تر به حفظ استمرار کمک کردند.")+"\""))}
      <div><button class="btn">${t("ثبت پایان پروژه")}</button></div></form>`);
  },
  route:({value}) => navigate(value)
};
function act(action,args={}) {return handlers[action]?.(args);}
function selectedPage() {
  const hash = location.hash.slice(1);
  const [route] = hash.split('/');
  if (Object.hasOwn(publicPages,route) || Object.hasOwn(privatePages,route) || ['project','shared','workspace'].includes(route)) return hash;
  return 'home';
}
function navigate(next) {
  if (location.hash !== '#'+next) history.pushState(null,'','#'+next);
  page = next;
  $('#nav').classList.remove('open');
  $('#menu-button').setAttribute('aria-expanded','false');
  render();
  window.scrollTo({top:0,behavior:'instant'});
  $('#main').focus({preventScroll:true});
  if (online && user() && /^(dashboard|discover|requests|projects?|shared|path)(\/|$)/.test(next)) {
    refreshAccount().then(changed => {
      if (changed && page === next && !saving && !$('#dialog').open && !['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)) render();
    }).catch(() => {});
  }
}
function render() {
  const [route,projectId] = page.split('/');
  const account = user();
  const menu = account ? {home:t("خانه"),dashboard:t("داشبورد"),discover:t("کشف همراهان"),projects:t("پروژه‌ها"),path:t("مسیر من و دستیار"),requests:t("درخواست‌ها"),guide:t("راهنما"),pricing:t("اشتراک")} : publicPages;
  $('#nav').innerHTML = Object.entries(menu).filter(([key])=>key !== 'path' || account?.plus).map(([key,label]) =>
    `<a href="#${key}" ${key === route || key === 'projects' && ['project','shared','workspace'].includes(route) ? 'aria-current="page"' : ''}>${icon(key)}<span>${t(label)}</span></a>`).join('');
  $('#account-actions').innerHTML = account ? (account.role === 'admin' ? ("<a class=\"btn small outline\" href=\"/admin\">"+t("مدیریت")+"</a>") : '')+link(t("پروفایل"),'profile','soft','profile')+button(t("خروج"),'logout',{style:'outline'}) :
    button(t("ورود"),'login',{style:'outline'})+button(t("ثبت‌نام"),'signup');
  const views = {home,discover,guide,pricing,dashboard,projects:projectsPage,path:pathPage,requests:requestsPage,profile};
  const project = projectById(projectId);
  const restricted = Object.hasOwn(privatePages,route) || ['project','shared','workspace'].includes(route);
  let content;
  if (restricted && !account) {
    content = title(online ? t("حساب سینتونیا") : t("حساب آزمایشی"),t("برای دیدن این بخش وارد حساب شو.")) +
      empty(t("ورود یا ثبت‌نام"),t("پس از ورود به همین بخش برمی‌گردی."),button(t("ورود"),'protected-route',{value:page}));
  } else if (route === 'shared') {
    content = sharedProject(projectId);
  } else if (route === 'workspace') {
    content = workspacePage(projectId);
  } else if (route === 'project') {
    content = project ? projectDetails(project) : empty(t("پروژه پیدا نشد"),t("پروژه‌های حساب فعلی را بررسی کن."),link(t("پروژه‌ها"),'projects'));
  } else {
    content = (Object.hasOwn(views,route) ? views[route] : home)(project);
  }
  $('#main').innerHTML = content;
  if (online) $('#storage-note').textContent = t("حساب و پیشرفت روی سرور ذخیره می‌شوند.");
  if (route === 'discover') updateResults();
  if (route === 'workspace') loadWorkspace();
}
handlers['protected-route'] = ({value}) => requireAccount('route',{value});
document.addEventListener('click', event => {
  const action = event.target.closest('[data-action]');
  const anchor = event.target.closest('a[href^="#"]');
  if (action) {
    const {action:name,value,project} = action.dataset;
    act(name,{value,project});
  } else if (anchor && anchor.getAttribute('href') !== '#main' && event.button === 0 &&
      !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();closeDialog();navigate(anchor.hash.slice(1));
  }
});
$('#menu-button').addEventListener('click', event => {
  event.currentTarget.setAttribute('aria-expanded',String($('#nav').classList.toggle('open')));
});
$('#dialog').addEventListener('close',() => {if (!$('#dialog').open) pending = null;});
document.addEventListener('input',event => {
  const form = event.target.form;
  if (form?.id === 'workspace-form') rememberWorkspaceDraft(event.target);
  if (form?.id === 'filters') {
    filters = Object.fromEntries(new FormData(form));
    updateResults();
  }
  if (form?.id === 'project-form' && event.target.name === 'capacity') showCapacity();
});
document.addEventListener('change',async event => {
  const control = event.target;
  if (control.name === 'path-project') navigate('path/'+control.value);
  if (Object.hasOwn(control.dataset,'goalId')) return setWorkspaceGoal(control);
  if (!user()?.plus || !Object.hasOwn(control.dataset,'task')) return;
  const project = projectById(control.dataset.project);
  const index = Number(control.dataset.task);
  if (!project?.plan?.tasks[index]) return;
  const checked = control.checked;
  control.disabled = true;
  const saved = await commit((_,account) => {account.projects.find(p=>p.id===project.id).plan.tasks[index].done=checked;});
  control.disabled = false;
  control.checked = projectById(project.id)?.plan?.tasks[index]?.done ?? !checked;
  const current = projectById(project.id);
  if (!control.isConnected || !current?.plan || !saved && !online) return;
  const count = current.plan.tasks.filter(task=>task.done).length;
  $('#progress').value = progress(current);
  $('#progress-label').textContent = fa(progress(current))+t("٪ پیشرفت · ")+fa(count)+t(" از ")+fa(current.plan.days)+t(" قدم");
});
document.addEventListener('submit',async event => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  if (form.id === 'auth') return submitAuth(form,data);
  if (!user()) return;
  if (form.id === 'workspace-form') return saveWorkspaceForm(form,data);
  if (form.id === 'edit-workspace-goal') return saveGoalEdit(form,data);
  if (form.id === 'profile') saveProfile(form,data).catch(() => notify(t("خواندن فایل یا ذخیرهٔ پروفایل ممکن نبود.")));
  if (form.id === 'project-form') return saveProject(data,form.dataset.project);
  if (form.id === 'invite-form') sendInvite(form,data);
  if (form.id === 'attach') attach(form,data);
  if (form.id === 'make-plan' && user().plus) {
    const project = projectById(form.dataset.project);
    const days = Number(data.days);
    if (project && !project.plan && [7,14,30].includes(days) &&
      await commit((_,account) => {account.projects.find(p => p.id === project.id).plan = createPlan(project,days);})) {render();notify(t("برنامهٔ شروع آماده است."));}
  }
  if (form.id === 'finish') {
    const project = projectById(form.dataset.project);
    if (project && !project.archived && await commit((_,account) => {
      const item = account.projects.find(p => p.id === project.id);
      item.archived = true;
      item.lesson = data.lesson.trim();
    })) {closeDialog();render();notify(t("پایان پروژه ثبت شد."));}
  }
});
window.addEventListener('popstate',() => {closeDialog();page=selectedPage();render();});
window.addEventListener('hashchange',() => {page=selectedPage();render();});
// __WORKSPACE__
document.addEventListener('sintonia:language-change',rememberLanguageDraft);
page=selectedPage();
function initialRender() {
  render();
  restoreLanguageDraft();
}
if (online) {
  refreshAccount().catch(() => notify(t("ارتباط با سرور برقرار نشد."))).finally(initialRender);
} else initialRender();

