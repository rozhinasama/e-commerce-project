'use strict';

const $ = selector => document.querySelector(selector);
const fa = value => value.toLocaleString(displayLocale);
const form = $('#sign-in');
const dashboard = $('#dashboard');
const signOut = $('#sign-out');
let users = [];
let currentAccount;

async function api(path, method='GET', body={}) {
  const options = method === 'GET' ? {} : {
    method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
  };
  if (method !== 'GET' && path !== 'login' && currentAccount) options.headers['X-Sintonia-Account'] = currentAccount;
  const response = await fetch('/api/'+path, options);
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(t(result.error)), {status:response.status});
  return result;
}

function status(message='', error=false) {
  const output = $('#status');
  output.textContent = message;
  output.classList.toggle('error', error);
}

function showAccount(account) {
  currentAccount = account?.id;
  const admin = account?.role === 'admin';
  form.hidden = !!account;
  signOut.hidden = !account;
  dashboard.hidden = !admin;
  if (!admin) {
    users = [];
    $('#users').replaceChildren();
    $('#stats').replaceChildren();
    status(account ? t("این حساب دسترسی مدیریت ندارد. برای ورود با حساب مدیر، خارج شو.") : '', !!account);
  }
  return admin;
}

function renderUsers() {
  const query = $('#search').value.trim().toLowerCase();
  const rows = users.filter(user => [user.name,user.alias].some(value => value.toLowerCase().includes(query)));
  const table = $('#users');
  table.replaceChildren();
  for (const user of rows) {
    const row = table.insertRow();
    const identity = row.insertCell();
    const name = document.createElement('strong');
    name.textContent = user.name;
    const alias = document.createElement('small');
    alias.dir = 'auto';
    alias.textContent = user.alias;
    identity.append(name, document.createElement('br'), alias);
    row.insertCell().textContent = user.active ? t("فعال") : t("غیرفعال");
    row.insertCell().textContent = fa(user.projects);
    row.insertCell().textContent = user.role === 'admin' ? t("مدیر") : user.plus ? 'Plus' : t("رایگان");
    const actions = row.insertCell();
    if (user.role === 'admin') continue;
    const buttons = document.createElement('div');
    buttons.className = 'user-actions';
    for (const [field,label] of [
      ['active',user.active ? t("غیرفعال‌کردن حساب") : t("فعال‌کردن حساب")],
      ['plus',user.plus ? t("برداشتن Plus") : t("فعال‌کردن Plus")]
    ]) {
      const button = document.createElement('button');
      button.className = 'secondary';
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => updateUser(user,field,buttons));
      buttons.append(button);
    }
    actions.append(buttons);
  }
  if (!rows.length) {
    const cell = table.insertRow().insertCell();
    cell.colSpan = 5;
    cell.textContent = t("حسابی پیدا نشد.");
  }
}

async function loadUsers() {
  const data = await api('admin/users');
  users = data.users;
  $('#stats').replaceChildren(...[
    [t("حساب‌ها"),users.length], [t("حساب فعال"),users.filter(user=>user.active).length],
    [t("پروژه‌ها"),users.reduce((total,user)=>total+user.projects,0)], [t("درخواست همکاری"),data.requests]
  ].map(([label,value]) => {
    const block = document.createElement('div');
    const term = document.createElement('dt');
    const number = document.createElement('dd');
    term.textContent = label;
    number.textContent = fa(value);
    block.append(term,number);
    return block;
  }));
  renderUsers();
}

function report(error) {
  if ([401,412].includes(error.status)) showAccount(null);
  status(error.status ? error.message : t("ارتباط با سرور برقرار نشد. دوباره امتحان کن."), true);
}

async function updateUser(user, field, buttons) {
  if (field === 'active' && user.active && !confirm(t("با غیرفعال‌کردن «")+user.name+t("»، نشست‌های باز این حساب بسته می‌شوند. ادامه می‌دهی؟"))) return;
  for (const button of buttons.children) button.disabled = true;
  try {
    await api('admin/users/'+user.id,'PATCH',{[field]:!user[field]});
    await loadUsers();
    status(t("وضعیت حساب به‌روز شد."));
  } catch (error) {report(error);}
  finally {for (const button of buttons.children) button.disabled = false;}
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const {account} = await api('login','POST',Object.fromEntries(new FormData(form)));
    form.reset();
    if (showAccount(account)) {status();await loadUsers();}
  } catch (error) {report(error);}
  finally {button.disabled = false;}
});
signOut.addEventListener('click', async () => {
  try {await api('logout','POST');showAccount(null);}
  catch (error) {report(error);}
});
$('#search').addEventListener('input',renderUsers);
$('#reload').addEventListener('click',() => loadUsers().then(()=>status()).catch(report));

api('session').then(({account}) => showAccount(account) ? loadUsers() : undefined).catch(error => {
  showAccount(null);
  report(error);
});
